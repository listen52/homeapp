from functools import lru_cache
from pathlib import Path
import os


ROOT_DIR = Path(__file__).resolve().parents[2]


def _load_dotenv() -> None:
    env_path = ROOT_DIR / ".env"
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


class Settings:
    def __init__(self) -> None:
        _load_dotenv()
        self.amap_weather_key = os.getenv("AMAP_WEATHER_KEY", "")
        self.amap_city_adcode = os.getenv("AMAP_CITY_ADCODE", "430100")
        self.family_invite_code = os.getenv("FAMILY_INVITE_CODE", "回家吃饭")
        self.chef_pin = os.getenv("CHEF_PIN", "123456")
        self.database_url = os.getenv("DATABASE_URL", "sqlite:///./family_menu.db")
        self.static_base_url = os.getenv("STATIC_BASE_URL", "http://127.0.0.1:8000").rstrip("/")
        self.allow_dev_login = os.getenv("ALLOW_DEV_LOGIN", "true").lower() in {"1", "true", "yes", "on"}
        self.wechat_appid = os.getenv("WECHAT_APPID", "")
        self.wechat_secret = os.getenv("WECHAT_SECRET", "")


@lru_cache
def get_settings() -> Settings:
    return Settings()
