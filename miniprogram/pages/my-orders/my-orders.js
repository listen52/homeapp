const { request } = require('../../utils/api')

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
    orders: [],
    selectedDish: null,
    editingItem: null,
    showChili: true,
    orderForm: { oil_level: '正常', salt_level: '正常', chili_level: '正常', note: '' },
    levels: {
      oil: ['少', '正常', '多'],
      salt: ['少', '正常', '多'],
      chili: ['不辣', '微辣', '正常', '多辣']
    }
  },
  onShow() {
    if (!wx.getStorageSync('token')) {
      wx.redirectTo({ url: '/pages/login/login' })
      return
    }
    this.load()
    this.startPolling()
  },
  onHide() {
    this.stopPolling()
  },
  onUnload() {
    this.stopPolling()
  },
  async load() {
    const rawOrders = await request('/orders/my')
    const orders = rawOrders.map((order) => ({
      ...order,
      display_title: `点餐 ${this.formatTime(order.created_at)}`,
      status_text: statusLabels[order.status] || order.status,
      items: order.items.map((item) => ({
        ...item,
        status_text: statusLabels[item.status] || item.status,
        can_edit: item.status === 'submitted'
      }))
    }))
    this.setData({ orders })
  },
  startPolling() {
    this.stopPolling()
    this.pollTimer = setInterval(() => this.load().catch(() => {}), 10000)
  },
  stopPolling() {
    if (!this.pollTimer) return
    clearInterval(this.pollTimer)
    this.pollTimer = null
  },
  formatTime(value) {
    const date = new Date(value)
    const month = date.getMonth() + 1
    const day = date.getDate()
    const hour = String(date.getHours()).padStart(2, '0')
    const minute = String(date.getMinutes()).padStart(2, '0')
    return `${month}/${day} ${hour}:${minute}`
  },
  shouldShowChili(dish) {
    const tags = [...(dish.flavor_tags || []), ...(dish.health_tags || [])]
    return dish.category !== '汤' && tags.indexOf('清淡') < 0
  },
  openEdit(e) {
    const item = this.data.orders.flatMap((order) => order.items).find((entry) => String(entry.id) === String(e.currentTarget.dataset.id))
    if (!item) return
    const showChili = this.shouldShowChili(item.dish)
    this.setData({
      selectedDish: item.dish,
      editingItem: item,
      showChili,
      orderForm: {
        oil_level: item.oil_level,
        salt_level: item.salt_level,
        chili_level: showChili ? item.chili_level : '不辣',
        note: item.note || ''
      }
    })
  },
  closeEdit() {
    this.setData({ selectedDish: null, editingItem: null })
  },
  setLevel(e) {
    this.setData({ [`orderForm.${e.currentTarget.dataset.key}`]: e.currentTarget.dataset.value })
  },
  onNote(e) {
    this.setData({ 'orderForm.note': e.detail.value })
  },
  async saveEdit() {
    const payload = {
      ...this.data.orderForm,
      chili_level: this.data.showChili ? this.data.orderForm.chili_level : '不辣'
    }
    await request(`/orders/my/items/${this.data.editingItem.id}`, { method: 'PATCH', data: payload })
    wx.showToast({ title: '已保存' })
    this.closeEdit()
    this.load()
  },
  deleteItem(e) {
    const id = e.currentTarget.dataset.id
    wx.showModal({
      title: '删除这道菜',
      content: '厨师未处理前可以删除，确定删除吗？',
      success: async (res) => {
        if (!res.confirm) return
        await request(`/orders/my/items/${id}`, { method: 'DELETE' })
        wx.showToast({ title: '已删除' })
        this.load()
      }
    })
  }
})
