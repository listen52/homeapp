const { request } = require('../../utils/api')
const app = getApp()

const statusLabels = {
  submitted: '待处理',
  accepted: '厨师已接单',
  rejected: '已驳回',
  replaced: '已换菜',
  done: '已完成',
  empty: '已取消'
}

Page({
  data: {
    isChef: false,
    chefPin: '',
    tab: 'user',
    summary: { by_user: [], by_dish: [] },
    pendingDishes: []
  },
  onShow() {
    const user = wx.getStorageSync('user')
    this.setData({ isChef: Boolean(user && user.is_chef) })
    if (!wx.getStorageSync('token')) {
      wx.redirectTo({ url: '/pages/login/login' })
      return
    }
    if (this.data.isChef) this.load()
  },
  onChefPin(e) {
    this.setData({ chefPin: e.detail.value })
  },
  async bindChef() {
    const user = await request('/auth/bind-chef', { method: 'POST', data: { pin: this.data.chefPin } })
    wx.setStorageSync('user', user)
    app.globalData.user = user
    this.setData({ isChef: true })
    this.load()
  },
  async load() {
    const [summary, pendingDishes] = await Promise.all([
      request('/chef/summary'),
      request('/chef/pending-dishes')
    ])
    summary.by_user = summary.by_user.map((person) => ({
      ...person,
      items: person.items.map((item) => ({
        ...item,
        status_text: statusLabels[item.status] || item.status,
        pending_text: item.dish_review_status === 'pending' ? '待录入菜' : ''
      }))
    }))
    summary.by_dish = summary.by_dish.map((item) => ({
      ...item,
      people_text: item.people.join('、')
    }))
    this.setData({ summary, pendingDishes })
  },
  setTab(e) {
    this.setData({ tab: e.currentTarget.dataset.tab })
  },
  async importDefaults() {
    const result = await request('/dishes/import-defaults', { method: 'POST' })
    wx.showToast({ title: `导入${result.imported}道`, icon: 'none' })
    this.load()
  },
  goDishForm() {
    wx.navigateTo({ url: '/pages/dish-form/dish-form' })
  },
  async setItemStatus(e) {
    await request(`/chef/order-items/${e.currentTarget.dataset.id}`, {
      method: 'PATCH',
      data: {
        status: e.currentTarget.dataset.status,
        rejection_reason: e.currentTarget.dataset.status === 'rejected' ? '今天不做这道' : ''
      }
    })
    this.load()
  },
  approvePending(e) {
    const id = e.currentTarget.dataset.id
    wx.showModal({
      title: '加入正式菜单',
      content: '将按荤菜、500 kcal、家常标签快速录入，后续可在菜品管理里再细化。',
      success: async (res) => {
        if (!res.confirm) return
        const dish = this.data.pendingDishes.find((item) => String(item.id) === String(id))
        await request(`/chef/pending-dishes/${id}`, {
          method: 'PATCH',
          data: {
            category: '荤菜',
            description: `${dish ? dish.name : '临时菜'}，由家人临时点菜后录入。`,
            calories_per_plate: 500,
            spicy_level: 1,
            flavor_tags: ['家常'],
            health_tags: [],
            season_tags: ['四季'],
            weather_tags: [],
            ingredients: [],
            image_url: '/static/dishes/default.jpg'
          }
        })
        wx.showToast({ title: '已录入' })
        this.load()
      }
    })
  }
})
