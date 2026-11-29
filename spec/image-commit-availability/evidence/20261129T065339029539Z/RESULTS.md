# TLC 实跑结果

全部严格核验通过。 预期 witness/变体反例退出码为 12，正向检查为 0。

| 检查 | 退出码（实际/预期） | 指定违反性质 | trace 状态 | distinct | 核验 |
|---|---|---|---:|---:|---|
| safety | 0/0 | 无 | 0 | 546 | PASS |
| liveness | 0/0 | 无 | 0 | 546 | PASS |
| witness-real-failure | 12/12 | NoRealFailure | 6 | 22 | PASS |
| witness-reload-recovery | 12/12 | NoReloadRecovery | 12 | 368 | PASS |
| witness-live-premise | 12/12 | NoLivePremise | 11 | 280 | PASS |
| witness-ack-then-404 | 12/12 | NoAck404 | 10 | 244 | PASS |
| bad-echo-sent | 12/12 | SentRequiresAck | 4 | 6 | PASS |
| bad-resource-sent | 12/12 | SentRequiresAck | 7 | 45 | PASS |
| bad-reload-resend | 12/12 | SingleSDKInvocation | 6 | 28 | PASS |
| bad-500-retry | 12/12 | NoAutomaticRetry | 5 | 13 | PASS |
| bad-404-revoke | 12/12 | AckIsDurable | 5 | 16 | PASS |

本次证据目录：`evidence/20261129T065339029539Z`。
正向检查的完整性质见 configs 与本次 summary.json；每项保留完整 tlc.log 和 result.json。
加载活性只在稳定资源与待处理用户 reload 条件下成立；witness-live-premise 与
witness-reload-recovery 提供非空前提及完成路径。Ack 后404也有独立可达 witness。

独立抽象模型不读取 TS，不是实现一致性证明，也不声称修复 Steam 500。

早期模型运行保留在 attempts/：首轮布尔赋值缺少括号被严格拒绝；随后修正通过。
最终轮进一步要求 Ack 后先 GET 200、再 GET 404 的 witness，并核验具体 trace 字段。
