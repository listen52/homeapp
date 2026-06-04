const API_BASE = 'http://127.0.0.1:8000'

const tasteTagOptions = ['下饭', '清淡', '香辣', '酸辣', '汤', '低热量', '少油', '不辣', '高蛋白', '宴客']
const calorieRanges = [
  { label: '全部热量', min: '', max: '' },
  { label: '<350 kcal', min: '', max: '350' },
  { label: '350-650', min: '350', max: '650' },
  { label: '>650 kcal', min: '650', max: '' }
]
const spicyRanges = [
  { label: '全部辣度', value: '' },
  { label: '不辣', value: '0' },
  { label: '微辣内', value: '1' },
  { label: '中辣内', value: '2' },
  { label: '重辣内', value: '4' }
]
const categories = ['', '荤菜', '素菜', '汤', '凉菜', '主食']
const levelOptions = {
  oil_level: ['少', '正常', '多'],
  salt_level: ['少', '正常', '多'],
  chili_level: ['不辣', '微辣', '正常', '多辣']
}
const statusLabels = {
  submitted: '待处理',
  accepted: '厨师已接单',
  rejected: '已驳回',
  replaced: '已换菜',
  done: '已完成',
  empty: '已取消'
}
let ordersPollTimer = null
let recommendationTimer = null
let recommendationPausedUntil = 0

const state = {
  token: localStorage.getItem('family_menu_token') || '',
  user: JSON.parse(localStorage.getItem('family_menu_user') || 'null'),
  view: localStorage.getItem('family_menu_view') || 'menu',
  dishes: [],
  orders: [],
  summary: { by_user: [], by_dish: [] },
  pendingDishes: [],
  recommendations: [],
  weather: {},
  calorieStats: { range: 'today', total_calories: 0, item_count: 0, trend: [], items: [] },
  calorieRange: 'today',
  selectedDish: null,
  editingItem: null,
  filterSheetOpen: false,
  customDishOpen: false,
  filters: {
    q: '',
    category: '',
    calorie: '全部热量',
    calorieMin: '',
    calorieMax: '',
    spicy: '全部辣度',
    spicyLevel: ''
  }
}

if (state.view === 'recommend') state.view = 'menu'
if (!['menu', 'orders', 'profile', 'chef'].includes(state.view)) state.view = 'menu'

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;')
}

function statusText(status) {
  return statusLabels[status] || status || ''
}

function dishTags(dish) {
  return [...(dish?.flavor_tags || []), ...(dish?.health_tags || [])]
}

function shouldShowChili(dish) {
  return dish?.category !== '汤' && !dishTags(dish).includes('清淡')
}

