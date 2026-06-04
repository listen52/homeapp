from datetime import datetime
import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import Dish, OrderItem, User
from .utils import normalize_text, unpack_tags


def current_season(month: int | None = None) -> str:
    month = month or datetime.now().month
    if month in {3, 4, 5}:
        return "春"
    if month in {6, 7, 8}:
        return "夏"
    if month in {9, 10, 11}:
        return "秋"
    return "冬"


def weather_bucket(weather: dict) -> str:
    text = f"{weather.get('weather', '')} {weather.get('temperature', '')}"
    try:
        temp = int(str(weather.get("temperature") or "0"))
    except ValueError:
        temp = 0
    if "雨" in text:
        return "雨天"
    if temp >= 30 or any(word in text for word in ["晴", "热"]):
        return "热天"
    if temp and temp <= 12:
        return "冷天"
    if "阴" in text:
        return "阴天"
    return "日常"


def preference_note_terms(note: str) -> list[str]:
    if not note:
        return []
    parts = [part for part in re.split(r"[\s,，、;；。]+", note) if part]
    known_terms = ["少油", "清淡", "微辣", "不辣", "香辣", "酸辣", "下饭", "汤", "低热量", "高蛋白", "不要太咸"]
    return parts + [term for term in known_terms if term in note]


def recommend_dishes(
    db: Session,
    user_id: int,
    weather: dict,
    calorie_min: int | None = None,
    calorie_max: int | None = None,
    limit: int = 8,
) -> list[dict]:
    dishes = db.scalars(select(Dish).where(Dish.available.is_(True))).all()
    user = db.get(User, user_id)
    history_items = db.scalars(
        select(OrderItem).where(OrderItem.order.has(user_id=user_id)).order_by(OrderItem.created_at.desc()).limit(20)
    ).all()
    recent_dish_ids = {item.dish_id for item in history_items[:6]}
    history_tags: set[str] = set()
    for item in history_items:
        if item.dish:
            history_tags.update(unpack_tags(item.dish.flavor_tags))
            history_tags.update(unpack_tags(item.dish.ingredients))

    season = current_season()
    bucket = weather_bucket(weather)
    preference_tags = set(unpack_tags(user.taste_tags if user else ""))
    preference_note = normalize_text(user.taste_note if user else "")
    scored = []
    for dish in dishes:
        score = 10
        reasons: list[str] = []
        tags = set(
            unpack_tags(dish.flavor_tags)
            + unpack_tags(dish.health_tags)
            + unpack_tags(dish.ingredients)
            + [dish.category]
        )
        haystack = " ".join(
            [
                dish.name,
                dish.category,
                dish.description,
                dish.flavor_tags,
                dish.health_tags,
                dish.ingredients,
            ]
        ).lower()
        season_tags = set(unpack_tags(dish.season_tags))
        weather_tags = set(unpack_tags(dish.weather_tags))

        if calorie_min is not None and dish.calories_per_plate < calorie_min:
            score -= 8
        if calorie_max is not None and dish.calories_per_plate > calorie_max:
            score -= 8
        if calorie_min is not None or calorie_max is not None:
            if (calorie_min is None or dish.calories_per_plate >= calorie_min) and (
                calorie_max is None or dish.calories_per_plate <= calorie_max
            ):
                score += 18
                reasons.append("符合热量范围")

        overlap = tags & history_tags
        if overlap:
            score += min(18, 6 * len(overlap))
            reasons.append("和你之前点过的口味接近")
        if dish.id in recent_dish_ids:
            score -= 12
            reasons.append("最近吃过，降低优先级")

        preference_overlap = tags & preference_tags
        if preference_overlap:
            score += min(24, 8 * len(preference_overlap))
            reasons.append("符合你的口味偏好")
        if preference_note and any(term in haystack for term in preference_note_terms(preference_note)):
            score += 8
            reasons.append("匹配你的口味备注")

        if season in season_tags or "四季" in season_tags:
            score += 8
            reasons.append(f"适合{season}季")
        if bucket in weather_tags:
            score += 14
            reasons.append(f"适合今天{bucket}")
        if bucket == "热天" and ("清爽" in tags or "清淡" in tags or "低热量" in tags):
            score += 8
            reasons.append("热天更清爽")
        if bucket in {"冷天", "雨天"} and ("汤" in tags or "下饭" in tags):
            score += 8
            reasons.append("天气适合热菜或汤")

        if not reasons:
            reasons.append("家常稳定选择")
        scored.append({"dish": dish, "score": score, "reasons": reasons[:3]})

    return sorted(scored, key=lambda item: item["score"], reverse=True)[:limit]


def dish_matches_query(dish: Dish, query: str) -> bool:
    q = normalize_text(query)
    if not q:
        return True
    haystack = " ".join(
        [
            dish.name,
            dish.category,
            dish.description,
            dish.flavor_tags,
            dish.health_tags,
            dish.season_tags,
            dish.weather_tags,
            dish.ingredients,
        ]
    ).lower()
    if q == "感冒":
        return "适合感冒" in haystack
    synonyms = {
        "低脂": ["低热量", "少油", "清淡"],
        "减肥": ["低热量", "少油", "清淡"],
        "下饭": ["下饭", "香辣", "咸香"],
        "清淡": ["清淡", "不辣", "少油"],
        "客人": ["宴客"],
    }
    terms = [q] + synonyms.get(q, [])
    return any(term.lower() in haystack for term in terms)
