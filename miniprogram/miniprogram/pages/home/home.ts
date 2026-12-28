import { apiGet } from '../../utils/api'
import { loadHomeSummaryLegacyShape } from '../../api/p04PageSwitch'
import { requireSession, getSession, Employee } from '../../utils/session'
import { fetchMe, applyMeToSession, mapMeToEmployee, hasAnyPerm, MeDto } from '../../api/mobileV1'

interface HomeTodo {
  text: string
  tab: string
  arrow: boolean
}

function roleLabelByCode(roleCode: string): string {
  const map: Record<string, string> = {
    system_admin: '系统管理员',
    admin: '管理员',
    hse_manager: '安环管理',
    township_manager: '乡镇负责人',
    grid_inspector: '网格巡查',
    manager: '管理人员',
    production: '生产执行',
    group_admin: '公司管理',
    viewer: '查看用户',
  }
  return map[roleCode] || roleCode || ''
}

function trainingTitleByPerm(perms: string[]): string {
  if (hasAnyPerm(perms, ['hse:mobile:activity:review'])) return '安全培训·审核管理'
  if (hasAnyPerm(perms, ['hse:mobile:activity:submit-monthly', 'hse:mobile:activity:submit-town'])) {
    return '安全培训·上报'
  }
  return '安全培训'
}

