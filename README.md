# 家庭点餐小程序

这是一个本地优先的家庭点餐系统：

- 后端：Python FastAPI + SQLite
- 前端：原生微信小程序
- 功能：家庭邀请码登录、厨师 PIN 绑定、菜品管理、点餐备注、热量筛选、天气/历史/季节推荐

## 本地启动

```bash
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn backend.app.main:app --reload --host 0.0.0.0 --port 8000
```

## Ubuntu 浏览器预览

Ubuntu 上没有官方原生微信开发者工具时，可以先用 H5 预览版确认功能和界面：

```bash
python3 -m http.server 5173 --bind 127.0.0.1 --directory web-preview
```

然后打开：

```text
http://127.0.0.1:5173
```

H5 预览版使用同一个 FastAPI 后端，页面和交互按小程序标准设计。后续需求确认后，再把最终体验同步到微信小程序代码。

`.env` 里填入你的高德天气 Key：

```env
AMAP_WEATHER_KEY=你的高德天气key
AMAP_CITY_ADCODE=430100
FAMILY_INVITE_CODE=回家吃饭
CHEF_PIN=123456
```

开发阶段小程序项目在 `miniprogram/`，用微信开发者工具打开即可。`project.config.json` 已关闭本地 URL 校验，接口默认访问 `http://127.0.0.1:8000`。

## 初始使用

1. 小程序登录，邀请码默认 `回家吃饭`。
2. 到 `厨师台` 输入默认 PIN `123456` 绑定厨师。
3. 点击 `导入湘菜模板`，导入 30 道长沙家常菜。
4. 家人即可搜索、筛选、点餐并备注油盐辣。

## 高德天气

后端读取 `AMAP_WEATHER_KEY`，不会把 Key 放到小程序端。没有 Key 时接口会返回本地 fallback 天气，推荐功能仍可运行。

## 测试

```bash
pytest backend/tests
```
