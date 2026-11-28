# 文字发送 operation 协议：独立 TLA+ 先行验证

本轮先完成独立协议检查，再据此实现文字任务；TLC 本身不运行 TypeScript，也不调用 Steam。现有 `spec/text-send/` 的历史候选模型和图片成功凭据模型不替代本协议。本协议解决 HTTP 502/丢回复后按原 operationId 查询可信原结果的问题；不能令没有明确 Ack 的未知结果自动变成成功。

运行：

```sh
cd /root/dev/steam/steam-chat
python3 spec/text-send-operations/check.py
# 定向复核不会覆盖完整 RESULTS.md：
python3 spec/text-send-operations/check.py --case fixed-low-version-recovery
```

默认 jar 是 `/root/.cache/tla-reviews/Voucher-20261028-final-v3/tla2tools.jar`，可用 `--jar` 或 `TLA2TOOLS_JAR` 指定。需要 Python 3.9+、Java；默认三个并行进程，每例一个 worker、seed=1、fp=0、512 MiB 堆、180 秒超时。每个 Java 进程有独立的 `-Djava.io.tmpdir`，标准模块解压和 TLC 状态目录不共享。输入快照、配置、完整 TLC 输出、退出码、状态数、命令和 SHA-256 留在本目录的 `evidence/`；临时文件与搜索状态完成后清理。`RESULTS.md` 记录完整运行。不会运行全仓测试。

## 协议决策

1. 客户端在请求前生成、保留随机 32 位小写十六进制 operationId（128 bit），POST `/api/text-send-operations` 携带 `id,msg,account`，peer 来自明确请求上下文。服务端计算 digest，绑定完整的 `(userId, sessionHash, account, peer, rawText, digest, previousID)`，不能仅比较 digest、规范化正文或历史内容。`sessionHash` 是原会话摘要，不能保存原 Cookie。重登不是原会话。
2. 校验格式、身份、账号和联系人授权后，SQLite 事务以 `synchronous=FULL` 提交只读 intent。**提交成功才开放 Steam 调用屏障**。事务失败、读取错误、损坏、提交结果不确定都 fail closed；已有 intent 的同 ID、同绑定 POST 只查询状态，不能重新入队。不同正文、peer、account、session、owner 或 previousID 一律冲突/拒绝。只读 intent 与可写 success/replacement 记录在逻辑上分离。
3. POST 不等待 Steam，仅返回 202 和查询 ID。`Post` 与 `Submit` 是独立动作，202 丢失发生在 accept 前或后都不改变发送决策。UI 丢响应只 GET 原 ID。POST 在模型中用 FULL 提交作原子线性化点；提交前崩溃等价于没有 intent，提交后崩溃即使还没 Submit 也恢复 unknown。
4. `Submit`、`SteamAccept`、`Ack`、`StageSuccess`、`FsyncSuccess` 分开。SteamAccept 是外部效果，甚至可在服务崩溃后发生；Ack 是服务拿到本次调用的明确 item。Ack 后内存立即 sent；将该 item 保存为 durable success 后可跨重启 GET sent。写 success 失败仍保留内存 sent，不开放发送重试。暂存未提交不算 durable。
5. 一次重启只恢复状态：有 intent+success 为 sent，有 intent 无 success 一律 unknown，无 intent 为 missing。intent 后/submit 前、accept 后/ack 前、ack 后/fsync 前、not_sent failed 后都遵守此规则。磁盘不恢复执行、不恢复 queued、不恢复可重试 failed。unknown 可以永久存在。
6. 同进程已明确 `not_sent` 才能 failed；当前失败版本上，用户携带 `expectedVersion` 的显式 retry 原位领取一次新 attempt。重复/过期版本 CAS 失败，unknown 不可 retry。模型最多一个 retry；第一次必须明确 rejected，所以合法两次调用最多接受一份。SDK 超时、502、归档/落盘错误不能当作 not_sent；生产需列出可信的错误分类。
7. 无 intent 表示从未跨过发送屏障，但 UI 仍不自动重放；允许用户显式操作。用户明确另发使用 newID，可链接 unknown parent。**新 child intent 与 parent.replacementID 从空到 newID 的 CAS 必须在同一 FULL 事务中提交**。同一 newID 重复请求返回已有状态；不同 newID 竞争只准一个 child。父状态和权限在事务内重查；同一服务的异步状态迁移也须与此事务/锁协调。不保证不同 newID 且没有共同 parent 的任意人工发送去重。
8. GET 只按原 ID 和原绑定查找，校验当前身份、会话、账号与联系人权限；读取错误是可重试读取错误，不能冒充 missing。异步读完需要重新确认当前授权。只有同 ID/同上下文的明确 sent(item) 可清除 UI；success 的本地较低 version 仍优先于旧 unknown，之后迟到的 unknown/missing/error 不可降级 sent。历史相同正文不构成确认。
9. 分段只在前段明确 sent 后继续。unknown 或上下文变化暂停；GET 恢复前段成功只清除该段，不后台发送后续段。用户在原上下文显式继续后，才允许尚未提交的下一段成为新操作。

