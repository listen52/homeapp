const { request } = require('../../utils/api')
const app = getApp()

Page({
  data: {
    apiBase: app.globalData.apiBase,
    weather: {},
    items: [],
    activeRange: '不限热量',
    ranges: [
      { label: '不限热量', min: null, max: null },
      { label: '轻一点', min: null, max: 350 },
      { label: '正常一餐', min: 350, max: 650 },
      { label: '扎实一点', min: 650, max: null }
    ]
  },
  onShow() {
    if (!wx.getStorageSync('token')) {
      wx.redirectTo({ url: '/pages/login/login' })
      return
    }
    this.load()
  },
  async load() {
    const weather = await request('/weather')
    const range = this.data.ranges.find((item) => item.label === this.data.activeRange)
    const params = []
    if (range && range.min !== null) params.push(`calorie_min=${range.min}`)
    if (range && range.max !== null) params.push(`calorie_max=${range.max}`)
    const rawItems = await request(`/recommendations?${params.join('&')}`)
    const items = rawItems.map((item) => ({ ...item, id: item.dish.id }))
    this.setData({ weather, items })
  },
  setRange(e) {
    this.setData({ activeRange: e.currentTarget.dataset.item.label })
    this.load()
  }
})
