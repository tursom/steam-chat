# TLC 实跑结果

存在核验失败，查看日志。 预期 witness/变体反例退出码为 12，正向检查为 0。

| 检查 | 退出码（实际/预期） | 指定违反性质 | trace 状态 | distinct | 核验 |
|---|---|---|---:|---:|---|
| safety | 75/0 | 无 | 5 | 12 | FAIL |
| liveness | 75/0 | 无 | 5 | 12 | FAIL |
| witness-real-failure | 75/12 | NoRealFailure | 5 | 12 | FAIL |
| witness-reload-recovery | 75/12 | NoReloadRecovery | 5 | 12 | FAIL |
| witness-live-premise | 75/12 | NoLivePremise | 5 | 12 | FAIL |
| witness-ack-then-404 | 75/12 | NoAck404 | 5 | 12 | FAIL |
| bad-echo-sent | 12/12 | SentRequiresAck | 4 | 6 | PASS |
| bad-resource-sent | 75/12 | SentRequiresAck | 5 | 12 | FAIL |
| bad-reload-resend | 75/12 | SingleSDKInvocation | 5 | 12 | FAIL |
| bad-500-retry | 75/12 | NoAutomaticRetry | 5 | 12 | FAIL |
| bad-404-revoke | 75/12 | AckIsDurable | 5 | 12 | FAIL |

正向检查的完整性质见 configs 与 evidence/summary.json；每项保留完整 tlc.log 和 result.json。
加载活性只在稳定资源与待处理用户 reload 条件下成立；witness-live-premise 与
witness-reload-recovery 提供非空前提及完成路径。Ack 后404也有独立可达 witness。

独立抽象模型不读取 TS，不是实现一致性证明，也不声称修复 Steam 500。
