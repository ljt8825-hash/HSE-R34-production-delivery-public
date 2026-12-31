# 本机 Docker 部署环境只读准备检查（HSE-LOCAL-TEST-ENVIRONMENT-03 / Task F）

- 检查时间：2026-12-31 07:41（CST，本机 Windows 11）
- 检查方式：仅只读命令与系统状态查询；**未安装 Docker Desktop、未启用 Windows 功能、未修改系统设置、未重启电脑**。
- 原始证据：`F:\hse-local-test\logs\r3-docker-readiness.txt`。

## 1. 只读检查结果

| 检查项 | 实测结果 | 判断 |
|---|---|---|
| 操作系统 | Microsoft Windows 11 专业版，Version 10.0.26300，64 位 | 满足 Docker Desktop Windows 基础要求（版本需 Docker 官方校验） |
| CPU | 12th Gen Intel(R) Core(TM) i5-12400，6 核 12 逻辑处理器 | 满足虚拟化计算能力要求 |
| CPU 虚拟化字段 | `Win32_Processor.VirtualizationFirmwareEnabled/SecondLevelAddressTranslationExtensions/VMMonitorModeExtensions` 均显示 False | 不能直接判定未开启：`systeminfo` 显示 `A hypervisor has been detected`，Virtualization-based security Status: Running；说明 Hyper-V/VBS 已接管虚拟化层，原始 CPU 标志被隐藏 |
| Hyper-V / 虚拟化平台 | `hns` Running Manual；`vmcompute` Running Manual；`systeminfo` 检测到 hypervisor | 虚拟化平台能力本机已存在，但未授权确认可选功能状态（查询需管理员） |
| WSL | `C:\WINDOWS\system32\wsl.exe` 存在；`vmcompute.exe` 存在；`wsl --status` 输出因本地代码页编码显示为乱码（含版本 2 信息片段），未能可靠解析发行版/默认版本 | WSL 命令存在，需管理员/正确编码进一步确认 WSL2 发行版与内核状态 |
| Docker / Docker Desktop | `Get-Command docker` 未找到；无 docker 服务；未发现 Docker Desktop 安装 | **尚未安装**，属于下一步授权事项 |
| 当前权限 | 当前 PowerShell 进程 `IsInRole(Administrator) = False` | 安装 Docker Desktop、启用 WSL/虚拟机平台功能、加入 docker-users 组需要管理员权限/用户确认 |
| 待重启 | `HKLM:\...\Component Based Servicing\RebootPending = False` | 当前未检测到组件安装待重启；安装功能后可能仍需重启 |
| 磁盘空间 | C: 可用约 **2.09 GB** / 总约 235 GB；F: 可用约 **19.03 GB**；D: 4.20 GB；E: 9.97 GB | **C 盘空间明显不足**（Docker Desktop 镜像/程序/WSL 虚拟磁盘默认占用 C 用户目录，通常至少需十余 GB）；建议将 Docker data-root/WSL 数据放在 F 盘并先释放 C 空间；测试数据库与 PG 数据均在 F 盘（F 驱动盘余量需持续监控） |

## 2. 可行性结论

- **本机具备安装 Docker Desktop 的 CPU/虚拟化基础**：Hypervisor 已检测到，`vmcompute`/`hns` 服务在运行；无需修改 BIOS 的信息不足（字段被 Hyper-V 隐藏，不能据此误判为虚拟化关闭）。
- **当前直接安装存在三项前置条件**：
  1. 需要管理员权限与用户明确授权（本轮禁止安装/改系统设置/重启）；
  2. C 盘仅剩约 2.09 GB，不足以安全容纳 Docker Desktop + WSL2 虚拟盘；需先清理/扩容，并在安装时把数据目录/WSL 发行版迁移到 F 盘；
  3. 需确认 WSL2 内核/发行版状态（当前 `wsl --status` 输出编码不可靠，需在有权限的终端重新只读确认）。
- 结论：**CONDITIONAL_READY（条件具备，未安装）**。本机可以走 Docker Desktop + WSL2 最小安装路径，但当前未执行任何安装，也不影响本机原生 PostgreSQL 测试结论。

## 3. 建议的最小安装方案（等待用户单独授权后执行）

1. 先释放 C 盘空间（仅清理可再生的缓存/旧日志，保留用户数据），目标 C 可用 ≥15–20 GB；确认 F 盘可用空间并预留 ≥40 GB。
2. 以管理员身份只读确认：`Get-WindowsOptionalFeature -Online -FeatureName Microsoft-Windows-Subsystem-Linux, VirtualMachinePlatform`；确认 WSL2 默认版本与内核；若功能已启用则无需重复启用。
3. 安装 Docker Desktop（官方安装包），勾选 WSL2 backend；安装时通过 `.wslconfig`/`data-root` 将镜像与数据目录指向 F 盘（例如 `F:\hse-local-test\docker`），避免占满 C 盘。
4. 将运行用户加入 `docker-users` 组；若安装程序要求，按提示重启电脑。
5. 安装完成后只读验证：`docker version`、`docker info`、`wsl -l -v`、`docker run --rm hello-world`；随后再执行 Compose 测试环境验收。
6. 本步骤全程不修改腾讯云正式库/正式服务器配置、不部署、不切流。
