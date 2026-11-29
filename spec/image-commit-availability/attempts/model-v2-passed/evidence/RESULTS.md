# TLC 实跑结果

全部严格核验通过。 预期 witness/变体反例退出码为 12，正向检查为 0。

| 检查 | 退出码（实际/预期） | 指定违反性质 | trace 状态 | distinct | 核验 |
|---|---|---|---:|---:|---|
| safety | 0/0 | 无 | 0 | 442 | PASS |
| liveness | 0/0 | 无 | 0 | 442 | PASS |
| witness-real-failure | 12/12 | NoRealFailure | 6 | 22 | PASS |
| witness-reload-recovery | 12/12 | NoReloadRecovery | 12 | 357 | PASS |
| witness-live-premise | 12/12 | NoLivePremise | 11 | 278 | PASS |
| witness-ack-then-404 | 12/12 | NoAck404 | 5 | 16 | PASS |
| bad-echo-sent | 12/12 | SentRequiresAck | 4 | 6 | PASS |
| bad-resource-sent | 12/12 | SentRequiresAck | 7 | 45 | PASS |
| bad-reload-resend | 12/12 | SingleSDKInvocation | 6 | 28 | PASS |
| bad-500-retry | 12/12 | NoAutomaticRetry | 5 | 13 | PASS |
| bad-404-revoke | 12/12 | AckIsDurable | 5 | 16 | PASS |

正向检查的完整性质见 configs 与 evidence/summary.json；每项保留完整 tlc.log 和 result.json。
加载活性只在稳定资源与待处理用户 reload 条件下成立；witness-live-premise 与
witness-reload-recovery 提供非空前提及完成路径。Ack 后404也有独立可达 witness。

独立抽象模型不读取 TS，不是实现一致性证明，也不声称修复 Steam 500。
