const { request } = require('../../utils/api')
const app = getApp()

const tasteTags = ['下饭', '清淡', '香辣', '酸辣', '汤', '低热量', '少油', '不辣', '高蛋白', '宴客']
const ranges = [
  { value: 'today', label: '今日' },
  { value: 'week', label: '本周' },
  { value: 'month', label: '本月' }
]

Page({
  data: {
    user: {},
    tasteTagOptions: tasteTags.map((label) => ({ label, selected: false })),
    ranges,
    calorieRange: 'today',
    stats: { total_calories: 0, item_count: 0, trend: [], items: [] },
    form: {
      nickname: '',
      taste_tags: [],
      taste_note: '',
      calorie_min: '',
      calorie_max: ''
    }
  },
  onShow() {
    if (!wx.getStorageSync('token')) {
      wx.redirectTo({ url: '/pages/login/login' })
      return
    }
    this.load()
  },
  async load() {
    const user = await request('/me')
    const stats = await request(`/me/calories?range=${this.data.calorieRange}`)
    wx.setStorageSync('user', user)
    app.globalData.user = user
    this.setData({
      user,
      stats,
      tasteTagOptions: tasteTags.map((label) => ({ label, selected: (user.taste_tags || []).indexOf(label) >= 0 })),
      form: {
        nickname: user.nickname || '',
        taste_tags: user.taste_tags || [],
        taste_note: user.taste_note || '',
        calorie_min: user.calorie_min === null || user.calorie_min === undefined ? '' : String(user.calorie_min),
        calorie_max: user.calorie_max === null || user.calorie_max === undefined ? '' : String(user.calorie_max)
      }
    })
    this.drawChart()
  },
  setField(e) {
    this.setData({ [`form.${e.currentTarget.dataset.key}`]: e.detail.value })
  },
  toggleTaste(e) {
    const tag = e.currentTarget.dataset.tag
    const next = new Set(this.data.form.taste_tags)
    if (next.has(tag)) next.delete(tag)
    else next.add(tag)
    const values = Array.from(next)
    this.setData({
      'form.taste_tags': values,
      tasteTagOptions: tasteTags.map((label) => ({ label, selected: values.indexOf(label) >= 0 }))
    })
  },
  async save() {
    const payload = {
      nickname: this.data.form.nickname.trim(),
      taste_tags: this.data.form.taste_tags,
      taste_note: this.data.form.taste_note,
      calorie_min: this.data.form.calorie_min ? Number(this.data.form.calorie_min) : null,
      calorie_max: this.data.form.calorie_max ? Number(this.data.form.calorie_max) : null
    }
    const user = await request('/me', { method: 'PATCH', data: payload })
    wx.setStorageSync('user', user)
    app.globalData.user = user
    wx.showToast({ title: '已保存' })
    this.load()
  },
  setRange(e) {
    this.setData({ calorieRange: e.currentTarget.dataset.value })
    this.load()
  },
  drawChart() {
    const trend = this.data.stats.trend || []
    const ctx = wx.createCanvasContext('calorieChart', this)
    const width = 320
    const height = 150
    const padX = 24
    const padY = 20
    ctx.clearRect(0, 0, width, height)
    ctx.setStrokeStyle('#d8caba')
    ctx.setLineWidth(1)
    ctx.beginPath()
    ctx.moveTo(padX, height - padY)
    ctx.lineTo(width - padX, height - padY)
    ctx.stroke()
    if (!trend.length) {
      ctx.draw()
      return
    }
    const max = Math.max(1, ...trend.map((item) => Number(item.calories) || 0))
    const points = trend.map((item, index) => {
      const x = trend.length === 1 ? width / 2 : padX + ((width - padX * 2) * index) / (trend.length - 1)
      const y = height - padY - ((Number(item.calories) || 0) / max) * (height - padY * 2)
      return { x, y, item }
    })
    ctx.setStrokeStyle('#2d5b45')
    ctx.setLineWidth(3)
    ctx.beginPath()
    points.forEach((point, index) => {
      if (index === 0) ctx.moveTo(point.x, point.y)
      else ctx.lineTo(point.x, point.y)
    })
    ctx.stroke()
    points.forEach((point) => {
      ctx.beginPath()
      ctx.setFillStyle(Number(point.item.calories) ? '#9d2f24' : '#fffaf2')
      ctx.setStrokeStyle('#9d2f24')
      ctx.arc(point.x, point.y, Number(point.item.calories) ? 4 : 3, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    })
    ctx.draw()
  },
  goChef() {
    wx.switchTab({ url: '/pages/chef/chef' })
  },
  logout() {
    wx.removeStorageSync('token')
    wx.removeStorageSync('user')
    app.globalData.token = ''
    app.globalData.user = null
    wx.redirectTo({ url: '/pages/login/login' })
  }
})