Page({
  data: {
    employee: null as Employee | null,
    roleText: '',
    avatarText: '',
    phoneText: '',
    gpsText: '正在定位…',
    gpsState: 'loading',
    lat: 0,
    lng: 0,
    stats: {
      month: 0,
      monthLabel: '本月上报',
      monthDrill: 'month_post',
      pending: 0,
      rectified: 0,
      closed: 0,
    },
    showRectified: false,
    todoCount: 0,
    todos: [] as HomeTodo[],
    canPatrol: true,
    isHazard: false,
    trainingEnabled: false,
    trainingTitle: '安全培训上报',
    isTest: false,
    loaded: false,
    error: '',
    menuCards: [] as Array<{ key: string, title: string, path: string }>,
  },

  onShow() {
    const session = requireSession()
    if (!session) return

    // 先按本地会话快照渲染（离线可用），再后台拉取 /me 刷新权限
    const emp = session.employee
    const cachedPerms = session.permissions
    if (Array.isArray(cachedPerms)) {
      this.setData(this.buildPermissionPatch(cachedPerms))
    }
    this.setData({
      employee: emp,
      roleText: (session.user && roleLabelByCode(session.user.role)) || roleLabelByCode(String(emp.role || '')) || String(emp.position || ''),
      avatarText: (emp.name || '?').slice(-2),
      phoneText: emp.phone || '',
      isTest: String(emp.env || '') === 'test',
    })

    this.loadHomeData()
  },

  /** 仅按后端下发的权限码计算入口显隐，绝不匹配中文角色/部门字符串。 */
  buildPermissionPatch(perms: string[]) {
    return {
      canPatrol: hasAnyPerm(perms, ['hse:mobile:patrol:view', 'hse:mobile:patrol:submit']),
      isHazard: hasAnyPerm(perms, ['hse:mobile:hazard:view', 'hse:mobile:hazard:report']),
      trainingEnabled: hasAnyPerm(perms, [
        'hse:mobile:activity:view',
        'hse:mobile:activity:submit-monthly',
        'hse:mobile:activity:submit-town',
        'hse:mobile:activity:review',
      ]),
      trainingTitle: trainingTitleByPerm(perms),
      showRectified: hasAnyPerm(perms, ['hse:mobile:patrol:review', 'hse:mobile:patrol:assign']),
    }
  },

  applyMe(me: MeDto) {
    const current = getSession()
    const employee = mapMeToEmployee(me, current ? current.employee : undefined)
    const perms = Array.isArray(me.permissions) ? me.permissions : []
    const roleLabel = roleLabelByCode(me.user.role)
    this.setData({
      ...this.buildPermissionPatch(perms),
      employee,
      roleText: roleLabel || me.user.realName || '',
      avatarText: (employee.name || '?').slice(-2),
      phoneText: employee.phone || '',
      isTest: String(employee.env || '') === 'test',
      menuCards: Array.isArray(me.menus) ? me.menus : [],
    })
  },

  async loadHomeData(): Promise<void> {
    try {
      const current = getSession()
      const sessionIdAtStart = current ? current.sessionId : undefined
      const me = await fetchMe()
      if (applyMeToSession(me, sessionIdAtStart)) {
        this.applyMe(me)
      }
    } catch (e) {
      // fetchMe 非 401 失败（如弱网）：沿用本地会话快照；401 已由 request 层处理
    }
    await this.refresh()
  },

  async refresh(): Promise<void> {
    try {
      // HSE-R04-P04 WP-C：summary 走 v1 只读路由（可受控回退旧通道）；inbox 保持旧通道（NO_CONTRACT）
      const [sumRes, inbox] = await Promise.all([
        loadHomeSummaryLegacyShape(),
        apiGet<any>('/api/mobile/inbox'),
      ])
      const sum = sumRes.res && sumRes.res.status === 200 ? { ok: true, data: sumRes.res.data, body: sumRes.res.data } : { ok: false }

      // 旧 H5 汇总接口可能不存在（404）或未迁移：静默容错，保留默认 0 统计，不展示错误 banner
      if (!sum.ok && !inbox.ok) {
        this.setData({ loaded: true, error: '' })
        return
      }

      const s = (sum.ok && ((sum.data && typeof sum.data === 'object' && sum.data) || sum.body)) || {}
      const ib = (inbox.ok && ((inbox.data && typeof inbox.data === 'object' && inbox.data) || inbox.body)) || {}
      const sess = getSession()
      const perms = (sess && sess.permissions) || []
      const isDispatchRole = hasAnyPerm(perms, ['hse:mobile:patrol:assign'])

      const todos: HomeTodo[] = []
      const rawTodos: any[] = Array.isArray(ib.todos) ? ib.todos : []
      rawTodos
        .filter((t) => String(t.todo_status || '') !== '已完成')
        .slice(0, 3)
        .forEach((t) => {
          const who = String(t.violation_people || '未指定')
          const what = String(t.violation_desc || t.description || '整改任务')
          todos.push({ text: who + ' ' + what + '，待整改', tab: 'rectify', arrow: true })
        })
      if (!todos.length) todos.push({ text: '暂无待办，一切正常', tab: '', arrow: false })

      this.setData({
        loaded: true,
        error: '',
        stats: {
          month: Number(isDispatchRole ? s.month_dispatch : s.month_post) || 0,
          monthLabel: isDispatchRole ? '本月派发' : '本月上报',
          monthDrill: isDispatchRole ? 'month_dispatch' : 'month_post',
          pending: Number(s.pending) || Number(ib.pending_count) || 0,
          rectified: Number(s.rectified) || 0,
          closed: Number(isDispatchRole ? s.dispatch_done : ib.done_count) || 0,
        },
        todoCount: Number(s.pending) || Number(ib.pending_count) || 0,
        todos,
      })
    } catch (e) {
      this.setData({ loaded: true, error: '' })
    }
  },

  onPullDownRefresh() {
    this.loadHomeData().then(() => {
      wx.stopPullDownRefresh()
    })
  },

  onDrill(e: any) {
    const drill = String(e.currentTarget.dataset.drill || 'month_post')
    wx.navigateTo({ url: '/pages/stat/stat?drill=' + drill })
  },

  goCheck() {
    if (!this.data.canPatrol) {
      wx.showToast({ title: '当前账号无网格巡查权限', icon: 'none' })
      return
    }
    wx.switchTab({ url: '/pages/check/check' })
  },

  goHazard() {
    if (!this.data.isHazard) {
      wx.showToast({ title: '当前账号无隐患排查权限', icon: 'none' })
      return
    }
    wx.navigateTo({ url: '/pages/hazard/list/list' })
  },

  goTraining() {
    if (!this.data.trainingEnabled) {
      wx.showToast({ title: '当前账号无安全培训权限', icon: 'none' })
      return
    }
    wx.navigateTo({ url: '/pages/training/home/home' })
  },

  onTodoTap(e: any) {
    const tab = String(e.currentTarget.dataset.tab || '')
    if (!tab) return
    wx.setStorageSync('hse_mp_records_tab', tab)
    wx.switchTab({ url: '/pages/records/records' })
  },
})
