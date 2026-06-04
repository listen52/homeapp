const { request } = require('../../utils/api')
const app = getApp()

Page({
  data: {
    apiBase: app.globalData.apiBase,
    weather: {},
    recommendations: [],
    weatherReason: '根据天气、季节、历史和口味偏好推荐',
    q: '',
    category: '',
    calorieLabel: '全部热量',
    calorieMin: null,
    calorieMax: null,
    spicyLabel: '全部辣度',
    spicyLevel: null,
    dishes: [],
    selectedDish: null,
    showChili: true,
    filterOpen: false,
    customOpen: false,
    showFilterFab: false,
    customForm: { name: '', oil_level: '正常', salt_level: '正常', chili_level: '正常', note: '' },
    orderForm: { oil_level: '正常', salt_level: '正常', chili_level: '正常', note: '' },
    levels: {
      oil: ['少', '正常', '多'],
      salt: ['少', '正常', '多'],
      chili: ['不辣', '微辣', '正常', '多辣']
    },
    categories: ['', '荤菜', '素菜', '汤', '凉菜', '主食'],
    calorieRanges: [
      { label: '全部热量', min: null, max: null },
      { label: '<350 kcal', min: null, max: 350 },
      { label: '350-650', min: 350, max: 650 },
      { label: '>650 kcal', min: 650, max: null }
    ],
    spicyRanges: [
      { label: '全部辣度', value: null },
      { label: '不辣', value: 0 },
      { label: '微辣内', value: 1 },
      { label: '中辣内', value: 2 },
      { label: '重辣内', value: 4 }
    ]
  },
  onShow() {
    if (!wx.getStorageSync('token')) {
      wx.redirectTo({ url: '/pages/login/login' })
      return
    }
    this.loadMenu()
  },
  onPageScroll(e) {
    this.setData({ showFilterFab: e.scrollTop > 360 })
  },
  onSearch(e) {
    this.setData({ q: e.detail.value })
    clearTimeout(this.searchTimer)
    this.searchTimer = setTimeout(() => this.loadDishes(), 250)
  },
  setCategory(e) {
    this.setData({ category: e.currentTarget.dataset.value })
    this.loadDishes()
  },
  setCalories(e) {
    const item = e.currentTarget.dataset.item
    this.setData({ calorieLabel: item.label, calorieMin: item.min, calorieMax: item.max })
    this.loadDishes()
  },
  setSpicy(e) {
    const item = e.currentTarget.dataset.item
    this.setData({ spicyLabel: item.label, spicyLevel: item.value })
    this.loadDishes()
  },
  async loadMenu() {
    const [weather, recommendations] = await Promise.all([
      request('/weather'),
      request('/recommendations')
    ])
    this.setData({
      weather,
      recommendations: recommendations.map((item) => ({
        ...item,
        id: item.dish.id,
        reason_text: (item.reasons || []).slice(0, 2).join(' · ')
      })),
      weatherReason:
        recommendations[0] && recommendations[0].reasons && recommendations[0].reasons[0]
          ? recommendations[0].reasons[0]
          : '根据天气、季节、历史和口味偏好推荐'
    })
    return this.loadDishes()
  },
  async loadDishes() {
    const params = []
    if (this.data.q) params.push(`q=${encodeURIComponent(this.data.q)}`)
    if (this.data.category) params.push(`category=${encodeURIComponent(this.data.category)}`)
    if (this.data.calorieMin !== null) params.push(`calorie_min=${this.data.calorieMin}`)
    if (this.data.calorieMax !== null) params.push(`calorie_max=${this.data.calorieMax}`)
    if (this.data.spicyLevel !== null) params.push(`spicy_level=${this.data.spicyLevel}`)
    const dishes = await request(`/dishes?${params.join('&')}`)
    this.setData({ dishes })
  },
  openFilter() {
    this.setData({ filterOpen: true, customOpen: false })
  },
  closeFilter() {
    this.setData({ filterOpen: false })
  },
  openCustom() {
    this.setData({
      customOpen: true,
      filterOpen: false,
      customForm: { name: this.data.q || '', oil_level: '正常', salt_level: '正常', chili_level: '正常', note: '' }
    })
  },
  closeCustom() {
    this.setData({ customOpen: false })
  },
  shouldShowChili(dish) {
    const tags = [...(dish.flavor_tags || []), ...(dish.health_tags || [])]
    return dish.category !== '汤' && tags.indexOf('清淡') < 0
  },
  openOrder(e) {
    const dish = e.currentTarget.dataset.dish
    const showChili = this.shouldShowChili(dish)
    this.setData({
      selectedDish: dish,
      showChili,
      orderForm: { oil_level: '正常', salt_level: '正常', chili_level: showChili ? '正常' : '不辣', note: '' }
    })
  },
  closeOrder() {
    this.setData({ selectedDish: null })
  },
  setLevel(e) {
    const key = e.currentTarget.dataset.key
    this.setData({ [`orderForm.${key}`]: e.currentTarget.dataset.value })
  },
  setCustomLevel(e) {
    this.setData({ [`customForm.${e.currentTarget.dataset.key}`]: e.currentTarget.dataset.value })
  },
  onNote(e) {
    this.setData({ 'orderForm.note': e.detail.value })
  },
  onCustomField(e) {
    this.setData({ [`customForm.${e.currentTarget.dataset.key}`]: e.detail.value })
  },
  async submitOrder() {
    const orderForm = {
      ...this.data.orderForm,
      chili_level: this.data.showChili ? this.data.orderForm.chili_level : '不辣'
    }
    await request('/orders', {
      method: 'POST',
      data: {
        items: [{ dish_id: this.data.selectedDish.id, ...orderForm }]
      }
    })
    wx.showToast({ title: '已提交' })
    this.closeOrder()
  },
  async submitCustom() {
    const name = this.data.customForm.name.trim()
    if (!name) {
      wx.showToast({ title: '请输入菜名', icon: 'none' })
      return
    }
    await request('/orders', {
      method: 'POST',
      data: {
        items: [
          {
            custom_dish_name: name,
            oil_level: this.data.customForm.oil_level,
            salt_level: this.data.customForm.salt_level,
            chili_level: this.data.customForm.chili_level,
            note: this.data.customForm.note
          }
        ]
      }
    })
    wx.showToast({ title: '已提交' })
    this.closeCustom()
  }
})
