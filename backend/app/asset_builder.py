from __future__ import annotations

from pathlib import Path
import random

from PIL import Image, ImageDraw, ImageFilter

from .seed_data import DEFAULT_DISHES


ASSET_DIR = Path(__file__).resolve().parents[2] / "miniprogram" / "assets" / "dishes"
CANVAS = 768


def slug_from_url(url: str) -> str:
    return Path(url).name


def seeded_rng(dish: dict) -> random.Random:
    return random.Random(dish["name"])


def palette_for(dish: dict) -> dict[str, tuple[int, int, int]]:
    tags = ",".join(dish.get("flavor_tags", []) + dish.get("health_tags", []) + [dish.get("category", "")])
    if "汤" in tags:
        return {"sauce": (230, 191, 104), "leaf": (96, 151, 83), "meat": (189, 136, 93), "accent": (246, 228, 165)}
    if "清淡" in tags or "低热量" in tags:
        return {"sauce": (203, 221, 159), "leaf": (82, 151, 87), "meat": (218, 164, 100), "accent": (240, 235, 205)}
    if "酸辣" in tags:
        return {"sauce": (190, 67, 45), "leaf": (76, 135, 71), "meat": (205, 128, 74), "accent": (232, 187, 67)}
    if "香辣" in tags or dish.get("spicy_level", 0) >= 3:
        return {"sauce": (176, 54, 36), "leaf": (70, 128, 65), "meat": (188, 102, 62), "accent": (233, 151, 55)}
    if "凉菜" in tags:
        return {"sauce": (210, 194, 132), "leaf": (72, 139, 112), "meat": (185, 109, 72), "accent": (226, 80, 63)}
    return {"sauce": (196, 103, 56), "leaf": (84, 139, 72), "meat": (191, 114, 75), "accent": (231, 176, 87)}


def ellipse(draw: ImageDraw.ImageDraw, cx: int, cy: int, rx: int, ry: int, fill, angle: float = 0) -> None:
    box = [cx - rx, cy - ry, cx + rx, cy + ry]
    if not angle:
        draw.ellipse(box, fill=fill)
        return
    layer = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    layer_draw = ImageDraw.Draw(layer)
    layer_draw.ellipse(box, fill=fill)
    rotated = layer.rotate(angle, resample=Image.Resampling.BICUBIC, center=(cx, cy))
    draw.bitmap((0, 0), rotated, fill=None)


def draw_food_shapes(draw: ImageDraw.ImageDraw, dish: dict, rng: random.Random, palette: dict) -> None:
    ingredients = ",".join(dish.get("ingredients", []))
    category = dish.get("category", "")
    if category == "汤":
        draw.ellipse((144, 160, 624, 608), fill=palette["accent"])
        draw.ellipse((176, 190, 592, 570), fill=tuple(max(0, v - 12) for v in palette["sauce"]))
        for _ in range(28):
            cx, cy = rng.randint(210, 555), rng.randint(230, 520)
            color = palette["leaf"] if rng.random() < 0.45 else palette["meat"]
            ellipse(draw, cx, cy, rng.randint(20, 46), rng.randint(10, 24), color, rng.randint(-35, 35))
        return

    for _ in range(42):
        cx, cy = rng.randint(180, 585), rng.randint(195, 545)
        if any(word in ingredients for word in ["鱼", "鲫鱼", "草鱼", "鲈鱼", "鱼片"]):
            color = (236, 212, 170) if rng.random() < 0.7 else palette["sauce"]
            ellipse(draw, cx, cy, rng.randint(34, 72), rng.randint(13, 28), color, rng.randint(-35, 35))
        elif any(word in ingredients for word in ["排骨", "猪肉", "牛肉", "五花肉", "鸭肉", "腊肉", "肥肠", "鸡", "猪蹄"]):
            color = palette["meat"] if rng.random() < 0.75 else palette["accent"]
            radius = rng.randint(28, 56)
            draw.rounded_rectangle(
                (cx - radius, cy - radius // 2, cx + radius, cy + radius // 2),
                radius=18,
                fill=color,
            )
        elif any(word in ingredients for word in ["虾", "河虾"]):
            ellipse(draw, cx, cy, rng.randint(34, 58), rng.randint(12, 22), (224, 103, 69), rng.randint(-45, 45))
        elif "鸡蛋" in ingredients:
            ellipse(draw, cx, cy, rng.randint(38, 68), rng.randint(18, 34), (238, 188, 67), rng.randint(-25, 25))
        else:
            color = palette["leaf"] if rng.random() < 0.65 else palette["accent"]
            ellipse(draw, cx, cy, rng.randint(28, 62), rng.randint(12, 28), color, rng.randint(-45, 45))

    if any(word in ingredients for word in ["青椒", "辣椒", "泡椒", "剁椒", "干辣椒"]):
        for _ in range(26):
            cx, cy = rng.randint(185, 580), rng.randint(200, 545)
            color = (181, 48, 34) if rng.random() < 0.52 else (61, 132, 65)
            ellipse(draw, cx, cy, rng.randint(20, 50), rng.randint(7, 13), color, rng.randint(-60, 60))

    if any(word in ingredients for word in ["青菜", "生菜", "白菜", "上海青", "黄瓜", "韭菜", "菜心", "莴笋", "香菇", "木耳"]):
        for _ in range(18):
            cx, cy = rng.randint(180, 590), rng.randint(205, 535)
            ellipse(draw, cx, cy, rng.randint(28, 58), rng.randint(12, 26), palette["leaf"], rng.randint(-50, 50))


def image_for(dish: dict) -> Image.Image:
    rng = seeded_rng(dish)
    palette = palette_for(dish)
    img = Image.new("RGB", (CANVAS, CANVAS), (238, 224, 204))
    draw = ImageDraw.Draw(img, "RGBA")

    for y in range(CANVAS):
        warmth = int(18 * (y / CANVAS))
        draw.line((0, y, CANVAS, y), fill=(238 + warmth // 3, 224 + warmth // 4, 204 + warmth // 5))
    draw.ellipse((118, 132, 650, 648), fill=(112, 77, 42, 36))
    draw.ellipse((96, 92, 672, 668), fill=(248, 244, 232))
    draw.ellipse((142, 140, 626, 622), fill=(226, 217, 198))
    draw.ellipse((164, 164, 604, 600), fill=palette["sauce"] + (225,))

    draw_food_shapes(draw, dish, rng, palette)
    draw.arc((108, 104, 666, 666), 205, 338, fill=(255, 255, 255, 95), width=9)
    draw.arc((126, 124, 646, 646), 20, 112, fill=(108, 75, 44, 28), width=10)
    return img.filter(ImageFilter.UnsharpMask(radius=1.2, percent=115, threshold=3))


def build_assets(force: bool = False) -> None:
    ASSET_DIR.mkdir(parents=True, exist_ok=True)
    default_path = ASSET_DIR / "default.jpg"
    if force or not default_path.exists():
        image_for(DEFAULT_DISHES[0]).save(default_path, format="JPEG", quality=88, optimize=True, progressive=True)
    for dish in DEFAULT_DISHES:
        filename = slug_from_url(dish["image_url"])
        path = ASSET_DIR / filename
        if path.exists() and not force:
            continue
        image_for(dish).save(path, format="JPEG", quality=88, optimize=True, progressive=True)


if __name__ == "__main__":
    build_assets()