## 模型与检查

| 文件 | 状态与验证范围 |
| --- | --- |
| `TextSendOperations.tla` | intent FULL 发送屏障、只读绑定、调用/接受/Ack、success 暂存及 FULL 提交、not_sent+expectedVersion retry、丢 202、一次崩溃/重启、读写错误、POST/GET 隔离、授权撤销 |
| `ReplacementCAS.tla` | unknown parent、newA/newB 两个竞争请求、并发预读、事务内 CAS+child 原子提交、重复点击、父状态变化与读取/写入故障 |
| `TextSendUI.tla` | 两段文本、同 ID/上下文 GET、较低版本恢复、成功终态、历史不可归因、无自动重发、顺序推进和恢复后显式继续 |

`fixed-fault-matrix` 穷尽一个 ID 的完整故障/权限/retry 交错。`fixed-two-operations-one-restart` 穷尽两个 ID 的正常提交、接受、Ack、落盘、查询及一次崩溃交错，不交叉展开两份完整故障矩阵。CAS 固定模型最多实际提交 parent+一个 child 两个 operation；两个候选 ID 是并发请求，失败者不生成 operation。删除 CAS 的变异允许第二个 child 出现，用三个 ID 的反例反证“两份新建”漏洞。UI 有两个段/operation，原发送各一次。主模型 `calls` 是服务端 SDK 调用次数，UI 模型 `calls` 是客户端 POST 次数。三个模型的组合关系是协议假设，尚不是自动证明的 refinement。

随机 ID、身份、正文和摘要用相等/不等代表抽象；第一条合法请求的绑定选为 `Binding(o)`，内容/上下文冲突请求随后针对已有 intent，而不是把任意新正文都视为非法。原始绑定与 success item 在磁盘状态中显式保存。`accepted/acked/rejected`、`disk.fsynced` 和 crash 快照是验证证据，服务器动作不能凭它们猜测恢复结果；恢复只读 intent/success。GET 是一次原子授权读取的抽象，异步实现必须通过读后重查权限来满足它。CAS 的 FULL 提交同样是原子持久事务假设，没有把真实 SQLite 驱动带入 TLC。

安全不依赖公平性。`RecoverySpec` 从本次明确 success 已可读、UI 仍 unknown、本地 version=9、响应 version=1 的状态开始，在原会话/上下文稳定、持续成功 GET 且公平 apply 时检查最终清除。不承诺永久磁盘错误、撤权、离线、无限崩溃时的活性。success fsync 到 GET 的可达性另由主模型 witness 检查；恢复后继续发送不属于活性目标。

`witness-*` 对目标可达状态设置反向不变量，必须得到指定 invariant violation 和至少两个轨迹状态。覆盖 intent 后但未调用即重启、无 Ack 的接受、Ack/fsync 窗口、暂存丢失、durable sent 恢复、写失败仍 sent、明确 retry、failed 重启为 unknown、读错、missing、Steam 调用前已返回 202、accept 前后丢回复、两个 CAS 预读/单胜出/同 ID 双击，以及分段正常推进和恢复暂停/显式继续，防止安全检查因为关键路径不可达而空过。Crash 清空 GET 快照，durable 恢复 witness 必须在重启后重新 GET；写失败 witness 必须实际读取 write=error 时的 sent。UI 区分普通 waiting 与需要暂停的 unknown，查询显式返回 unknown/missing/error 也会暂停，不能只有网络丢回复才暂停。

CAS 竞争 witness 要求两个请求都预读到空 replacementID，且 parent 仍 unknown、磁盘仍可读，失败者返回的必须是 CAS conflict；写失败、撤权或 parent 已成功不能冒充“CAS 保证只有一个胜出”的证据。

`legacy-*` 是旧协议的最小抽象：没有 durable operation intent/success，Ack 后丢内存查询不到原结果；丢结果后再次 POST 可被接受两次。专用 `LegacySpec` 不注入权限或存储错误；反例只依赖回复丢失和重启，要求第一份已被接受、回复丢失才 crash；重复反例还要求 crash 时只有一次调用，第二次调用确实在重启之后。它没有读取或运行当前 TypeScript，不能作为当前产品源码的反例或某次真实 502 根因判断。`mutation-*` 每例只解除命名的保护，必须打破对应不变量；包括未 FULL 就声明 durable、未 Ack/错 item 写 success、覆盖 intent、unknown retry 导致两次接受。数值版本变异必须打破唯一时序性质。编译失败/超时不是“杀死变异”。

## parent 落实时的具体边界

