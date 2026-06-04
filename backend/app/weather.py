from datetime import datetime, timedelta

import httpx

from .config import get_settings


_CACHE: dict[str, object] = {"expires_at": None, "data": None}


def fallback_weather() -> dict:
    return {
        "source": "fallback",
        "city": "长沙",
        "weather": "未知",
        "temperature": "",
        "wind": "",
        "raw": {},
    }


async def get_weather() -> dict:
    settings = get_settings()
    now = datetime.utcnow()
    expires_at = _CACHE.get("expires_at")
    if expires_at and isinstance(expires_at, datetime) and expires_at > now:
        return _CACHE["data"]  # type: ignore[return-value]

    if not settings.amap_weather_key:
        data = fallback_weather()
        _CACHE.update({"expires_at": now + timedelta(minutes=10), "data": data})
        return data

    params = {
        "key": settings.amap_weather_key,
        "city": settings.amap_city_adcode,
        "extensions": "base",
        "output": "JSON",
    }
    try:
        async with httpx.AsyncClient(timeout=8) as client:
            resp = await client.get("https://restapi.amap.com/v3/weather/weatherInfo", params=params)
            resp.raise_for_status()
            payload = resp.json()
        lives = payload.get("lives") or []
        live = lives[0] if lives else {}
        data = {
            "source": "amap",
            "city": live.get("city", "长沙"),
            "weather": live.get("weather", "未知"),
            "temperature": live.get("temperature", ""),
            "wind": f"{live.get('winddirection', '')}{live.get('windpower', '')}".strip(),
            "raw": payload,
        }
    except Exception:
        data = fallback_weather()

    _CACHE.update({"expires_at": now + timedelta(minutes=20), "data": data})
    return data
