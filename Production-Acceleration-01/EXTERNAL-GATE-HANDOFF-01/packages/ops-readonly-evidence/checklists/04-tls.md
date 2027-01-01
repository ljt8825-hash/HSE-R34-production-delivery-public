# 清单 d) TLS 证书链 / 有效期 / 主体 / 签发者 / 协议 / 服务端身份验证

- **关联阻断**：B-04；P1-4；TASK-E E-16
- **采集方式**：脚本章节 d；`openssl s_client` 只读握手，只取证书元数据；多域名逐个采集；域名清单经 `DOMAIN_LIST` 提供，脚本不硬编码。
- **禁止**：不读取/导出私钥；不修改证书；不探测未授权域名。

| 编号 | 采集项 | 只读命令/方法 | 输出文件 | 脱敏/备注 |
| --- | --- | --- | --- | --- |
| D-01 | 证书主体/签发者 | `openssl x509 -noout -subject -issuer` | `04-tls-<domain-placeholder>.txt` | 域名占位化 |
| D-02 | 有效期 | `openssl x509 -noout -dates` | 同上 | 核对未过期、剩余有效期与续期责任人 |
| D-03 | 序列号/指纹 | `openssl x509 -noout -serial -fingerprint -sha256` | 同上 | 指纹不属密钥，可记录 |
| D-04 | 协议/套件 | `openssl s_client -brief` | 同上 | 核对 TLS 协议版本与套件，不记录会话票据 |
| D-05 | 证书链完整度 | s_client 握手返回的链信息 | 同上 | 链不完整/自签名记入异常项 |

**复核要点**：

- 证书未过期、链完整、主体覆盖对外域名；续期责任与到期告警已在责任模板登记；
- 服务端身份验证策略：数据库/上游连接侧 TLS fail-closed 口径（require/verify-full/CA 校验）属代码策略，主机侧只核对配置未关闭校验；
- 无私钥内容、无私钥路径明文落入证据；
- 未提供授权域名时，本节记 `NOT_RUN`（`04-tls-not-run.txt`），状态保持 `NOT_CONFIRMED`。
