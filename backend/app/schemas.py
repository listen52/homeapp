from datetime import datetime

from pydantic import BaseModel, Field, field_validator, model_validator


class UserOut(BaseModel):
    id: int
    nickname: str
    role: str
    is_chef: bool
    calorie_min: int | None = None
    calorie_max: int | None = None
    taste_tags: list[str] = []
    taste_note: str = ""

    model_config = {"from_attributes": True}

    @field_validator("taste_tags", mode="before")
    @classmethod
    def split_taste_tags(cls, value):
        if isinstance(value, str):
            return [item for item in (part.strip() for part in value.split(",")) if item]
        return value or []


class UserUpdate(BaseModel):
    nickname: str | None = Field(default=None, min_length=1, max_length=64)
    calorie_min: int | None = Field(default=None, ge=0)
    calorie_max: int | None = Field(default=None, ge=0)
    taste_tags: list[str] | None = None
    taste_note: str | None = Field(default=None, max_length=500)


class LoginRequest(BaseModel):
    nickname: str = Field(min_length=1, max_length=64)
    invite_code: str
    code: str | None = None
    dev_openid: str | None = None


class ChefBindRequest(BaseModel):
    pin: str


class LoginResponse(BaseModel):
    token: str
    user: UserOut


class DishBase(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    category: str
    description: str = ""
    calories_per_plate: int = Field(ge=0)
    spicy_level: int = Field(default=0, ge=0, le=4)
    flavor_tags: list[str] = []
    health_tags: list[str] = []
    season_tags: list[str] = []
    weather_tags: list[str] = []
    ingredients: list[str] = []
    image_url: str = ""
    available: bool = True
    review_status: str = "approved"


class DishCreate(DishBase):
    pass


class DishUpdate(BaseModel):
    name: str | None = None
    category: str | None = None
    description: str | None = None
    calories_per_plate: int | None = Field(default=None, ge=0)
    spicy_level: int | None = Field(default=None, ge=0, le=4)
    flavor_tags: list[str] | None = None
    health_tags: list[str] | None = None
    season_tags: list[str] | None = None
    weather_tags: list[str] | None = None
    ingredients: list[str] | None = None
    image_url: str | None = None
    available: bool | None = None
    review_status: str | None = None


class DishOut(DishBase):
    id: int
    created_at: datetime

    model_config = {"from_attributes": True}

    @field_validator("flavor_tags", "health_tags", "season_tags", "weather_tags", "ingredients", mode="before")
    @classmethod
    def split_tags(cls, value):
        if isinstance(value, str):
            return [item for item in (part.strip() for part in value.split(",")) if item]
        return value or []


class OrderItemCreate(BaseModel):
    dish_id: int | None = None
    custom_dish_name: str | None = Field(default=None, max_length=80)
    oil_level: str = "正常"
    salt_level: str = "正常"
    chili_level: str = "正常"
    note: str = ""

    @model_validator(mode="after")
    def dish_or_custom_name(self):
        if self.dish_id is None and not (self.custom_dish_name or "").strip():
            raise ValueError("请选择菜品或填写想吃的菜")
        return self


class OrderItemUpdate(BaseModel):
    oil_level: str = "正常"
    salt_level: str = "正常"
    chili_level: str = "正常"
    note: str = ""


class OrderCreate(BaseModel):
    items: list[OrderItemCreate] = Field(min_length=1)
    note: str = ""


class OrderItemOut(BaseModel):
    id: int
    dish: DishOut
    oil_level: str
    salt_level: str
    chili_level: str
    note: str
    status: str
    replacement_dish: DishOut | None = None
    rejection_reason: str
    created_at: datetime

    model_config = {"from_attributes": True}


class OrderOut(BaseModel):
    id: int
    user: UserOut
    status: str
    note: str
    items: list[OrderItemOut]
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class ItemActionRequest(BaseModel):
    status: str
    replacement_dish_id: int | None = None
    rejection_reason: str = ""


class WeatherOut(BaseModel):
    source: str
    city: str
    weather: str
    temperature: str
    wind: str = ""
    raw: dict = {}


class RecommendationOut(BaseModel):
    dish: DishOut
    score: int
    reasons: list[str]


class ImportResult(BaseModel):
    imported: int
    skipped: int


class CalorieStatItem(BaseModel):
    item_id: int
    dish_name: str
    calories: int
    created_at: datetime
    updated_at: datetime


class CalorieTrendPoint(BaseModel):
    date: str
    label: str
    calories: int


class CalorieStatsOut(BaseModel):
    range: str
    total_calories: int
    item_count: int
    trend: list[CalorieTrendPoint]
    items: list[CalorieStatItem]