function toast(message) {
  const node = document.querySelector('#toast')
  node.textContent = message
  node.hidden = false
  clearTimeout(toast.timer)
  toast.timer = setTimeout(() => {
    node.hidden = true
  }, 1800)
}

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (state.token) headers.Authorization = `Bearer ${state.token}`
  const response = await fetch(`${API_BASE}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.data ? JSON.stringify(options.data) : undefined
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.detail || '请求失败')
  return data
}

function saveSession(data) {
  state.token = data.token
  state.user = data.user
  localStorage.setItem('family_menu_token', data.token)
  localStorage.setItem('family_menu_user', JSON.stringify(data.user))
}

function saveUser(user) {
  state.user = user
  localStorage.setItem('family_menu_user', JSON.stringify(user))
}

function logout() {
  stopOrdersPolling()
  stopRecommendationAutoScroll()
  state.token = ''
  state.user = null
  localStorage.removeItem('family_menu_token')
  localStorage.removeItem('family_menu_user')
  render()
}

function setView(view) {
  stopOrdersPolling()
  stopRecommendationAutoScroll()
  state.view = view
  localStorage.setItem('family_menu_view', view)
  render()
  loadCurrentView()
}

function imageUrl(path) {
  if (!path) return `${API_BASE}/static/dishes/default.jpg`
  if (path.startsWith('http')) return path
  return `${API_BASE}${path}`
}

function formatTime(value) {
  if (!value) return ''
  const date = new Date(value)
  return date.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function hero(eyebrow, title, subtitle = '') {
  return `
    <section class="hero">
      <div class="eyebrow">${escapeHtml(eyebrow)}</div>
      <div class="title">${escapeHtml(title)}</div>
      ${subtitle ? `<div class="subtitle">${escapeHtml(subtitle)}</div>` : ''}
    </section>
  `
}

function nav() {
  const items = [
    ['menu', '点菜', '🍚'],
    ['orders', '订单', '📋'],
    ['profile', '我的', '👤']
  ]
  return `
    <nav class="bottom-nav">
      ${items
        .map(
          ([view, label, icon]) => `
          <button class="nav-item ${state.view === view ? 'active' : ''}" data-view="${view}">
            <span class="nav-icon">${icon}</span>
            <span class="nav-label">${label}</span>
          </button>
        `
        )
        .join('')}
    </nav>
  `
}

function loginView() {
  return `
    <section class="screen login">
      ${hero('长沙家常饭', '回家吃饭', '家人点菜，厨师汇总，油盐辣和热量都提前说清楚。')}
      <form id="login-form" class="panel stack">
        <input class="input" name="nickname" placeholder="你的昵称" autocomplete="nickname" required />
        <input class="input" name="invite_code" placeholder="家庭邀请码" value="回家吃饭" required />
        <button class="button" type="submit">进入点菜</button>
      </form>
      <div class="top-actions">
        <button class="button ghost" id="dev-chef-login">用厨师身份试用</button>
      </div>
    </section>
  `
}

function weatherRecommendationPanel() {
  const weatherLine = `${state.weather.city || '长沙'} ${state.weather.weather || '天气读取中'} ${
    state.weather.temperature ? `${state.weather.temperature}°C` : ''
  }`
  const reason = state.recommendations[0]?.reasons?.[0] || '根据天气、季节、历史和口味偏好推荐'
  const cards = state.recommendations.length
    ? state.recommendations
        .map(
          (rec) => `
            <button class="rec-card" data-order-dish="${rec.dish.id}" data-rec-dish="1">
              <img src="${imageUrl(rec.dish.image_url)}" alt="${escapeHtml(rec.dish.name)}" />
              <div class="rec-copy">
                <strong>${escapeHtml(rec.dish.name)}</strong>
                <span>约 ${rec.dish.calories_per_plate} kcal/盘</span>
                <em>${escapeHtml(rec.reasons.slice(0, 2).join(' · '))}</em>
              </div>
            </button>
          `
        )
        .join('')
    : '<div class="empty compact">正在准备推荐</div>'
  return `
    <section class="recommend-panel">
      <div class="row space">
        <div>
          <div class="eyebrow">今日推荐</div>
          <div class="weather-line">${escapeHtml(weatherLine)}</div>
        </div>
        <div class="weather-reason">${escapeHtml(reason)}</div>
      </div>
      <div class="rec-marquee">
        <div class="rec-track" data-rec-track="1">${cards}</div>
      </div>
    </section>
  `
}

function filterPanel(mode = 'inline') {
  const prefix = mode === 'sheet' ? 'sheet-' : ''
  return `
    <section class="panel stack filter-panel ${mode === 'sheet' ? 'filter-panel-sheet' : ''}">
      <input id="${prefix}search-input" class="input" data-search-input="1" placeholder="搜索菜品、食材、感冒、清淡、下饭" value="${escapeHtml(state.filters.q)}" />
      <div class="chips">
        ${categories
          .map(
            (category) => `
              <button class="chip ${state.filters.category === category ? 'active' : ''}" data-category="${escapeHtml(category)}" data-filter-control="1">
                ${category || '全部'}
              </button>
            `
          )
          .join('')}
      </div>
      <div class="chips">
        ${calorieRanges
          .map(
            (item) => `
              <button class="chip ${state.filters.calorie === item.label ? 'active' : ''}" data-calorie="${item.label}" data-filter-control="1">
                ${item.label}
              </button>
            `
          )
          .join('')}
      </div>
      <div class="chips">
        ${spicyRanges
          .map(
            (item) => `
              <button class="chip ${state.filters.spicy === item.label ? 'active' : ''}" data-spicy="${item.label}" data-filter-control="1">
                ${item.label}
              </button>
            `
          )
          .join('')}
      </div>
    </section>
  `
}

function dishCard(dish, extra = '') {
  const tags = [...(dish.flavor_tags || []), ...(dish.health_tags || [])].slice(0, 7)
  return `
    <article class="dish-card">
      <img class="dish-image" src="${imageUrl(dish.image_url)}" alt="${escapeHtml(dish.name)}" loading="lazy" />
      <div class="dish-body">
        <div class="row space">
          <div class="dish-name">${escapeHtml(dish.name)}</div>
          <div class="dish-meta">约 ${dish.calories_per_plate} kcal/盘</div>
        </div>
        <div class="dish-meta">${escapeHtml(dish.category)} · 辣度 ${dish.spicy_level}/4</div>
        <div>${tags.map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join('')}</div>
        ${extra}
      </div>
    </article>
  `
}

function dishListHtml() {
  return state.dishes.length
    ? state.dishes
        .map((dish) => dishCard(dish, `<button class="button order-btn" data-order-dish="${dish.id}">点这道</button>`))
        .join('')
    : '<div class="empty">暂时没有符合条件的菜<br><button class="button small custom-empty-btn" type="button" data-open-custom-dish="1">直接告诉厨师想吃什么</button></div>'
}

function menuView() {
  return `
    <section class="screen">
      ${hero('今日想吃什么', '点菜', '推荐、搜索和筛选都在一个页面里，下滑后用右下角筛选。')}
      ${weatherRecommendationPanel()}
      ${filterPanel()}
      <div class="section-title">菜单</div>
      <div id="dish-list">${dishListHtml()}</div>
      <div class="floating-actions" id="menu-floating-actions">
        <button class="filter-fab" id="custom-dish-fab" type="button" data-open-custom-dish="1">想吃</button>
        <button class="filter-fab" id="filter-fab" type="button">筛选</button>
      </div>
      ${state.filterSheetOpen ? filterSheet() : ''}
      ${state.customDishOpen ? customDishSheet() : ''}
      ${state.selectedDish ? orderSheet() : ''}
    </section>
    ${nav()}
  `
}

function filterSheet() {
  return `
    <section class="filter-overlay">
      <div class="filter-overlay-mask" data-close-filter-sheet="1"></div>
      <div class="filter-popover stack">
        <div class="row space">
          <div>
            <div class="eyebrow">快速筛选</div>
            <div class="dish-name">找想吃的菜</div>
          </div>
          <button class="button small ghost" type="button" data-close-filter-sheet="1">关闭</button>
        </div>
        ${filterPanel('sheet')}
      </div>
    </section>
  `
}

function customDishSheet() {
  return `
    <section class="filter-overlay">
      <div class="filter-overlay-mask" data-close-custom-dish="1"></div>
      <form id="custom-dish-form" class="filter-popover stack custom-dish-popover">
        <div class="row space">
          <div>
            <div class="eyebrow">没找到想吃的菜</div>
            <div class="dish-name">告诉厨师</div>
          </div>
          <button class="button small ghost" type="button" data-close-custom-dish="1">关闭</button>
        </div>
        <input class="input" name="custom_dish_name" placeholder="想吃什么，比如 酸辣鸡丁" required />
        ${levelGroup('油', 'oil_level', '正常')}
        ${levelGroup('盐', 'salt_level', '正常')}
        ${levelGroup('辣椒', 'chili_level', '正常')}
        <textarea class="textarea" name="note" placeholder="备注，比如想吃清淡一点、不要香菜、可以换成家里有的食材"></textarea>
        <button class="button" type="submit">提交给厨师录入</button>
      </form>
    </section>
  `
}

function levelGroup(label, name, active) {
  return `
    <div>
      <div class="label">${label}</div>
      <div class="chips wrap">
        ${levelOptions[name]
          .map(
            (item) => `
              <label class="chip level-chip">
                <input type="radio" name="${name}" value="${item}" ${item === active ? 'checked' : ''} hidden />
                ${item}
              </label>
            `
          )
          .join('')}
      </div>
    </div>
  `
}

function orderSheet() {
  const dish = state.selectedDish
  const item = state.editingItem
  const chiliVisible = shouldShowChili(dish)
  return `
    <section class="sheet">
      <div class="sheet-mask" data-close-sheet="1"></div>
      <form id="order-form" class="sheet-panel stack">
        <div>
          <div class="dish-name">${escapeHtml(dish.name)}</div>
          <div class="dish-meta">约 ${dish.calories_per_plate} kcal/盘</div>
        </div>
        ${levelGroup('油', 'oil_level', item?.oil_level || '正常')}
        ${levelGroup('盐', 'salt_level', item?.salt_level || '正常')}
        ${chiliVisible ? levelGroup('辣椒', 'chili_level', item?.chili_level || '正常') : '<div class="dish-meta">这道菜默认不加辣椒</div>'}
        <textarea class="textarea" name="note" placeholder="备注，比如不要葱、少放酱油">${escapeHtml(item?.note || '')}</textarea>
        <button class="button" type="submit">${item ? '保存修改' : '提交给厨师'}</button>
      </form>
    </section>
  `
}

function ordersView() {
  return `
    <section class="screen">
      ${hero('点餐记录', '订单', '厨师未处理前可以修改油盐辣备注，或删除这道菜。')}
      ${
        state.orders.length
          ? state.orders
              .map(
                (order) => `
                  <article class="order-card">
                    <div class="order-body">
                      <div class="row space">
                        <div class="dish-name">点餐 ${formatTime(order.created_at)}</div>
                        <div class="status">${escapeHtml(statusText(order.status))}</div>
                      </div>
                      ${order.items
                        .map(
                          (item) => `
                            <div class="order-line">
                              <div class="row space">
                                <strong>${escapeHtml(item.dish.name)}</strong>
                                <span class="status">${escapeHtml(statusText(item.status))}</span>
                              </div>
                              <div class="dish-meta">约 ${item.dish.calories_per_plate} kcal/盘 · 油${escapeHtml(item.oil_level)} / 盐${escapeHtml(item.salt_level)} / 辣${escapeHtml(item.chili_level)}</div>
                              ${item.note ? `<div class="dish-meta">备注：${escapeHtml(item.note)}</div>` : ''}
                              ${item.replacement_dish ? `<div class="dish-meta">厨师换成：${escapeHtml(item.replacement_dish.name)}</div>` : ''}
                              ${item.rejection_reason ? `<div class="dish-meta">原因：${escapeHtml(item.rejection_reason)}</div>` : ''}
                              ${
                                item.status === 'submitted'
                                  ? `<div class="action-row">
                                      <button class="button small secondary" data-edit-item="${item.id}">修改</button>
                                      <button class="button small ghost" data-delete-item="${item.id}">删除</button>
                                    </div>`
                                  : ''
                              }
                            </div>
                          `
                        )
                        .join('')}
                    </div>
                  </article>
                `
              )
              .join('')
          : '<div class="empty">还没有点餐</div>'
      }
      ${state.selectedDish ? orderSheet() : ''}
    </section>
    ${nav()}
  `
}

function calorieTrendChartHtml() {
  const trend = state.calorieStats.trend || []
  if (!trend.length) return '<div class="empty compact">暂无趋势数据</div>'

  const width = 320
  const height = 156
  const padX = 28
  const padY = 22
  const displayMaxCalories = Math.max(0, ...trend.map((item) => Number(item.calories) || 0))
  const maxCalories = Math.max(1, displayMaxCalories)
  const plotWidth = width - padX * 2
  const plotHeight = height - padY * 2
  const points = trend.map((item, index) => {
    const x = trend.length === 1 ? width / 2 : padX + (plotWidth * index) / (trend.length - 1)
    const y = height - padY - ((Number(item.calories) || 0) / maxCalories) * plotHeight
    return { ...item, x, y }
  })
  const line = points.map((item) => `${item.x.toFixed(1)},${item.y.toFixed(1)}`).join(' ')
  const labels = points.filter((_, index) => {
    if (trend.length <= 8) return true
    return index === 0 || index === trend.length - 1 || index % 7 === 0
  })
  const allZero = trend.every((item) => !Number(item.calories))

  return `
    <div class="trend-card">
      <div class="row space">
        <div class="label tight">热量趋势</div>
        <div class="dish-meta">最高 ${displayMaxCalories} kcal</div>
      </div>
      <svg class="trend-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="热量摄入趋势">
        <line x1="${padX}" y1="${height - padY}" x2="${width - padX}" y2="${height - padY}" class="trend-axis" />
        <line x1="${padX}" y1="${padY}" x2="${padX}" y2="${height - padY}" class="trend-axis subtle" />
        <polyline class="trend-fill-line" points="${line}" />
        ${points
          .map(
            (item) => `
              <circle class="trend-dot ${Number(item.calories) ? 'active' : ''}" cx="${item.x.toFixed(1)}" cy="${item.y.toFixed(1)}" r="${Number(item.calories) ? 4 : 3}">
                <title>${escapeHtml(item.label)} ${Number(item.calories) || 0} kcal</title>
              </circle>
            `
          )
          .join('')}
        ${labels
          .map(
            (item) => `
              <text class="trend-label" x="${item.x.toFixed(1)}" y="${height - 4}" text-anchor="middle">${escapeHtml(item.label)}</text>
            `
          )
          .join('')}
      </svg>
      ${allZero ? '<div class="trend-empty">这个时间段还没有已完成菜品</div>' : ''}
    </div>
  `
}

function profileView() {
  const selectedTags = new Set(state.user?.taste_tags || [])
  return `
    <section class="screen">
      ${hero('我的信息', '我的', '这些偏好会参与推荐，热量只统计厨师标记完成的菜。')}
      <form id="profile-form" class="panel stack">
        <input class="input" name="nickname" placeholder="昵称" value="${escapeHtml(state.user?.nickname || '')}" required />
        <div class="label">喜欢的口味</div>
        <div class="chips wrap">
          ${tasteTagOptions
            .map(
              (tag) => `
                <label class="chip level-chip">
                  <input type="checkbox" name="taste_tags" value="${tag}" ${selectedTags.has(tag) ? 'checked' : ''} hidden />
                  ${tag}
                </label>
              `
            )
            .join('')}
        </div>
        <textarea class="textarea" name="taste_note" placeholder="自由备注，比如喜欢少油、微辣、不要太咸">${escapeHtml(state.user?.taste_note || '')}</textarea>
        <div class="grid-two">
          <input class="input" name="calorie_min" type="number" min="0" placeholder="最低热量" value="${state.user?.calorie_min ?? ''}" />
          <input class="input" name="calorie_max" type="number" min="0" placeholder="最高热量" value="${state.user?.calorie_max ?? ''}" />
        </div>
        <button class="button" type="submit">保存信息</button>
      </form>

      <div class="section-title">摄入热量</div>
      <section class="panel stack">
        <div class="chips">
          ${[
            ['today', '今日'],
            ['week', '本周'],
            ['month', '本月']
          ]
            .map(
              ([value, label]) => `<button class="chip ${state.calorieRange === value ? 'active' : ''}" data-calorie-range="${value}">${label}</button>`
            )
            .join('')}
        </div>
        <div class="calorie-total">${state.calorieStats.total_calories || 0}<span> kcal</span></div>
        <div class="dish-meta">已完成菜品 ${state.calorieStats.item_count || 0} 道</div>
        ${calorieTrendChartHtml()}
        ${
          state.calorieStats.items?.length
            ? state.calorieStats.items
                .map(
                  (item) => `
                    <div class="order-line">
                      <div class="row space">
                        <strong>${escapeHtml(item.dish_name)}</strong>
                        <span class="status">${item.calories} kcal</span>
                      </div>
                      <div class="dish-meta">${formatTime(item.updated_at)}</div>
                    </div>
                  `
                )
                .join('')
            : '<div class="empty compact">这个时间段还没有已完成菜品</div>'
        }
      </section>

      <div class="top-actions">
        <button class="button ghost" data-view="chef">厨师入口</button>
        <button class="button ghost" id="logout">退出登录</button>
      </div>
    </section>
    ${nav()}
  `
}

function chefView() {
  if (!state.user?.is_chef) {
    return `
      <section class="screen">
        ${hero('厨师工作台', '今天做什么', '输入厨师 PIN 后可以导入湘菜模板、查看汇总、处理订单。')}
        <form id="chef-form" class="panel stack">
          <input class="input" name="pin" type="password" placeholder="厨师 PIN，默认 123456" required />
          <button class="button secondary" type="submit">进入厨师台</button>
        </form>
      </section>
      ${nav()}
    `
  }
  return `
    <section class="screen">
      ${hero('厨师工作台', '今天做什么', '按点餐人查看，也可以按菜品汇总。')}
      <section class="panel stack">
        <div class="grid-two">
          <button class="button secondary" id="import-defaults">导入湘菜模板</button>
          <button class="button ghost" id="refresh-chef">刷新汇总</button>
        </div>
      </section>
      <div class="section-title">按人</div>
      ${
        state.summary.by_user.length
          ? state.summary.by_user
              .map(
                (person) => `
                  <article class="order-card">
                    <div class="order-body">
                      <div class="dish-name">${escapeHtml(person.user)}</div>
                      ${person.items
                        .map(
                          (item) => `
                            <div class="chef-line">
                              <div class="row space">
                                <strong>${escapeHtml(item.dish)}</strong>
                                <span class="dish-meta">${escapeHtml(statusText(item.status))}</span>
                              </div>
                              ${item.dish_review_status === 'pending' ? '<span class="tag pending-tag">待录入菜</span>' : ''}
                              <div class="dish-meta">油${escapeHtml(item.oil)} / 盐${escapeHtml(item.salt)} / 辣${escapeHtml(item.chili)} ${escapeHtml(item.note || '')}</div>
                              <div class="action-row">
                                <button class="button small secondary" data-status="accepted" data-item="${item.item_id}">接单</button>
                                <button class="button small" data-status="done" data-item="${item.item_id}">完成</button>
                                <button class="button small ghost" data-status="rejected" data-item="${item.item_id}">驳回</button>
                              </div>
                            </div>
                          `
                        )
                        .join('')}
                    </div>
                  </article>
                `
              )
              .join('')
          : '<div class="empty">暂无点餐</div>'
      }
      <div class="section-title">待录入菜</div>
      ${
        state.pendingDishes.length
          ? state.pendingDishes
              .map(
                (dish) => `
                  <article class="order-card">
                    <div class="order-body">
                      <div class="row space">
                        <div>
                          <div class="dish-name">${escapeHtml(dish.name)}</div>
                          <div class="dish-meta">家人想吃，补齐热量和分类后会进入正式菜单</div>
                        </div>
                        <button class="button small secondary" data-approve-pending="${dish.id}">录入</button>
                      </div>
                    </div>
                  </article>
                `
              )
              .join('')
          : '<div class="empty compact">暂无待录入菜</div>'
      }
      <div class="section-title">按菜汇总</div>
      ${
        state.summary.by_dish.length
          ? state.summary.by_dish
              .map(
                (item) => `
                  <article class="order-card">
                    <div class="order-body">
                      <div class="row space">
                        <div class="dish-name">${escapeHtml(item.dish)}</div>
                        <div class="status">${item.count} 人</div>
                      </div>
                      <div class="dish-meta">点餐人：${escapeHtml(item.people.join('、'))}</div>
                      ${(item.notes || []).map((note) => `<div class="dish-meta">${escapeHtml(note)}</div>`).join('')}
                    </div>
                  </article>
                `
              )
              .join('')
          : '<div class="empty">暂无汇总</div>'
      }
    </section>
    ${nav()}
  `
}

function render() {
  const root = document.querySelector('#app')
  if (!state.token) {
    root.innerHTML = loginView()
    bindEvents()
    return
  }

  const views = {
    menu: menuView,
    orders: ordersView,
    profile: profileView,
    chef: chefView
  }
  root.innerHTML = (views[state.view] || menuView)()
  bindEvents()
}

function queryForDishes() {
  const params = new URLSearchParams()
  if (state.filters.q) params.set('q', state.filters.q)
  if (state.filters.category) params.set('category', state.filters.category)
  if (state.filters.calorieMin) params.set('calorie_min', state.filters.calorieMin)
  if (state.filters.calorieMax) params.set('calorie_max', state.filters.calorieMax)
  if (state.filters.spicyLevel) params.set('spicy_level', state.filters.spicyLevel)
  return params.toString()
}

function recommendationQuery() {
  const params = new URLSearchParams()
  if (state.user?.calorie_min) params.set('calorie_min', state.user.calorie_min)
  if (state.user?.calorie_max) params.set('calorie_max', state.user.calorie_max)
  return params.toString()
}

async function loadMenu() {
  const [weather, recommendations, dishes] = await Promise.all([
    api('/weather'),
    api(`/recommendations?${recommendationQuery()}`),
    api(`/dishes?${queryForDishes()}`)
  ])
  state.weather = weather
  state.recommendations = recommendations
  state.dishes = dishes
  render()
}

async function loadDishes() {
  const requestId = (loadDishes.requestId || 0) + 1
  loadDishes.requestId = requestId
  const dishes = await api(`/dishes?${queryForDishes()}`)
  if (requestId !== loadDishes.requestId) return
  state.dishes = dishes
  renderDishList()
}

async function loadOrders({ silent = false } = {}) {
  if (silent && state.view !== 'orders') return
  state.orders = await api('/orders/my')
  if (state.view === 'orders') render()
}

async function loadProfile() {
  saveUser(await api('/me'))
  state.calorieStats = await api(`/me/calories?range=${state.calorieRange}`)
  render()
}

async function loadChef() {
  if (!state.user?.is_chef) return
  const [summary, pendingDishes] = await Promise.all([api('/chef/summary'), api('/chef/pending-dishes')])
  state.summary = summary
  state.pendingDishes = pendingDishes
  render()
}

function loadCurrentView() {
  if (!state.token) return
  if (state.view !== 'orders') stopOrdersPolling()
  if (state.view !== 'menu') stopRecommendationAutoScroll()
  if (state.view === 'menu') loadMenu().catch((err) => toast(err.message))
  if (state.view === 'orders') {
    loadOrders().catch((err) => toast(err.message))
    startOrdersPolling()
  }
  if (state.view === 'profile') loadProfile().catch((err) => toast(err.message))
  if (state.view === 'chef') loadChef().catch((err) => toast(err.message))
}

function startOrdersPolling() {
  stopOrdersPolling()
  if (state.view !== 'orders') return
  ordersPollTimer = window.setInterval(() => {
    loadOrders({ silent: true }).catch((err) => console.error(err))
  }, 10000)
}

function stopOrdersPolling() {
  if (!ordersPollTimer) return
  window.clearInterval(ordersPollTimer)
  ordersPollTimer = null
}

function pauseRecommendationAutoScroll(ms = 5000) {
  recommendationPausedUntil = Date.now() + ms
}

function startRecommendationAutoScroll() {
  stopRecommendationAutoScroll()
  const track = document.querySelector('[data-rec-track]')
  if (state.view !== 'menu' || !track || track.children.length < 2) return
  recommendationTimer = window.setInterval(() => {
    if (Date.now() < recommendationPausedUntil) return
    const cards = Array.from(track.children)
    const currentIndex = Math.max(
      0,
      cards.findIndex((card, index) => {
        const next = cards[index + 1]
        return !next || track.scrollLeft < next.offsetLeft - track.offsetLeft - 8
      })
    )
    const nextCard = cards[currentIndex + 1] || cards[0]
    track.scrollTo({ left: nextCard.offsetLeft - track.offsetLeft, behavior: 'smooth' })
  }, 2800)
}

function stopRecommendationAutoScroll() {
  if (!recommendationTimer) return
  window.clearInterval(recommendationTimer)
  recommendationTimer = null
}

function findDishForOrder(id) {
  const allDishes = [
    ...state.dishes,
    ...state.recommendations.map((item) => item.dish),
    ...state.orders.flatMap((order) => order.items.map((item) => item.dish))
  ]
  return allDishes.find((dish) => String(dish.id) === String(id))
}

function bindDishListEvents(root = document) {
  root.querySelectorAll('[data-order-dish]').forEach((node) => {
    node.addEventListener('click', () => {
      const dish = findDishForOrder(node.dataset.orderDish)
      if (dish) openOrderSheet(dish)
    })
  })
}

function renderDishList() {
  const list = document.querySelector('#dish-list')
  if (!list) {
    render()
    return
  }
  list.innerHTML = dishListHtml()
  bindDishListEvents(list)
  updateFilterFab()
}

function refreshFilterState() {
  document.querySelectorAll('[data-category]').forEach((node) => {
    node.classList.toggle('active', state.filters.category === node.dataset.category)
  })
  document.querySelectorAll('[data-calorie]').forEach((node) => {
    node.classList.toggle('active', state.filters.calorie === node.dataset.calorie)
  })
  document.querySelectorAll('[data-spicy]').forEach((node) => {
    node.classList.toggle('active', state.filters.spicy === node.dataset.spicy)
  })
}

function openOrderSheet(dish, item = null) {
  state.filterSheetOpen = false
  state.selectedDish = dish
  state.editingItem = item
  render()
}

function closeOrderSheet() {
  state.selectedDish = null
  state.editingItem = null
  render()
}

function openFilterSheet() {
  state.filterSheetOpen = true
  state.customDishOpen = false
  render()
  window.setTimeout(() => document.querySelector('#sheet-search-input')?.focus(), 120)
}

function closeFilterSheet() {
  state.filterSheetOpen = false
  render()
}

function openCustomDishSheet() {
  state.customDishOpen = true
  state.filterSheetOpen = false
  render()
  window.setTimeout(() => document.querySelector('[name="custom_dish_name"]')?.focus(), 120)
}

function closeCustomDishSheet() {
  state.customDishOpen = false
  render()
}

function updateFilterFab() {
  const actions = document.querySelector('#menu-floating-actions')
  if (!actions) return
  actions.classList.toggle('visible', state.view === 'menu' && window.scrollY > 360)
}

function bindEvents() {
  document.querySelectorAll('[data-view]').forEach((node) => {
    node.addEventListener('click', () => setView(node.dataset.view))
  })

  document.querySelector('#filter-fab')?.addEventListener('click', openFilterSheet)
  document.querySelectorAll('[data-close-filter-sheet]').forEach((node) => {
    node.addEventListener('click', closeFilterSheet)
  })
  document.querySelectorAll('[data-open-custom-dish]').forEach((node) => {
    node.addEventListener('click', openCustomDishSheet)
  })
  document.querySelectorAll('[data-close-custom-dish]').forEach((node) => {
    node.addEventListener('click', closeCustomDishSheet)
  })
  const recTrack = document.querySelector('[data-rec-track]')
  if (recTrack) {
    ;['pointerdown', 'touchstart', 'wheel'].forEach((eventName) => {
      recTrack.addEventListener(eventName, () => pauseRecommendationAutoScroll(), { passive: true })
    })
    startRecommendationAutoScroll()
  }

  document.querySelector('#login-form')?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const nickname = form.get('nickname').toString().trim()
    try {
      const data = await api('/auth/login', {
        method: 'POST',
        data: { nickname, invite_code: form.get('invite_code'), dev_openid: nickname }
      })
      saveSession(data)
      state.view = 'menu'
      toast('登录成功')
      render()
      loadMenu()
    } catch (err) {
      toast(err.message)
    }
  })

  document.querySelector('#dev-chef-login')?.addEventListener('click', async () => {
    try {
      const data = await api('/auth/login', {
        method: 'POST',
        data: { nickname: '厨师', invite_code: '回家吃饭', dev_openid: 'chef-web' }
      })
      saveSession(data)
      const chef = await api('/auth/bind-chef', { method: 'POST', data: { pin: '123456' } })
      saveUser(chef)
      state.view = 'chef'
      render()
      loadChef()
    } catch (err) {
      toast(err.message)
    }
  })

  document.querySelectorAll('[data-search-input]').forEach((node) => {
    node.addEventListener('input', (event) => {
      state.filters.q = event.target.value
      document.querySelectorAll('[data-search-input]').forEach((input) => {
        if (input !== event.target) input.value = state.filters.q
      })
      clearTimeout(bindEvents.searchTimer)
      bindEvents.searchTimer = setTimeout(() => loadDishes().catch((err) => toast(err.message)), 220)
    })
  })

  document.querySelectorAll('[data-category]').forEach((node) => {
    node.addEventListener('click', () => {
      state.filters.category = node.dataset.category
      refreshFilterState()
      loadDishes().catch((err) => toast(err.message))
    })
  })

  document.querySelectorAll('[data-calorie]').forEach((node) => {
    node.addEventListener('click', () => {
      const range = calorieRanges.find((item) => item.label === node.dataset.calorie)
      state.filters.calorie = range.label
      state.filters.calorieMin = range.min
      state.filters.calorieMax = range.max
      refreshFilterState()
      loadDishes().catch((err) => toast(err.message))
    })
  })

  document.querySelectorAll('[data-spicy]').forEach((node) => {
    node.addEventListener('click', () => {
      const range = spicyRanges.find((item) => item.label === node.dataset.spicy)
      state.filters.spicy = range.label
      state.filters.spicyLevel = range.value
      refreshFilterState()
      loadDishes().catch((err) => toast(err.message))
    })
  })

  bindDishListEvents()

  document.querySelectorAll('[data-edit-item]').forEach((node) => {
    node.addEventListener('click', () => {
      const item = state.orders.flatMap((order) => order.items).find((entry) => String(entry.id) === String(node.dataset.editItem))
      if (item) openOrderSheet(item.dish, item)
    })
  })

  document.querySelectorAll('[data-delete-item]').forEach((node) => {
    node.addEventListener('click', async () => {
      if (!window.confirm('确定删除这道菜吗？')) return
      try {
        await api(`/orders/my/items/${node.dataset.deleteItem}`, { method: 'DELETE' })
        toast('已删除')
        await loadOrders()
      } catch (err) {
        toast(err.message)
      }
    })
  })

  document.querySelector('[data-close-sheet]')?.addEventListener('click', closeOrderSheet)

  document.querySelector('#order-form')?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const payload = {
      oil_level: form.get('oil_level'),
      salt_level: form.get('salt_level'),
      chili_level: shouldShowChili(state.selectedDish) ? form.get('chili_level') : '不辣',
      note: form.get('note') || ''
    }
    try {
      if (state.editingItem) {
        await api(`/orders/my/items/${state.editingItem.id}`, { method: 'PATCH', data: payload })
        toast('已保存修改')
        state.selectedDish = null
        state.editingItem = null
        await loadOrders()
      } else {
        await api('/orders', { method: 'POST', data: { items: [{ dish_id: state.selectedDish.id, ...payload }] } })
        state.selectedDish = null
        toast('已提交给厨师')
        render()
      }
    } catch (err) {
      toast(err.message)
    }
  })

  document.querySelector('#custom-dish-form')?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const name = form.get('custom_dish_name').toString().trim()
    if (!name) return
    try {
      await api('/orders', {
        method: 'POST',
        data: {
          items: [
            {
              custom_dish_name: name,
              oil_level: form.get('oil_level'),
              salt_level: form.get('salt_level'),
              chili_level: form.get('chili_level'),
              note: form.get('note') || ''
            }
          ]
        }
      })
      state.customDishOpen = false
      toast('已提交给厨师录入')
      render()
    } catch (err) {
      toast(err.message)
    }
  })

  document.querySelector('#profile-form')?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const payload = {
      nickname: form.get('nickname').toString().trim(),
      taste_tags: form.getAll('taste_tags'),
      taste_note: form.get('taste_note') || '',
      calorie_min: form.get('calorie_min') ? Number(form.get('calorie_min')) : null,
      calorie_max: form.get('calorie_max') ? Number(form.get('calorie_max')) : null
    }
    try {
      saveUser(await api('/me', { method: 'PATCH', data: payload }))
      toast('已保存')
      await loadProfile()
    } catch (err) {
      toast(err.message)
    }
  })

  document.querySelectorAll('[data-calorie-range]').forEach((node) => {
    node.addEventListener('click', async () => {
      state.calorieRange = node.dataset.calorieRange
      await loadProfile().catch((err) => toast(err.message))
    })
  })

  document.querySelector('#logout')?.addEventListener('click', logout)

  document.querySelector('#chef-form')?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    try {
      saveUser(await api('/auth/bind-chef', { method: 'POST', data: { pin: form.get('pin') } }))
      toast('已进入厨师台')
      render()
      loadChef()
    } catch (err) {
      toast(err.message)
    }
  })

  document.querySelector('#import-defaults')?.addEventListener('click', async () => {
    try {
      const result = await api('/dishes/import-defaults', { method: 'POST', data: {} })
      toast(`导入 ${result.imported} 道，跳过 ${result.skipped} 道`)
      await loadChef()
    } catch (err) {
      toast(err.message)
    }
  })

  document.querySelector('#refresh-chef')?.addEventListener('click', () => loadChef().catch((err) => toast(err.message)))

  document.querySelectorAll('[data-status]').forEach((node) => {
    node.addEventListener('click', async () => {
      try {
        await api(`/chef/order-items/${node.dataset.item}`, {
          method: 'PATCH',
          data: {
            status: node.dataset.status,
            rejection_reason: node.dataset.status === 'rejected' ? '今天不做这道' : ''
          }
        })
        await loadChef()
      } catch (err) {
        toast(err.message)
      }
    })
  })

  document.querySelectorAll('[data-approve-pending]').forEach((node) => {
    node.addEventListener('click', async () => {
      const dish = state.pendingDishes.find((item) => String(item.id) === String(node.dataset.approvePending))
      if (!dish) return
      const category = window.prompt('分类：荤菜/素菜/汤/凉菜/主食', '荤菜') || '荤菜'
      const calories = Number(window.prompt('每盘热量 kcal', '500') || 500)
      try {
        await api(`/chef/pending-dishes/${dish.id}`, {
          method: 'PATCH',
          data: {
            category,
            calories_per_plate: Number.isFinite(calories) ? calories : 500,
            description: dish.description || `${dish.name}，由家人临时点菜后录入。`,
            image_url: dish.image_url || '/static/dishes/default.jpg',
            flavor_tags: ['家常'],
            health_tags: [],
            season_tags: ['四季'],
            weather_tags: [],
            ingredients: []
          }
        })
        toast('已加入菜单')
        await loadChef()
      } catch (err) {
        toast(err.message)
      }
    })
  })

  updateFilterFab()
}

window.addEventListener('scroll', updateFilterFab, { passive: true })

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.selectedDish) closeOrderSheet()
  if (event.key === 'Escape' && state.customDishOpen) closeCustomDishSheet()
})

window.familyMenuDebug = { state, logout, setView, loadCurrentView }

render()
loadCurrentView()
