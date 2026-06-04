from datetime import datetime, timedelta
import secrets

from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import and_, func, or_, select, text
from sqlalchemy.orm import Session, joinedload

from .config import ROOT_DIR, get_settings
from .database import Base, engine, get_db
from .models import Dish, Order, OrderItem, SessionToken, User
from .recommender import dish_matches_query, recommend_dishes
from .schemas import (
    ChefBindRequest,
    CalorieStatsOut,
    DishCreate,
    DishOut,
    DishUpdate,
    ImportResult,
    ItemActionRequest,
    LoginRequest,
    LoginResponse,
    OrderCreate,
    OrderItemUpdate,
    OrderOut,
    RecommendationOut,
    UserUpdate,
    UserOut,
    WeatherOut,
)
from .seed_data import DEFAULT_DISHES
from .utils import pack_tags, unpack_tags
from .weather import get_weather


Base.metadata.create_all(bind=engine)


def migrate_sqlite() -> None:
    if not str(engine.url).startswith("sqlite"):
        return
    with engine.begin() as conn:
        columns = {row[1] for row in conn.execute(text("PRAGMA table_info(users)")).fetchall()}
        if "taste_tags" not in columns:
            conn.execute(text("ALTER TABLE users ADD COLUMN taste_tags TEXT NOT NULL DEFAULT ''"))
        if "taste_note" not in columns:
            conn.execute(text("ALTER TABLE users ADD COLUMN taste_note TEXT NOT NULL DEFAULT ''"))
        dish_columns = {row[1] for row in conn.execute(text("PRAGMA table_info(dishes)")).fetchall()}
        if "review_status" not in dish_columns:
            conn.execute(text("ALTER TABLE dishes ADD COLUMN review_status TEXT NOT NULL DEFAULT 'approved'"))


migrate_sqlite()

app = FastAPI(title="Family Menu API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.mount("/static", StaticFiles(directory=ROOT_DIR / "miniprogram" / "assets"), name="static")


def dish_to_schema(dish: Dish) -> DishOut:
    return DishOut(
        id=dish.id,
        name=dish.name,
        category=dish.category,
        description=dish.description,
        calories_per_plate=dish.calories_per_plate,
        spicy_level=dish.spicy_level,
        flavor_tags=unpack_tags(dish.flavor_tags),
        health_tags=unpack_tags(dish.health_tags),
        season_tags=unpack_tags(dish.season_tags),
        weather_tags=unpack_tags(dish.weather_tags),
        ingredients=unpack_tags(dish.ingredients),
        image_url=dish.image_url,
        available=dish.available,
        review_status=dish.review_status,
        created_at=dish.created_at,
    )


def apply_dish_payload(dish: Dish, payload: DishCreate | DishUpdate) -> None:
    data = payload.model_dump(exclude_unset=True)
    for key, value in data.items():
        if key in {"flavor_tags", "health_tags", "season_tags", "weather_tags", "ingredients"}:
            setattr(dish, key, pack_tags(value))
        else:
            setattr(dish, key, value)


def refresh_order_status(order: Order) -> None:
    statuses = {child.status for child in order.items}
    if not statuses:
        order.status = "empty"
    elif statuses == {"done"}:
        order.status = "done"
    elif "submitted" in statuses:
        order.status = "submitted"
    elif "accepted" in statuses or "replaced" in statuses:
        order.status = "accepted"
    elif statuses == {"rejected"}:
        order.status = "rejected"
    order.updated_at = datetime.utcnow()


def create_session(db: Session, user: User) -> str:
    token = secrets.token_hex(24)
    db.add(SessionToken(token=token, user_id=user.id))
    db.commit()
    return token


def current_user(authorization: str = Header(default=""), db: Session = Depends(get_db)) -> User:
    if not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing token")
    token = authorization.removeprefix("Bearer ").strip()
    session = db.get(SessionToken, token)
    if not session:
        raise HTTPException(status_code=401, detail="Invalid token")
    return session.user


def chef_user(user: User = Depends(current_user)) -> User:
    if not user.is_chef:
        raise HTTPException(status_code=403, detail="Chef only")
    return user


async def resolve_openid(payload: LoginRequest) -> str:
    settings = get_settings()
    if payload.dev_openid and settings.allow_dev_login:
        return f"dev:{payload.dev_openid}"
    if not payload.code:
        if settings.allow_dev_login:
            return f"dev:{payload.nickname}"
        raise HTTPException(status_code=400, detail="Missing wx.login code")
    if not settings.wechat_appid or not settings.wechat_secret:
        if settings.allow_dev_login:
            return f"dev-code:{payload.code}"
        raise HTTPException(status_code=500, detail="Wechat credentials are not configured")

    import httpx

    params = {
        "appid": settings.wechat_appid,
        "secret": settings.wechat_secret,
        "js_code": payload.code,
        "grant_type": "authorization_code",
    }
    async with httpx.AsyncClient(timeout=8) as client:
        resp = await client.get("https://api.weixin.qq.com/sns/jscode2session", params=params)
    data = resp.json()
    if "openid" not in data:
        raise HTTPException(status_code=400, detail=data.get("errmsg", "Wechat login failed"))
    return data["openid"]


@app.get("/health")
def health() -> dict:
    return {"ok": True}


@app.post("/auth/login", response_model=LoginResponse)
async def login(payload: LoginRequest, db: Session = Depends(get_db)) -> LoginResponse:
    settings = get_settings()
    if payload.invite_code != settings.family_invite_code:
        raise HTTPException(status_code=403, detail="家庭邀请码不正确")
    openid = await resolve_openid(payload)
    user = db.scalar(select(User).where(User.openid == openid))
    if not user:
        user = User(openid=openid, nickname=payload.nickname, role="member")
        db.add(user)
    else:
        user.nickname = payload.nickname
    db.commit()
    db.refresh(user)
    token = create_session(db, user)
    return LoginResponse(token=token, user=UserOut.model_validate(user))


@app.post("/auth/bind-chef", response_model=UserOut)
def bind_chef(payload: ChefBindRequest, user: User = Depends(current_user), db: Session = Depends(get_db)) -> UserOut:
    if payload.pin != get_settings().chef_pin:
        raise HTTPException(status_code=403, detail="厨师 PIN 不正确")
    user.is_chef = True
    user.role = "chef"
    db.commit()
    db.refresh(user)
    return UserOut.model_validate(user)


@app.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)) -> UserOut:
    return UserOut.model_validate(user)


