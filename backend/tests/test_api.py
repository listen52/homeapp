import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient


ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
os.environ["DATABASE_URL"] = "sqlite:///:memory:"
os.environ["FAMILY_INVITE_CODE"] = "回家吃饭"
os.environ["CHEF_PIN"] = "123456"
os.environ["ALLOW_DEV_LOGIN"] = "true"

from backend.app.database import Base, engine  # noqa: E402
from backend.app.main import app  # noqa: E402


@pytest.fixture(autouse=True)
def reset_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield


@pytest.fixture
def client():
    return TestClient(app)


def login(client, nickname="小王"):
    resp = client.post(
        "/auth/login",
        json={"nickname": nickname, "invite_code": "回家吃饭", "dev_openid": nickname},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    return data["token"], data["user"]


def auth(token):
    return {"Authorization": f"Bearer {token}"}


def test_family_menu_flow(client):
    token, user = login(client, "厨师")
    assert user["is_chef"] is False

    resp = client.post("/auth/bind-chef", json={"pin": "123456"}, headers=auth(token))
    assert resp.status_code == 200, resp.text
    assert resp.json()["is_chef"] is True

    resp = client.post("/dishes/import-defaults", headers=auth(token))
    assert resp.status_code == 200, resp.text
    assert resp.json()["imported"] == 120

    resp = client.get("/dishes?q=感冒")
    assert resp.status_code == 200
    cold_safe = resp.json()
    assert cold_safe
    assert all("不辣" in item["health_tags"] or "清淡" in item["flavor_tags"] for item in cold_safe)

    all_dishes = client.get("/dishes?available=true").json()
    assert len(all_dishes) == 120
    assert len({item["name"] for item in all_dishes}) == 120
    assert all(item["image_url"].endswith(".jpg") for item in all_dishes)

    resp = client.get("/dishes?calorie_max=350&spicy_level=1")
    assert resp.status_code == 200
    light = resp.json()
    assert light
    assert all(item["calories_per_plate"] <= 350 and item["spicy_level"] <= 1 for item in light)

    member_token, _ = login(client, "老婆")
    dish_id = cold_safe[0]["id"]
    resp = client.post(
        "/orders",
        json={
            "items": [
                {
                    "dish_id": dish_id,
                    "oil_level": "少",
                    "salt_level": "少",
                    "chili_level": "不辣",
                    "note": "感冒，清淡点",
                }
            ]
        },
        headers=auth(member_token),
    )
    assert resp.status_code == 200, resp.text
    item_id = resp.json()["items"][0]["id"]

    resp = client.get("/chef/summary", headers=auth(token))
    assert resp.status_code == 200, resp.text
    summary = resp.json()
    assert summary["by_user"][0]["user"] == "老婆"
    assert summary["by_dish"][0]["count"] == 1

    resp = client.patch(
        f"/chef/order-items/{item_id}",
        json={"status": "accepted"},
        headers=auth(token),
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["items"][0]["status"] == "accepted"

    resp = client.get("/recommendations?calorie_max=650", headers=auth(member_token))
    assert resp.status_code == 200, resp.text
    assert resp.json()


def test_dish_crud_requires_chef(client):
    member_token, _ = login(client, "爸爸")
    payload = {
        "name": "测试菜",
        "category": "素菜",
        "description": "测试",
        "calories_per_plate": 100,
        "spicy_level": 0,
        "flavor_tags": ["清淡"],
        "health_tags": ["低热量"],
        "season_tags": ["四季"],
        "weather_tags": [],
        "ingredients": ["青菜"],
        "image_url": "/static/dishes/default.jpg",
        "available": True,
    }
    resp = client.post("/dishes", json=payload, headers=auth(member_token))
    assert resp.status_code == 403

    chef_token, _ = login(client, "厨师")
    client.post("/auth/bind-chef", json={"pin": "123456"}, headers=auth(chef_token))
    resp = client.post("/dishes", json=payload, headers=auth(chef_token))
    assert resp.status_code == 200, resp.text
    assert resp.json()["name"] == "测试菜"


def test_profile_preferences_order_edit_and_calories(client):
    chef_token, _ = login(client, "厨师")
    client.post("/auth/bind-chef", json={"pin": "123456"}, headers=auth(chef_token))
    client.post("/dishes/import-defaults", headers=auth(chef_token))

    member_token, _ = login(client, "妈妈")
    resp = client.patch(
        "/me",
        json={
            "nickname": "妈妈新版",
            "taste_tags": ["清淡", "汤"],
            "taste_note": "喜欢少油",
            "calorie_min": 200,
            "calorie_max": 650,
        },
        headers=auth(member_token),
    )
    assert resp.status_code == 200, resp.text
    profile = resp.json()
    assert profile["nickname"] == "妈妈新版"
    assert profile["taste_tags"] == ["清淡", "汤"]
    assert profile["taste_note"] == "喜欢少油"

    dishes = client.get("/dishes?q=感冒").json()
    order_resp = client.post(
        "/orders",
        json={
            "items": [
                {"dish_id": dishes[0]["id"], "oil_level": "正常", "salt_level": "正常", "chili_level": "不辣"}
            ]
        },
        headers=auth(member_token),
    )
    assert order_resp.status_code == 200, order_resp.text
    item_id = order_resp.json()["items"][0]["id"]

    resp = client.patch(
        f"/orders/my/items/{item_id}",
        json={"oil_level": "少", "salt_level": "少", "chili_level": "不辣", "note": "先改一下"},
        headers=auth(member_token),
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["items"][0]["oil_level"] == "少"
    assert resp.json()["items"][0]["note"] == "先改一下"

    client.patch(f"/chef/order-items/{item_id}", json={"status": "done"}, headers=auth(chef_token))
    resp = client.patch(
        f"/orders/my/items/{item_id}",
        json={"oil_level": "多", "salt_level": "多", "chili_level": "多辣", "note": "不该能改"},
        headers=auth(member_token),
    )
    assert resp.status_code == 409
    resp = client.delete(f"/orders/my/items/{item_id}", headers=auth(member_token))
    assert resp.status_code == 409

    resp = client.get("/me/calories?range=today", headers=auth(member_token))
    assert resp.status_code == 200, resp.text
    stats = resp.json()
    assert stats["item_count"] == 1
    assert stats["total_calories"] == dishes[0]["calories_per_plate"]
    assert stats["trend"]
    assert stats["trend"][-1]["calories"] == dishes[0]["calories_per_plate"]

    order_resp = client.post(
        "/orders",
        json={"items": [{"dish_id": dishes[1]["id"], "oil_level": "少", "salt_level": "少", "chili_level": "不辣"}]},
        headers=auth(member_token),
    )
    deletable_item_id = order_resp.json()["items"][0]["id"]
    resp = client.delete(f"/orders/my/items/{deletable_item_id}", headers=auth(member_token))
    assert resp.status_code == 200, resp.text
    my_orders = client.get("/orders/my", headers=auth(member_token)).json()
    assert all(item["id"] != order_resp.json()["id"] for item in my_orders)


def test_custom_dish_becomes_pending_and_can_be_approved(client):
    chef_token, _ = login(client, "厨师")
    client.post("/auth/bind-chef", json={"pin": "123456"}, headers=auth(chef_token))

    member_token, _ = login(client, "姐姐")
    resp = client.post(
        "/orders",
        json={
            "items": [
                {
                    "custom_dish_name": "酸辣鸡丁",
                    "oil_level": "正常",
                    "salt_level": "少",
                    "chili_level": "微辣",
                    "note": "家里有鸡胸肉就做这个",
                }
            ]
        },
        headers=auth(member_token),
    )
    assert resp.status_code == 200, resp.text
    custom_dish = resp.json()["items"][0]["dish"]
    assert custom_dish["name"] == "酸辣鸡丁"
    assert custom_dish["review_status"] == "pending"
    assert custom_dish["available"] is False

    assert client.get("/dishes?q=酸辣鸡丁").json() == []
    pending = client.get("/chef/pending-dishes", headers=auth(chef_token)).json()
    assert pending and pending[0]["name"] == "酸辣鸡丁"

    resp = client.patch(
        f"/chef/pending-dishes/{custom_dish['id']}",
        json={
            "category": "荤菜",
            "description": "鸡丁酸辣快炒，家人临时点菜后录入。",
            "calories_per_plate": 560,
            "spicy_level": 2,
            "flavor_tags": ["酸辣", "下饭"],
            "health_tags": ["高蛋白"],
            "season_tags": ["四季"],
            "weather_tags": ["热天"],
            "ingredients": ["鸡肉", "辣椒"],
            "image_url": "/static/dishes/default.jpg",
        },
        headers=auth(chef_token),
    )
    assert resp.status_code == 200, resp.text
    approved = resp.json()
    assert approved["review_status"] == "approved"
    assert approved["available"] is True
    assert client.get("/dishes?q=酸辣鸡丁").json()[0]["calories_per_plate"] == 560
