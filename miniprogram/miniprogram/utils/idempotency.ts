/**
 * T0 公共幂等键助手（T1～T5 禁止各自另造随机数重试规则）。
 *
 * 使用规则：
 * - 一个表单实例（页面路由 + 草稿 startedAt/业务标识 组成 formScope）在提交前调用 getFormIdempotencyKey(formScope)；
 * - 网络失败、超时、5xx、业务失败重试必须继续调用 getFormIdempotencyKey(formScope) 复用【同一个】键作为 clientRequestId；
 * - 仅在服务端明确返回 2xx 且业务成功（ok === true）后，表单清空/关闭时调用 clearFormIdempotencyKey(formScope)；
 * - 用户显式发起一份全新表单内容（非重试）时可用 rotateFormIdempotencyKey(formScope) 主动换键；
 * - 键按当前 sessionId 隔离存储于内存，退出/换账号后旧会话键不会被新会话误用。
 */
import { getSession } from './session'

const formKeyMap = new Map<string, string>()

export function createIdempotencyKey(): string {
  const raw = 'crid_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10)
  return raw.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48)
}

function scopedKey(formScope: string): string {
  const scope = String(formScope || '').trim()
  if (!scope) throw new Error('formScope 不能为空')
  const session = getSession()
  return (session && session.sessionId ? session.sessionId : 'anon') + '::' + scope
}

export function getFormIdempotencyKey(formScope: string): string {
  const key = scopedKey(formScope)
  const existing = formKeyMap.get(key)
  if (existing) return existing
  const created = createIdempotencyKey()
  formKeyMap.set(key, created)
  return created
}

export function rotateFormIdempotencyKey(formScope: string): string {
  const key = scopedKey(formScope)
  const next = createIdempotencyKey()
  formKeyMap.set(key, next)
  return next
}

export function clearFormIdempotencyKey(formScope: string): void {
  formKeyMap.delete(scopedKey(formScope))
}
