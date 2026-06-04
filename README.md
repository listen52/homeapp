# 家庭点餐系统

这是一个本地优先的家庭点餐项目，用于家人手机点菜、厨师统一查看并处理订单。

- 后端：Python FastAPI + SQLite
- 浏览器预览版：`web-preview/`
- 微信小程序版：`miniprogram/`
- 核心功能：家庭邀请码登录、厨师 PIN 绑定、湘菜菜品库、点餐备注、热量筛选、天气/历史/季节推荐、自定义想吃菜品、厨师审核

## 新机器拉取后怎么启动

```bash
git clone https://github.com/listen52/homeapp.git
cd homeapp

python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

cp .env.example .env
```

然后编辑 `.env`。开发阶段可以先保留默认值，只需要把高德天气 Key 填进去：

```env
AMAP_WEATHER_KEY=你的高德天气key
AMAP_CITY_ADCODE=430100
FAMILY_INVITE_CODE=回家吃饭
CHEF_PIN=123456
DATABASE_URL=sqlite:///./family_menu.db
STATIC_BASE_URL=http://127.0.0.1:8000
ALLOW_DEV_LOGIN=true
```

`.env`、`.venv/`、`family_menu.db` 都是本地文件，不要提交到 git。

## 启动后端

```bash
source .venv/bin/activate
uvicorn backend.app.main:app --host 127.0.0.1 --port 8000 --reload
```

检查后端：

```bash
curl http://127.0.0.1:8000/health
```

正常会返回：

```json
{"ok":true}
```

## 启动浏览器预览版

另开一个终端：

```bash
python3 -m http.server 5173 --bind 127.0.0.1 --directory web-preview
```

然后打开：

```text
http://127.0.0.1:5173/
```

Ubuntu 上没有官方微信开发者工具时，优先用这个浏览器版本看效果。它使用同一个 FastAPI 后端，界面和交互按小程序标准设计。

## 第一次使用

1. 打开浏览器预览版或小程序。
2. 使用家庭邀请码登录，默认是 `回家吃饭`。
3. 进入厨师相关入口，使用默认 PIN `123456` 绑定厨师身份。
4. 点击 `导入湘菜模板`，初始化默认湘菜/家常菜菜品库。
5. 家人可以搜索、筛选、查看推荐、点餐、备注油盐辣和填写自定义想吃菜品。

如果新机器上看不到菜品，通常是因为 `family_menu.db` 是新生成的本地数据库，需要重新导入湘菜模板。

## 微信小程序版

小程序代码在：

```text
miniprogram/
```

接口地址默认在 `miniprogram/app.js` 里配置为：

```js
apiBase: 'http://127.0.0.1:8000'
```

如果在同一台电脑的微信开发者工具里调试，可以使用这个地址。如果手机真机访问，需要把它改成电脑的局域网 IP，例如：

```js
apiBase: 'http://192.168.1.20:8000'
```

生产环境上线时，需要配置 HTTPS 域名和微信小程序合法请求域名。

## 高德天气

后端读取 `.env` 里的 `AMAP_WEATHER_KEY`，Key 不会暴露到前端。

如果天气不显示，按顺序检查：

1. `.env` 是否填了 `AMAP_WEATHER_KEY`。
2. 填完 `.env` 后是否重启了后端。
3. `AMAP_CITY_ADCODE` 是否是目标城市，长沙默认 `430100`。
4. 高德 Key 是否开通了天气服务。

没有 Key 时后端会返回本地 fallback 天气，推荐功能仍能运行。

## 测试

```bash
source .venv/bin/activate
pytest backend/tests -q
find miniprogram -name '*.js' -print0 | xargs -0 -n1 node --check
node --check web-preview/app.js
```

## 常见问题

- 端口被占用：把 `8000` 或 `5173` 换成其他端口，同时更新前端里的后端地址。
- 看不到图片：确认 `miniprogram/assets/dishes/*.jpg` 存在。
- 看不到菜品：先导入湘菜模板。
- 点天气没变化：修改 `.env` 后必须重启后端。
- git push 失败：需要在本机配置 GitHub 登录，例如使用 `gh auth login` 或 Personal Access Token。

更多维护说明见 [docs/AGENT_HANDOFF.md](docs/AGENT_HANDOFF.md)。
