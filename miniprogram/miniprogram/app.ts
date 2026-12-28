// app.ts
import { getSession } from './utils/session'
import { fetchMe, applyMeToSession } from './api/mobileV1'

App<IAppOption>({
  globalData: {},
  onLaunch() {
    // 隐私授权：基础库 2.32.3+ 支持。用户同意后全局生效，
    // 拍照（chooseMedia）与定位（getLocation）不再被隐私拦截。
    // 低版本无此 API 时，微信会在首次调用隐私接口时自行弹窗。
    const requestPrivacy = (wx as any).requirePrivacyAuthorize
    if (typeof requestPrivacy === 'function') {
      requestPrivacy({ success: () => {}, fail: () => {} })
    }

    // 身份口径：不再使用 H5 匿名 token 自动信任 OpenID；微信身份必须经后端绑定换 HSE JWT。
    // 本地已有未过期会话时，后台静默拉取 /me 同步最新权限/菜单/员工快照。
    // 失败（含 401）由 request 层统一处理或静默忽略，不在 onLaunch 主动跳页以免死循环。
    const session = getSession()
    if (session) {
      const sessionIdAtStart = session.sessionId
      fetchMe()
        .then((me) => {
          applyMeToSession(me, sessionIdAtStart)
        })
        .catch(() => {
          // 离线或服务端暂不可用时保留本地会话快照
        })
    }
  },
})
