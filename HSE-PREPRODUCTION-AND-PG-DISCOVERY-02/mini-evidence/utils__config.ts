/**
 * 小程序运行配置。
 * API_BASE 必须与小程序后台「开发管理 → 服务器域名」中配置的
 * request / uploadFile / downloadFile 合法域名完全一致（https，不能带路径）。
 */
export const API_BASE = 'https://njbkxxhpt.cn'

export const APP_VERSION = '1.0.0'

/**
 * 本地/测试构建可临时填入 `mock:<openid>` 以配合服务端
 * WECHAT_MOCK_LOGIN_ENABLED=true 做登录与绑定联调；正式发布必须保持空字符串。
 * 真实微信 AppID/Secret 联调仍由服务端配置，前端不保存 Secret。
 */
export const WECHAT_MOCK_LOGIN_CODE = ''

/** 巡查照片最多上传张数（与后端校验一致） */
export const MAX_PHOTOS = 3
