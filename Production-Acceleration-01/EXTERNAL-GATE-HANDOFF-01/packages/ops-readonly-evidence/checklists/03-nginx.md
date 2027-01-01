# 清单 c) Nginx 脱敏配置 / 反代 / upstream / 转发头 / WebSocket

- **关联阻断**：B-04、B-10；P1-4；TASK-E E-14、E-15、E-17
- **采集方式**：脚本章节 c；`nginx -T` 输出经内置脱敏流落盘，执行人再人工复核 IP/域名占位化。
- **禁止**：不执行 `nginx -s reload`、不改配置文件、不改 upstream/listen/证书。

| 编号 | 采集项 | 只读命令/方法 | 输出文件 | 脱敏/备注 |
| --- | --- | --- | --- | --- |
| C-01 | Nginx 版本 | `nginx -v` | `03-nginx-version.txt` | 无敏感信息 |
| C-02 | 全量配置（脱敏） | `nginx -T` 经 `redact_stream` | `03-nginx-T-redacted.txt` | 私钥路径/密钥行/连接串替换为 `[REDACTED]`；IP/域名人工占位化 |
| C-03 | 监听与站点 | 抽取 `listen`、`server_name` | `03-nginx-relations.txt` | 域名占位化 |
| C-04 | 路由→上游关系 | 抽取 `location`、`proxy_pass`、`upstream` | `03-nginx-relations.txt` | 核对 `/api/mobile/v1/`、`/api/`、`/ws` 等转发是否符合候选架构 |
| C-05 | 转发头/超时/缓冲 | 抽取 `proxy_set_header`、`proxy_read_timeout`、`proxy_buffering`、`proxy_http_version` | `03-nginx-relations.txt` | Authorization 头不得记录值 |
| C-06 | WebSocket 配置 | 抽取 `Upgrade`、`Connection` 头与 `proxy_http_version 1.1` | `03-nginx-relations.txt` | 只读核对，不修改 |

**复核要点**：

- 各 `location` 与上游（新 Express / 旧入口）对应关系是否清晰，有无同一业务双上游；
- 上游地址（内网 IP/域名）归档前占位化；转发头未携带凭据明文；
- WebSocket 升级头配置与候选架构一致；超时/缓冲参数无明显缺失；
- include 文件结构在 `nginx -T` 文本中可追溯。