@app.patch("/me", response_model=UserOut)
def update_me(payload: UserUpdate, user: User = Depends(current_user), db: Session = Depends(get_db)) -> UserOut:
    data = payload.model_dump(exclude_unset=True)
    for key, value in data.items():
        if key == "taste_tags":
            user.taste_tags = pack_tags(value)
        else:
            setattr(user, key, value)
    db.commit()
    db.refresh(user)
    return UserOut.model_validate(user)


@app.get("/me/calories", response_model=CalorieStatsOut)
def my_calories(
    range: str = Query(default="today", pattern="^(today|week|month)$"),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> CalorieStatsOut:
    now = datetime.utcnow()
    if range == "today":
        start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    elif range == "week":
        start = (now.replace(hour=0, minute=0, second=0, microsecond=0))
        start = start - timedelta(days=start.weekday())
    else:
        start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)

    items = db.scalars(
        select(OrderItem)
        .join(Order)
        .options(joinedload(OrderItem.dish))
        .where(Order.user_id == user.id, OrderItem.status == "done", OrderItem.updated_at >= start)
        .order_by(OrderItem.updated_at.desc())
    ).all()
    stat_items = [
        {
            "item_id": item.id,
            "dish_name": item.dish.name,
            "calories": item.dish.calories_per_plate,
            "created_at": item.created_at,
            "updated_at": item.updated_at,
        }
        for item in items
    ]
    calories_by_day: dict[str, int] = {}
    for item in stat_items:
        day_key = item["updated_at"].date().isoformat()
        calories_by_day[day_key] = calories_by_day.get(day_key, 0) + item["calories"]

    trend = []
    cursor = start.date()
    today = now.date()
    while cursor <= today:
        trend.append(
            {
                "date": cursor.isoformat(),
                "label": f"{cursor.month}/{cursor.day}",
                "calories": calories_by_day.get(cursor.isoformat(), 0),
            }
        )
        cursor += timedelta(days=1)

    return CalorieStatsOut(
        range=range,
        total_calories=sum(item["calories"] for item in stat_items),
        item_count=len(stat_items),
        trend=trend,
        items=stat_items,
    )