本目录验证后才进入产品实现。SQLite schema/事务与 per-ID 临界区、API、Steam 调用边界、前端原 ID 恢复和分段暂停，需要分别由源码审查、真实进程故障注入及 HTTP/浏览器定向测试核对。必须保留以下实现约束：

- SQLite intent 主键唯一，success 与 parent link 外键/唯一关系明确；初始化每个连接的 FULL、事务模式和 busy/error 处理。FULL 的保证依赖 SQLite journal/WAL、文件系统和实际持久挂载，不能只因为 `INSERT` Promise 完成就视为 durable。故障结果不明时查询原 ID，绝不放行发送。
- 同 ID POST、当前进程 retry、replacement 事务、Steam invocation、Ack 发布要有明确线性化顺序。调用一次指单次业务 SDK 调用；必须审计 SDK 内部是否会隐式重试。启动/GC/定时器不能恢复 intent 为工作队列。模型只覆盖 crash/restart，不授权 GC 后再次执行。
- 明确 Ack 的原始 item 与 operation/attempt 绑定，success 写入不可伪造、不可覆盖；不能以 archive、同正文或 SteamAccept ghost 状态构造 success。结果写失败应单独报告存储问题并保留当前 sent，不走 failed/retry。
- 需要在列表页/刷新前持久保存客户端 operationId 与上下文（不能只在 POST 回复里获得 ID），并明确原始 rawText/分段信息的生命周期。服务端 SQLite 是结果/intent 账本，不是恢复执行队列。
- 32hex 随机性、hash 碰撞、schema 校验、SQL 正确性、多进程锁、磁盘损坏、备份回滚、外部 SDK 的 not_sent 契约和现有其它路由不是有限模型所证明的内容。已有未使用此协议的文字请求没有可信原 ID 绑定，不能从历史补成 success。不得通过旧文字发送入口绕过屏障。
- intent/success/link 在模型中不删除；若有 TTL/清理或数据库丢失，相同 ID 的 at-most-once 保证必须缩小到保留期内。没有 intent 不是所有人工新 ID 都能去重的证据。人工新发可能与 parent 都成功，这是明确允许的用户行为。

## 实现映射

| 模型边界 | 实现 |
| --- | --- |
| intent FULL 屏障与唯一创建者 | `src/server/text-send-store.ts` 的同步登记事务；只有 `created` 返回值授予执行权 |
| 单一执行管理器 | SQLite exclusive WAL 连接在进程存活期间持有 OS 锁；第二连接返回错误，不做租约接管 |
| 当前进程手动 retry | `src/server/text-send-operations.ts` 先同步领取失败版本再调度；重复 POST、GET、GC 和重启不领取执行权 |
| 明确 Ack 与归档分离 | `chat-service.ts` 在验证 SDK 确认后，先交接成功，再等待名字与历史；后续错误不撤销成功 |
| HTTP 丢回复 | 任务创建返回 202；页面只查询原 ID。旧 `/message` 保留兼容，任务请求失败不回退旧接口 |
| 原上下文 UI 恢复 | `web/app.ts` 在 POST 前保存 ID 元数据，恢复只 GET；明确 sent 优先于旧版本，readonly unknown 撤销旧 retry |
| 分段暂停 | 活跃等待确认后才继续；网络错误或上下文代际变化结束等待，后台恢复只更新状态 |

早期 SDK 确认可以没有历史 eventId；归档返回明确 canonical event 后才补齐其完整身份和元数据。只对现有历史层认可的 Steam wrapper 表示做兼容，不能按普通同正文事件认领任务。原文保持独立不可变，重试不从显示文本反推。

账本默认位于 `DATA_DIR/text-send-operations.sqlite`（自定义素材目录时位于同级），可通过 `textSendStorePath` 指定。文件/WAL 权限私有，已有共享数据目录权限保持不变；SQLite 一致性备份需覆盖账本及未 checkpoint 的 WAL。没有 TTL 删除或任务接管；永久记录随提交数量增长。内存队列有界，仍运行的任务或成功落盘失败的证明不会被当作空闲槽丢弃。

`test/text-send-store.test.ts`、`test/text-send-operations.test.ts` 检查真实 SQLite 及调度边界；`test/text-send-operations-api.test.ts` 检查认证、HTTP、SDK 确认和进程崩溃；`test/web-text-send-operations.test.ts` 与 `test/browser/text-send-operations.cjs` 检查丢回包、刷新及长文暂停。旧文字、图片任务及图片恢复也需回归。实际验证命令与源码指纹另见 [IMPLEMENTATION.md](IMPLEMENTATION.md)。

RESULTS 通过仅表示此有限抽象的性质及变异灵敏度符合预期；实现测试也不声称跨 Steam 与 SQLite 的 exactly-once，不保证所有网关故障都消失。已有旧 `/message` 请求没有登记 ID，不能从历史补成该任务的成功证明。
