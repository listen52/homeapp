const { request } = require('../../utils/api')
const app = getApp()

Page({
  data: {
    nickname: '',
    inviteCode: '回家吃饭',
    chefPin: '',
    loading: false,
    user: null
  },
  onLoad() {
    const user = wx.getStorageSync('user')
    if (user) this.setData({ user })
  },
  onNickname(e) {
    this.setData({ nickname: e.detail.value })
  },
  onInviteCode(e) {
    this.setData({ inviteCode: e.detail.value })
  },
  onChefPin(e) {
    this.setData({ chefPin: e.detail.value })
  },
  login() {
    if (!this.data.nickname.trim()) {
      wx.showToast({ title: '请输入昵称', icon: 'none' })
      return
    }
    this.setData({ loading: true })
    wx.login({
      success: async (res) => {
        try {
          const data = await request('/auth/login', {
            method: 'POST',
            data: {
              nickname: this.data.nickname,
              invite_code: this.data.inviteCode,
              code: res.code,
              dev_openid: this.data.nickname
            }
          })
          wx.setStorageSync('token', data.token)
          wx.setStorageSync('user', data.user)
          app.globalData.token = data.token
          app.globalData.user = data.user
          this.setData({ user: data.user })
          wx.switchTab({ url: '/pages/menu/menu' })
        } finally {
          this.setData({ loading: false })
        }
      }
    })
  },
  async bindChef() {
    if (!this.data.chefPin) {
      wx.showToast({ title: '请输入 PIN', icon: 'none' })
      return
    }
    const user = await request('/auth/bind-chef', {
      method: 'POST',
      data: { pin: this.data.chefPin }
    })
    wx.setStorageSync('user', user)
    app.globalData.user = user
    this.setData({ user })
    wx.switchTab({ url: '/pages/chef/chef' })
  }
})