@app.post("/dishes/import-defaults", response_model=ImportResult)
def import_default_dishes(_: User = Depends(chef_user), db: Session = Depends(get_db)) -> ImportResult:
    imported = 0
    skipped = 0
    for item in DEFAULT_DISHES:
        exists = db.scalar(select(Dish).where(Dish.name == item["name"]))
        default_payload = {**item, "review_status": "approved", "available": True}
        if exists:
            apply_dish_payload(exists, DishUpdate(**default_payload))
            skipped += 1
            continue
        dish = Dish()
        apply_dish_payload(dish, DishCreate(**default_payload))
        db.add(dish)
        imported += 1
    db.commit()
    return ImportResult(imported=imported, skipped=skipped)


@app.get("/dishes", response_model=list[DishOut])
def list_dishes(
    q: str = "",
    category: str = "",
    spicy_level: int | None = Query(default=None, ge=0, le=4),
    calorie_min: int | None = Query(default=None, ge=0),
    calorie_max: int | None = Query(default=None, ge=0),
    available: bool | None = True,
    review_status: str = "approved",
    db: Session = Depends(get_db),
) -> list[DishOut]:
    conditions = []
    if category:
        conditions.append(Dish.category == category)
    if spicy_level is not None:
        conditions.append(Dish.spicy_level <= spicy_level)
    if calorie_min is not None:
        conditions.append(Dish.calories_per_plate >= calorie_min)
    if calorie_max is not None:
        conditions.append(Dish.calories_per_plate <= calorie_max)
    if available is not None:
        conditions.append(Dish.available.is_(available))
    if review_status:
        conditions.append(Dish.review_status == review_status)
    stmt = select(Dish)
    if conditions:
        stmt = stmt.where(and_(*conditions))
    dishes = db.scalars(stmt.order_by(Dish.category, Dish.calories_per_plate)).all()
    return [dish_to_schema(dish) for dish in dishes if dish_matches_query(dish, q)]


@app.get("/dishes/{dish_id}", response_model=DishOut)
def get_dish(dish_id: int, db: Session = Depends(get_db)) -> DishOut:
    dish = db.get(Dish, dish_id)
    if not dish:
        raise HTTPException(status_code=404, detail="Dish not found")
    return dish_to_schema(dish)


@app.post("/dishes", response_model=DishOut)
def create_dish(payload: DishCreate, _: User = Depends(chef_user), db: Session = Depends(get_db)) -> DishOut:
    if db.scalar(select(Dish).where(Dish.name == payload.name)):
        raise HTTPException(status_code=409, detail="菜品名称已存在")
    dish = Dish()
    apply_dish_payload(dish, payload)
    db.add(dish)
    db.commit()
    db.refresh(dish)
    return dish_to_schema(dish)


@app.patch("/dishes/{dish_id}", response_model=DishOut)
def update_dish(
    dish_id: int,
    payload: DishUpdate,
    _: User = Depends(chef_user),
    db: Session = Depends(get_db),
) -> DishOut:
    dish = db.get(Dish, dish_id)
    if not dish:
        raise HTTPException(status_code=404, detail="Dish not found")
    apply_dish_payload(dish, payload)
    db.commit()
    db.refresh(dish)
    return dish_to_schema(dish)


@app.delete("/dishes/{dish_id}")
def delete_dish(dish_id: int, _: User = Depends(chef_user), db: Session = Depends(get_db)) -> dict:
    dish = db.get(Dish, dish_id)
    if not dish:
        raise HTTPException(status_code=404, detail="Dish not found")
    db.delete(dish)
    db.commit()
    return {"ok": True}


@app.post("/orders", response_model=OrderOut)
def create_order(payload: OrderCreate, user: User = Depends(current_user), db: Session = Depends(get_db)) -> OrderOut:
    dish_ids = [item.dish_id for item in payload.items if item.dish_id is not None]
    if dish_ids:
        available_count = db.scalar(
            select(func.count())
            .select_from(Dish)
            .where(
                and_(
                    Dish.id.in_(dish_ids),
                    Dish.available.is_(True),
                    Dish.review_status == "approved",
                )
            )
        )
        if available_count != len(set(dish_ids)):
            raise HTTPException(status_code=400, detail="存在不可点或不存在的菜品")
    order = Order(user_id=user.id, note=payload.note)
    for item in payload.items:
        dish_id = item.dish_id
        if dish_id is None:
            custom_name = (item.custom_dish_name or "").strip()
            dish = db.scalar(select(Dish).where(Dish.name == custom_name))
            if dish and dish.available and dish.review_status == "approved":
                dish_id = dish.id
            elif dish:
                dish_id = dish.id
            else:
                dish = Dish(
                    name=custom_name,
                    category="待录入",
                    description=f"{user.nickname} 想吃这道菜，等待厨师补充热量和分类。",
                    calories_per_plate=0,
                    spicy_level=0,
                    flavor_tags=pack_tags(["待录入"]),
                    health_tags=pack_tags([]),
                    season_tags=pack_tags(["四季"]),
                    weather_tags=pack_tags([]),
                    ingredients=pack_tags([]),
                    image_url="/static/dishes/default.jpg",
                    available=False,
                    review_status="pending",
                )
                db.add(dish)
                db.flush()
                dish_id = dish.id
        order.items.append(
            OrderItem(
                dish_id=dish_id,
                oil_level=item.oil_level,
                salt_level=item.salt_level,
                chili_level=item.chili_level,
                note=item.note,
            )
        )
    db.add(order)
    db.commit()
    return get_order(order.id, user, db)


