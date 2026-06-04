const { request } = require('../../utils/api')

function splitTags(value) {
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

Page({
  data: {
    form: {
      name: '',
      category: '',
      description: '',
      calories_per_plate: '',
      spicy_level: 0,
      image_url: '/static/dishes/default.jpg',
      available: true
    },
    flavorText: '',
    healthText: '',
    ingredientText: ''
  },
  setField(e) {
    const key = e.currentTarget.dataset.key
    this.setData({ [`form.${key}`]: e.detail.value })
  },
  setTags(e) {
    this.setData({ [e.currentTarget.dataset.key]: e.detail.value })
  },
  async submit() {
    const payload = {
      ...this.data.form,
      calories_per_plate: Number(this.data.form.calories_per_plate),
      spicy_level: Number(this.data.form.spicy_level),
      flavor_tags: splitTags(this.data.flavorText),
      health_tags: splitTags(this.data.healthText),
      season_tags: ['四季'],
      weather_tags: [],
      ingredients: splitTags(this.data.ingredientText)
    }
    await request('/dishes', { method: 'POST', data: payload })
    wx.showToast({ title: '已保存' })
    setTimeout(() => wx.navigateBack(), 500)
  }
})
