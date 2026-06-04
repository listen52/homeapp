const app = getApp()

function request(path, options = {}) {
  const token = wx.getStorageSync('token') || app.globalData.token
  return new Promise((resolve, reject) => {
    wx.request({
      url: `${app.globalData.apiBase}${path}`,
      method: options.method || 'GET',
      data: options.data || {},
      header: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data)
          return
        }
        const message = res.data && res.data.detail ? res.data.detail : '请求失败'
        wx.showToast({ title: String(message).slice(0, 12), icon: 'none' })
        reject(new Error(message))
      },
      fail(err) {
        wx.showToast({ title: '网络不可用', icon: 'none' })
        reject(err)
      }
    })
  })
}

module.exports = { request }
