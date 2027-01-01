# P1 目录 fsync 能力报告（Windows / Linux）

## 实现与上报

`writeManifestAtomic` 仍执行：写唯一临时文件 → `fs.fsyncSync(tempFd)` → `close` → `renameSync(tmp, file)` → 对父目录 `fsyncDirectory(dir)`。返回值由旧版路径字符串改为对象：

```
{ file, directoryFsyncSupported, directoryFsyncSynced, directoryFsyncReason, directoryFsyncErrorCode, platform }
```

- 文件写入/文件 fsync/rename 失败：fail-closed，保留原 manifest，清理临时文件（单测已覆盖）。
- 目录 fsync：
  - 仅 Windows `EPERM`（平台本身不支持目录 fsync）映射为能力 `directoryFsyncSupported=false, directoryFsyncSynced=false, directoryFsyncReason='windows_directory_fsync_unsupported'`，**不宣称目录项持久性已验证**；
  - Linux 支持时真实执行 `open(dir,'r') → fsync → close`，返回 `directoryFsyncSupported=true, directoryFsyncSynced=true`；
  - 其他真实错误（如 EIO）继续 fail-closed，不会被降级为 unsupported。
- `recoverManifestFile` 返回 `manifestDurability`（来自本次写清单的 write report）；E2E 清理结果、安全清理子进程 signal 结果同样暴露该对象。

## Windows 实测

证据：`evidence/fix04-windows-fsync-capability.json`（真实文件系统 `writeManifestAtomic`，临时目录，非 mock）。

- platform：`win32`，Node `v22.23.2`
- 返回：`directoryFsyncSupported=false, directoryFsyncSynced=false, directoryFsyncReason='windows_directory_fsync_unsupported', directoryFsyncErrorCode='EPERM', platform='win32'`
- `directoryEntryDurabilityVerified=false`
- E2E 实际清理报告 `manifestDurability` 同为 Windows unsupported（见 `evidence/fix04-miniprogram-e2e.json` observations.cleanup.manifestDurability）。
- 结论：**Windows 目录项断电持久性 NOT VERIFIED，不报告为通过。**

单测 `injected real non-platform fsync error is fail-closed and never downgraded to unsupported`：注入非平台性 EIO 后 `writeManifestAtomic` 抛出错误，验证不会以 `unsupported` 吞掉真实错误。

## Linux 实测

证据：`evidence/fix04-linux-fsync-capability.json`（在隔离 Linux VM `/tmp/fix04-fsync` 对真实文件系统运行探针，使用与最终代码相同 SHA256 的 manifest 模块）。

- 模块 SHA256：`95f84cc6b0ae6483de3aee34b38ee292a285a02b83ab8dd484475689001a4374`（与 `worktrees/code-fix04/server/scripts/lib/fix03-run-manifest.cjs` 实测一致）
- platform：`linux`，Node `v22.24.0`
- schemaVersion：`HSE-FIX03-ACCEPTANCE-FIX04-RUN-MANIFEST-1.2.0`
- 返回：`directoryFsyncSupported=true, directoryFsyncSynced=true, directoryFsyncReason=null, directoryFsyncErrorCode=null, platform='linux'`
- 实际操作序列：`open(tmp), write, fsync, close, rename, open(dir), fsync, close`
- 目录 fsync 实际 open 且成功：`dirFsyncOpenAndSucceeded=true`
- 写后回读 runTag：`FIX04-DUR-LINUX-1`；残留 `.tmp` 文件：`[]`
- 结论：**Linux 上目录 fsync 真实成功，有调用序列与回读证据。**

## 仍未验证的边界

- 真实断电、机器掉电、内核崩溃、真实系统重启后的目录项持久性：**NOT_RUN / 未验证**（本轮无物理断电/重启演练环境）。
- 断电测试工具仅能证明本机 fsync 调用顺序与系统调用成功，不等同于真实掉电后数据一定存在。
- Windows 目录项持久性不支持，不能宣称已验证；如生产部署在 Windows，需要运维层方案或改在 Linux 部署并另行验证。
