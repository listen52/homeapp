# Agent 交接说明

这份文档给后续维护这个项目的人或 agent 使用。目标是拉取代码后能快速理解项目、跑起来、定位常见问题。

## 项目状态

- 项目名称：家庭点餐系统
- 主要场景：家人手机点餐，厨师统一查看、驳回、换菜、处理订单
- 技术栈：Python FastAPI、SQLite、原生微信小程序、H5 预览版
- 当前菜品：默认湘菜/家常菜库，约 120 道，图片使用统一 768x768 JPG
- 当前策略：保留浏览器预览版，同时维护小程序版

## 重要目录

```text
backend/app/              FastAPI 后端
backend/app/main.py       API 路由、启动、SQLite 轻量迁移
backend/app/models.py     SQLAlchemy 数据模型
backend/app/schemas.py    Pydantic 请求/响应结构
backend/app/seed_data.py  默认菜品、热量、推荐标签、图片路径
backend/tests/            后端测试
web-preview/              浏览器预览版
miniprogram/              微信小程序版
miniprogram/assets/dishes 菜品图片
```

## 不要提交的内容

这些文件只属于本机环境：

```text
.env
.venv/
family_menu.db
.pytest_cache/
__pycache__/
```

如果要修改忽略规则，先检查 `.gitignore`，不要把天气 Key、数据库或虚拟环境提交进仓库。

## 本地启动流程

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn backend.app.main:app --host 127.0.0.1 --port 8000 --reload
```

另开终端启动 H5：

```bash
python3 -m http.server 5173 --bind 127.0.0.1 --directory web-preview
```

打开：

```text
http://127.0.0.1:5173/
```

## 环境变量

`.env.example` 是模板。常用字段：

```env
AMAP_WEATHER_KEY=
AMAP_CITY_ADCODE=430100
FAMILY_INVITE_CODE=回家吃饭
CHEF_PIN=123456
DATABASE_URL=sqlite:///./family_menu.db
STATIC_BASE_URL=http://127.0.0.1:8000
ALLOW_DEV_LOGIN=true
```

修改 `.env` 后必须重启后端。高德天气 Key 只放后端，不放小程序端。

## 关键业务功能

- 登录：家庭邀请码登录，开发阶段允许 dev login。
- 厨师绑定：使用 `CHEF_PIN` 绑定厨师身份。
- 菜品库：默认本地数据库为空，需要导入湘菜模板。
- 点餐：支持油、盐、辣等口味项；不同菜品可配置不同口味项。
- 自定义想吃：家人找不到菜时可以提交自定义菜名，后端创建待审核菜品。
- 厨师审核：厨师可以批准待审核菜品，使其进入正式菜品库。
- 推荐：结合历史、热量偏好、天气、季节、标签做推荐。
- 我的页面：个人偏好、近期热量、日/周/月统计和图表。

## API 入口提示

常用后端入口在 `backend/app/main.py`：

- `GET /health`
- `POST /auth/login`
- `POST /auth/bind-chef`
- `GET /dishes`
- `POST /dishes/import-defaults`
- `POST /orders`
- `GET /me`
- `PATCH /me`
- `GET /me/calories`
- `GET /chef/pending-dishes`
- `PATCH /chef/pending-dishes/{dish_id}`

## 前端维护提示

浏览器预览版：

- `web-preview/index.html`
- `web-preview/app.js`
- `web-preview/styles.css`

微信小程序版：

- `miniprogram/app.js`：全局配置和 API 地址
- `miniprogram/pages/menu/`：点菜、推荐、筛选、自定义想吃
- `miniprogram/pages/my-orders/`：我的订单、编辑、删除、状态展示
- `miniprogram/pages/profile/`：我的信息、口味偏好、热量图表
- `miniprogram/pages/chef/`：厨师台、订单处理、待审核菜品

如果后端不在同一台机器，小程序和 H5 的 API 地址都要改成可访问的后端地址。手机真机访问时通常要使用局域网 IP。

## 测试清单

改代码后优先执行：

```bash
pytest backend/tests -q
find miniprogram -name '*.js' -print0 | xargs -0 -n1 node --check
node --check web-preview/app.js
```

图片检查可以用：

```bash
find miniprogram/assets/dishes -type f -name '*.jpg' | wc -l
```

当前图片应是 JPG，尺寸统一为 768x768。不要重新引入 `.png` 菜品图，除非同步更新代码引用和样式。

## 常见排查

天气不显示：

- 检查 `.env` 是否填入 `AMAP_WEATHER_KEY`。
- 重启 `uvicorn`。
- 检查高德 Key 是否开通天气服务。
- 检查 `AMAP_CITY_ADCODE`，长沙默认 `430100`。

没有菜品：

- 新机器上的 `family_menu.db` 是空的。
- 登录厨师后执行导入湘菜模板。
- 或调用 `POST /dishes/import-defaults`。

图片不显示：

- 确认 `miniprogram/assets/dishes/*.jpg` 存在。
- 确认后端静态文件路径和 `STATIC_BASE_URL`。
- 浏览器里看 Network 是否请求到 `127.0.0.1:8000/static/dishes/...jpg`。

搜索输入卡顿：

- 之前修过输入框实时搜索导致焦点丢失的问题。
- 再改菜单页时注意不要在每次输入时重建整个搜索区域或强制切换筛选浮层状态。

筛选浮层：

- 用户希望下滑后页面不固定常驻搜索框。
- 右下角 `筛选` 按钮弹出顶部卡片式筛选框，背景保留透明感，不要整屏遮挡。

订单状态：

- 前端展示必须使用中文状态。
- 用户订单里的编号展示不要直接使用数据库自增 id 作为“第几项”的视觉编号。

## Git 说明

本仓库远程地址：

```text
https://github.com/listen52/homeapp.git
```

如果 `git push` 提示无法读取用户名，说明当前机器没有 GitHub 凭据。可以用：

```bash
gh auth login
```

或者配置 GitHub Personal Access Token 后再推送。