@app.get("/orders/my", response_model=list[OrderOut])
def my_orders(user: User = Depends(current_user), db: Session = Depends(get_db)) -> list[OrderOut]:
    orders = db.scalars(
        select(Order)
        .options(
            joinedload(Order.user),
            joinedload(Order.items).joinedload(OrderItem.dish),
            joinedload(Order.items).joinedload(OrderItem.replacement_dish),
        )
        .where(Order.user_id == user.id)
        .order_by(Order.created_at.desc())
    ).unique().all()
    return [OrderOut.model_validate(order) for order in orders]


@app.patch("/orders/my/items/{item_id}", response_model=OrderOut)
def update_my_order_item(
    item_id: int,
    payload: OrderItemUpdate,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> OrderOut:
    item = db.scalar(
        select(OrderItem)
        .options(joinedload(OrderItem.order), joinedload(OrderItem.dish))
        .where(OrderItem.id == item_id)
    )
    if not item or item.order.user_id != user.id:
        raise HTTPException(status_code=404, detail="Order item not found")
    if item.status != "submitted":
        raise HTTPException(status_code=409, detail="厨师已处理，不能再修改")
    item.oil_level = payload.oil_level
    item.salt_level = payload.salt_level
    item.chili_level = payload.chili_level
    item.note = payload.note
    item.updated_at = datetime.utcnow()
    refresh_order_status(item.order)
    db.commit()
    return get_order(item.order.id, user, db)


@app.delete("/orders/my/items/{item_id}")
def delete_my_order_item(
    item_id: int,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> dict:
    item = db.scalar(
        select(OrderItem)
        .options(joinedload(OrderItem.order))
        .where(OrderItem.id == item_id)
    )
    if not item or item.order.user_id != user.id:
        raise HTTPException(status_code=404, detail="Order item not found")
    if item.status != "submitted":
        raise HTTPException(status_code=409, detail="厨师已处理，不能再删除")
    order = item.order
    order_id = order.id
    db.delete(item)
    db.flush()
    remaining_count = db.scalar(select(func.count()).select_from(OrderItem).where(OrderItem.order_id == order_id))
    if remaining_count == 0:
        db.delete(order)
    else:
        refresh_order_status(order)
    db.commit()
    return {"ok": True}


@app.get("/orders/{order_id}", response_model=OrderOut)
def get_order(order_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)) -> OrderOut:
    order = db.scalar(
        select(Order)
        .options(
            joinedload(Order.user),
            joinedload(Order.items).joinedload(OrderItem.dish),
            joinedload(Order.items).joinedload(OrderItem.replacement_dish),
        )
        .where(Order.id == order_id)
    )
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if order.user_id != user.id and not user.is_chef:
        raise HTTPException(status_code=403, detail="Forbidden")
    return OrderOut.model_validate(order)


@app.get("/chef/orders", response_model=list[OrderOut])
def chef_orders(
    status: str = "",
    q: str = "",
    user_id: int | None = None,
    _: User = Depends(chef_user),
    db: Session = Depends(get_db),
) -> list[OrderOut]:
    stmt = (
        select(Order)
        .options(joinedload(Order.user), joinedload(Order.items).joinedload(OrderItem.dish))
        .order_by(Order.created_at.desc())
    )
    if user_id:
        stmt = stmt.where(Order.user_id == user_id)
    if status:
        stmt = stmt.where(or_(Order.status == status, Order.items.any(OrderItem.status == status)))
    orders = db.scalars(stmt).unique().all()
    if q:
        filtered = []
        for order in orders:
            if q in order.user.nickname or any(q in item.dish.name or q in item.note for item in order.items):
                filtered.append(order)
        orders = filtered
    return [OrderOut.model_validate(order) for order in orders]


@app.get("/chef/summary")
def chef_summary(_: User = Depends(chef_user), db: Session = Depends(get_db)) -> dict:
    orders = db.scalars(
        select(Order)
        .options(joinedload(Order.user), joinedload(Order.items).joinedload(OrderItem.dish))
        .order_by(Order.created_at.desc())
    ).unique().all()
    by_user = []
    by_dish: dict[str, dict] = {}
    for order in orders:
        person = {"user": order.user.nickname, "order_id": order.id, "items": []}
        for item in order.items:
            person["items"].append(
                {
                    "item_id": item.id,
                    "dish": item.dish.name,
                    "dish_id": item.dish_id,
                    "dish_review_status": item.dish.review_status,
                    "status": item.status,
                    "oil": item.oil_level,
                    "salt": item.salt_level,
                    "chili": item.chili_level,
                    "note": item.note,
                }
            )
            bucket = by_dish.setdefault(
                item.dish.name,
                {
                    "dish_id": item.dish_id,
                    "dish": item.dish.name,
                    "dish_review_status": item.dish.review_status,
                    "count": 0,
                    "people": [],
                    "notes": [],
                },
            )
            bucket["count"] += 1
            bucket["people"].append(order.user.nickname)
            if item.note or item.oil_level != "正常" or item.salt_level != "正常" or item.chili_level != "正常":
                bucket["notes"].append(
                    f"{order.user.nickname}: 油{item.oil_level}/盐{item.salt_level}/辣{item.chili_level} {item.note}".strip()
                )
        by_user.append(person)
    return {"by_user": by_user, "by_dish": list(by_dish.values())}


@app.get("/chef/pending-dishes", response_model=list[DishOut])
def pending_dishes(_: User = Depends(chef_user), db: Session = Depends(get_db)) -> list[DishOut]:
    dishes = db.scalars(
        select(Dish).where(Dish.review_status == "pending").order_by(Dish.created_at.desc())
    ).all()
    return [dish_to_schema(dish) for dish in dishes]


@app.patch("/chef/pending-dishes/{dish_id}", response_model=DishOut)
def approve_pending_dish(
    dish_id: int,
    payload: DishUpdate,
    _: User = Depends(chef_user),
    db: Session = Depends(get_db),
) -> DishOut:
    dish = db.get(Dish, dish_id)
    if not dish or dish.review_status != "pending":
        raise HTTPException(status_code=404, detail="Pending dish not found")
    apply_dish_payload(dish, payload)
    if not dish.category or dish.category == "待录入":
        dish.category = "荤菜"
    if dish.calories_per_plate < 0:
        dish.calories_per_plate = 0
    if not dish.image_url:
        dish.image_url = "/static/dishes/default.jpg"
    dish.review_status = "approved"
    dish.available = True
    db.commit()
    db.refresh(dish)
    return dish_to_schema(dish)


@app.patch("/chef/order-items/{item_id}", response_model=OrderOut)
def update_order_item(
    item_id: int,
    payload: ItemActionRequest,
    _: User = Depends(chef_user),
    db: Session = Depends(get_db),
) -> OrderOut:
    allowed = {"submitted", "accepted", "rejected", "replaced", "done"}
    if payload.status not in allowed:
        raise HTTPException(status_code=400, detail="Invalid status")
    item = db.get(OrderItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Order item not found")
    if payload.replacement_dish_id:
        replacement = db.get(Dish, payload.replacement_dish_id)
        if not replacement:
            raise HTTPException(status_code=400, detail="Replacement dish not found")
        item.replacement_dish_id = payload.replacement_dish_id
        item.status = "replaced"
    else:
        item.status = payload.status
    item.rejection_reason = payload.rejection_reason
    item.updated_at = datetime.utcnow()

    order = item.order
    refresh_order_status(order)
    db.commit()
    return get_order(order.id, _, db)


@app.get("/weather", response_model=WeatherOut)
async def weather() -> WeatherOut:
    return WeatherOut(**await get_weather())


@app.get("/recommendations", response_model=list[RecommendationOut])
async def recommendations(
    calorie_min: int | None = Query(default=None, ge=0),
    calorie_max: int | None = Query(default=None, ge=0),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> list[RecommendationOut]:
    weather_data = await get_weather()
    items = recommend_dishes(db, user.id, weather_data, calorie_min, calorie_max)
    return [
        RecommendationOut(dish=dish_to_schema(item["dish"]), score=item["score"], reasons=item["reasons"])
        for item in items
    ]
