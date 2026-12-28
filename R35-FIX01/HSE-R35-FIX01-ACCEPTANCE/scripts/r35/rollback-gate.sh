#!/usr/bin/env bash
# R35 stop/rollback decision evaluator. Emits a policy decision ONLY; never executes rollback.
set -uo pipefail
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=./r35-common.sh
source "$SCRIPT_DIR/r35-common.sh"

COND="${1:-}"
case "$COND" in --condition=*) COND="${COND#--condition=}";; esac
[ -n "$COND" ] || COND="${R35_CONDITION:-}"
case "$COND" in
  backup_unverifiable|db_connectivity|migration_failed|consistency_failed|health_failed|api_failed|business_unavailable|monitoring_abnormal|credential_leak|version_mismatch) ;;
  *) echo "usage: $0 --condition=backup_unverifiable|db_connectivity|migration_failed|consistency_failed|health_failed|api_failed|business_unavailable|monitoring_abnormal|credential_leak|version_mismatch" >&2; exit "$R35_EXIT_USAGE" ;;
esac

# Fields: stop, autoRollback, manualConfirm, order, dataRecovery, postValidation, approver
case "$COND" in
  backup_unverifiable)
    cat <<'EOF'
{"condition":"backup_unverifiable","immediateStop":true,"autoRollback":false,"manualConfirmationRequired":true,"rollbackOrder":["停止后续阶段","保留现场与未验证备份","升级发布负责人及DBA","重新执行备份并完成隔离恢复验证"],"dataRecoveryRequired":false,"postRecoveryValidation":["备份SHA256/gzip/pg_restore校验","隔离恢复校验通过"],"approver":"Release Manager + DBA"}
EOF
    ;;
  db_connectivity)
    cat <<'EOF'
{"condition":"db_connectivity","immediateStop":true,"autoRollback":false,"manualConfirmationRequired":true,"rollbackOrder":["停止所有数据库/部署操作","排查网络/端口/角色权限/凭据有效性","未确认根因前不得重试迁移"],"dataRecoveryRequired":false,"postRecoveryValidation":["只读连通性恢复","current_database/current_user核对"],"approver":"DBA + Release Manager"}
EOF
    ;;
  migration_failed)
    cat <<'EOF'
{"condition":"migration_failed","immediateStop":true,"autoRollback":false,"manualConfirmationRequired":true,"rollbackOrder":["立即停止迁移与后续部署","冻结写入并保留数据库现场","DBA确认事务状态、部分提交及不可逆DDL","仅在验证备份与恢复方案获批后执行恢复/PITR"],"dataRecoveryRequired":true,"postRecoveryValidation":["schema_migrations与目标基线一致","数据一致性校验通过","应用健康与核心API验证通过"],"approver":"DBA + Release Manager + 业务Owner"}
EOF
    ;;
  consistency_failed)
    cat <<'EOF'
{"condition":"consistency_failed","immediateStop":true,"autoRollback":false,"manualConfirmationRequired":true,"rollbackOrder":["停止切流与写入","保留校验输出和数据库快照","区分应用缺陷与数据损坏","经DBA批准后按已验证备份/PITR恢复业务数据"],"dataRecoveryRequired":true,"postRecoveryValidation":["迁移后检查脚本通过","核心表行数/校验和与基线一致","业务抽检通过"],"approver":"DBA + 业务Owner + Release Manager"}
EOF
    ;;
  health_failed|api_failed|business_unavailable)
    cat <<EOF
{"condition":"$COND","immediateStop":true,"autoRollback":"conditional-app-only","manualConfirmationRequired":true,"rollbackOrder":["停止切流并保留日志","确认数据库是否已变更；未变更时方可回退应用到上一批准版本","数据库已变更时禁止自动回退应用，转DBA评估"],"dataRecoveryRequired":"仅当数据已被错误写入时为true","postRecoveryValidation":["健康检查200","核心API冒烟通过","核心业务页面可用","日志无新增致命错误"],"approver":"Release Manager + 值班负责人"}
EOF
    ;;
  monitoring_abnormal)
    cat <<'EOF'
{"condition":"monitoring_abnormal","immediateStop":false,"autoRollback":false,"manualConfirmationRequired":true,"rollbackOrder":["暂停继续放量","采集指标/日志/告警证据","确认是否影响核心SLO","达到停止阈值再进入回滚评审"],"dataRecoveryRequired":false,"postRecoveryValidation":["监控指标恢复基线","无持续告警"],"approver":"值班负责人 + Release Manager"}
EOF
    ;;
  credential_leak)
    cat <<'EOF'
{"condition":"credential_leak","immediateStop":true,"autoRollback":false,"manualConfirmationRequired":true,"rollbackOrder":["停止发布并隔离泄漏源","保留只读证据，禁止把密钥写入日志/工单","按安全事件流程由授权人轮换受影响凭据","评估未授权访问范围"],"dataRecoveryRequired":false,"postRecoveryValidation":["受影响凭据已轮换并验证失效","访问审计无异常","扫描器复扫0 findings"],"approver":"Security Owner + DBA + Release Manager"}
EOF
    ;;
  version_mismatch)
    cat <<'EOF'
{"condition":"version_mismatch","immediateStop":true,"autoRollback":false,"manualConfirmationRequired":true,"rollbackOrder":["禁止部署/切流","隔离未批准产物","核对批准的commit/tree/artifact SHA256","重新取得批准版本后从头执行预检"],"dataRecoveryRequired":false,"postRecoveryValidation":["部署版本=批准版本","SHA256与批准清单一致"],"approver":"Release Manager"}
EOF
    ;;
esac
exit "$R35_EXIT_OK"