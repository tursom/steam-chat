# 图片上传同 ID 自动恢复：TLA+ 协议检查

本轮先完成协议建模，再落实产品并做定向验证。本目录的 TLC 只运行协议模型，不直接运行产品；目标是刚发送图片出现 HTTP 502、POST 回复丢失或 GET 410 后，浏览器在原上下文中自动找回结果，或有界重传**同 ID、同一份原始 payload**，使未收到的上传最终实际进入 SDK 并得到 sent，而非只换一条错误提示。

首个小型完整 TLC 检查先行完成：159 个不同状态，退出码 0；其原始输入、配置与日志保留在 `evidence/20261130T070940057974Z/`。最终模型随后增加故障、410 分流和反例检查，输入指纹不同。当前完整结果以 [RESULTS.md](RESULTS.md) 指向的 manifest 为准，不能用早期小检查代替最终检查。

## 运行和证据

在仓库根目录执行：

```sh
python3 spec/image-upload-recovery/check.py
python3 spec/image-upload-recovery/check.py --case healthy-recovery
```

默认 jar：`/root/.cache/tla-reviews/Voucher-20261028-final-v3/tla2tools.jar`；支持 `--jar`、`TLA2TOOLS_JAR`。Python 3.9+、Java；TLC 2.19，BFS，单 worker/例，seed=1，fp=0，512 MiB 堆，默认两例并行、每例 120 秒。没有状态裁剪约束，没有仿真采样，没有依赖公平性的安全检查。有限终态、unknown 和取消会停住，因此关闭死锁检查；活性另用明确的弱公平规范检查。

**每一个 Java 进程有独立 `-Djava.io.tmpdir`，其 TLC metadir 也放在该临时目录内**，完成后清理；不共享标准模块解压目录。证据保存模型/README/check.py/cases.json 输入快照、每例模型和 cfg、完整 stdout/stderr、命令、耗时、退出码、状态数、trace 动作序列、各文件 SHA-256、jar SHA-256、Java 版本及 Git 基线。`SHA256SUMS` 覆盖该轮所有证据文件（不自包含）；manifest 的 `inputsUnchanged` 防止运行中修改输入。

预期安全反例必须同时满足退出码 **12**、日志中的**准确不变量名**、至少两个 trace 状态及配置指定的 trace 字段；关键竞争/重启还核对动作先后顺序。预期活性反例必须退出 **13**，有完整 lasso/stuttering trace，并核对关键字段；每例 cfg **只配置唯一的命名 PROPERTY `EventuallySent`**，避免 TLC 通用的“Temporal properties were violated”错误被误认成别的性质。解析失败、未赋值、超时、错误性质、错误场景都不能算成功。witness 是目标状态的反向不变量，预期退出 12 表示确实可达，不是修复协议违反安全性。定向运行只写 `PARTIAL.md`，不覆盖完整 `RESULTS.md`。

## 两个模型及组合关系

| 模型 | 展开的状态与动作 | 检查重点 |
| --- | --- | --- |
| [ImageIntent.tla](ImageIntent.tla) | 同一 operationID 的两个独立 HTTP 请求，wire → loading → ready；FULL 登记与同步 start；当前 prepared；SDK 调用/Ack/unknown；success receipt 成功/失败；一次 crash/restart、一次 GC；GET 和读取错误 | intent 必须先于排队与 SDK；同 ID 最多一次 SDK；所有绑定字段不可换；unknown 不恢复执行；GC 不重开；receipt 失败不降级当前 sent |
| [ImageRecovery.tla](ImageRecovery.tla) | 浏览器恢复决策、原始 payload 仍在读取/HTTP 延迟、原 POST 从未到达、实际 LoseReply、GET 快照与 apply 分离、同 payload 自动重放、prepared、自动 POST 预算、读取错误预算、上下文/account/cancel、crash/GC/unknown | 自动完成与只查询的分界；GET 410 早于原 POST 登记并出现两个 ready payload；发 POST 当下重查上下文；预算；稳定健康后缀上的最终 sent |

两个模型之间是**人工审查的接口组合**，没有机械 refinement 证明。`ImageRecovery.Handle` 假定原 ID/payload 的加载完成后，调用 `ImageIntent.Post` 所刻画的原子 admission/start 协议；恢复模型固定一份不可变 payload，内容冲突由账本模型展开。两个模型的安全结论不能替代 SQLite、TypeScript 或 SDK 的实现验证。

`ImageIntent` 的 binding 是 7 元组：`<<owner, sessionHash, account, peer, name, previousID, digest>>`。operationID 固定为一个浏览器随机预先生成的 ID；模型不检验随机性、ID 格式或概率碰撞。第一份请求取 canonical，第二份可相同或恰有一个字段不同，覆盖每个字段的等/不等代表；没有枚举任意多字段同时不同的组合。任何一份都可能先完成加载、成为首个合法登记者。digest 表示**服务端对实际完成加载的字节计算的摘要**，不是信任请求声明的 digest；假定摘要无碰撞。URL/emote 若重取导致字节变化，必须冲突，不能因 URL/名称相同而承认同一 payload。

## 协议的具体线性化点

1. 浏览器在任何请求之前保存随机 operationID，以及原 account/peer/name/previousID 和原始 payload/digest；自动恢复始终复用这些值。不能在重试时生成新 ID、重新读取当前输入区，或从当前 active account 拼请求。显式“new copy”使用新 ID，不属于本模型的同 ID 保证。
2. body 读取、图片解码/下载、字节校验允许并发，且 GET 可以先读到缺失。完成读取之后，服务端重新检查身份和完整绑定，在**唯一进程、独占 DB 连接**下进入同步关键段；不得让 await 留在“已确认不存在”与“FULL 登记并 manager.start”之间。首次登记成功是唯一创建执行资格的来源。
3. 新 ID：FULL 提交不可变 intent，随后才允许 `manager.start` 排队。排队和 SDK 实际调用是分开的动作。已有 intent + live queued/sending/sent 保持同一任务；已有 intent + 当前 live prepared 可在匹配原 payload 后领取一次 start；已有 intent 但 live 缺失只返回 recovered unknown，不能重建 prepared 或 queued。GET 永远不领取执行资格。
4. `Prepare` 表示经字节绑定后、仍在当前进程持有的 prepared 能力。恢复模型还展开已有 batch/prepare 的 **live prepared、尚无 intent** 情形：首次 `/start` 仍须完成字节绑定、FULL 登记后才排队。普通 `/upload` 的首次登记/start 是同步一步，不凭空暴露可从磁盘恢复的 prepared。批次成员身份、前序门槛和顺序沿用现有 `spec/image-batch-order/`；这里不重复证明批次排序，也不允许借同 ID 上传绕过前序门槛。
5. 登记明确失败：该请求不排队、不调用。`UncertainRegistration` 展开“intent 已落盘，但调用方未确认登记/未发布 live”的保守分支：所有后续 GET/POST 都只读 unknown，SDK 调用数保持 0。崩溃前没有任何持久登记的分支等价于未收到/登记失败；它没有产生 SDK 副作用，新请求仍必须重新通过 FULL 屏障。
6. SDK 的 `Invoke` 一次，随后明确 Ack 可 sent，也可能 unknown。模型把旧 manager 的**明确提交前安全重试**折叠在一次 SDK 业务调用内，不改变其 not_sent/retry 契约；不建模 SDK 的内部网络重试，更不授权 commit 结果未知后的自动执行。Ack 是明确成功凭据；超时、502、历史中相似图片和“请求已结束”都不构成 Ack。
7. Ack 立即将当前 live 置 sent。success receipt 成功落盘后才可在重启后恢复 sent；写失败仍保持当前 sent，且**未持久化的 sent 必须阻止普通 GC 回收**。crash 可以丢掉它并恢复 unknown。GC 与重启均保留 intent，不存在 ID TTL 后重新开放；延迟请求不得取得一个替换任务的身份。
8. SQLite FULL、事务原子性、磁盘/文件系统持久性、独占连接与单进程运行是模型假设。第二进程、备份回滚、账本丢失、手动删除 intent、磁盘损坏不在保证内；若这些能让 intent 消失，at-most-once 保证随之消失。

## GET 与前端决策

| 原 ID 查询结果 | 自动行为 | 必须满足的条件 |
| --- | --- | --- |
| authoritative missing 404，或同样确认账本缺失的 410 | budget 内重传同 ID 原 payload | 原上下文/account/cancel 未失效；payload 仍可用；字节与元数据不变 |
| 200 当前 live prepared | budget 内重传同 ID payload 来 start | 当前进程仍持有 prepared；完整绑定和 batch 前序门槛仍满足 |
| 200 live queued/sending/sent | 只查询/采纳 sent | 不自动 POST；成功不可被迟到 unknown/error 降级 |
| 200 live unknown / recovered unknown | 停止自动执行 | 不把 unknown 当 failed、missing 或 prepared |
| 存储读取失败 503 | 有界重试 GET，耗尽停止 | 绝不能改成 missing；不能因此 POST |
| context/account/cancel 变化 | 停止后续自动 POST | GET 返回之后、实际发 POST 之前再检查；已发出的请求不等于被撤回 |

**410 是本轮最关键的接口漏洞候选。** 现有 live manager 的 410 只说明内存查不到；单凭它不能区分从未到达、GC、重启或 commit unknown。只有成功读取 intent 账本且确认不存在时，才能把 404/410 交给 missing 分支。若 410 来自旧路由，只能先做账本权威查询；有 intent 必须变为 unknown/sent，读错必须是 503。模型中的 `missing410` 特指已满足这条条件的响应。早于延迟 POST 的 410 witness 同时要求后续两份 payload 都 ready、最终一次 SDK + sent，不能用一个与竞争无关的 410 冒充覆盖。

前端 `posts` 只统计**原始 POST 之外的自动重放**，配置上限 1。读取错误最多消耗 2 次重试额度；第三次错误停止。queued/sending/sent 分支不消耗自动 POST 预算；预算耗尽后不能再写，但可以只读观察已在途请求的完成。若产品还要求整个恢复过程有墙钟 deadline/总 GET 次数上限，必须采用下述更弱的活性承诺。

## 安全与正向恢复活性，以及发现的边界

安全检查无需公平性，故障矩阵允许任意交错。主要性质是 `AtMostOnce`、`IntentBeforeStart`、`ContentBound`、`UncertainNeverExecutes`、`NoGCRestart`、`SentSurvivesReceiptError`、`SafeAutoPost`、`BudgetBound` 与 `ConfirmedSent`。有的性质部分由动作构造成立；对应坏变体用于确认关键保护被去掉后，独立的 SDK 次数/违规 admission/前端策略观察能抓住问题，不能把性质数量当成独立证明强度。

正向 `HealthySpec` **从完整的恢复入口**开始，所有五种 origin 都检查 `<> (phase = "sent")`：首次未收到、原 payload 读取中、原 POST 延迟、真实 POST 完成后 LoseReply、已有 prepared。原发送丢失/延迟或丢回复被允许；之后上下文稳定、账本可用、重放能送达、SDK 明确成功，没有 crash/GC。对读取、传输、加载、处理、SDK、GET/apply/autoPOST 使用弱公平，不给 sent 直接加公平性。这样在**至多一次自动重放**内最终自动确认成功；不是仅检查“最终停在 unknown/错误提示”。这是有界重放下的 eventual completion，没有证明毫秒或步数上界。

以下两条要求若按最宽解释则无法同时成立，TLC 保存了反例：

- **有限自动 POST 预算 + 仅排除永久故障，不能保证最终发送。** `boundary-finite-transient-loss` 中原 POST 没到，唯一自动重放也只丢一次；之后网络永远健康、所有适用动作公平，但预算已耗尽，再 GET 也永远 missing。该例只注入这一次重放丢失，没有 context/cancel/crash/存储故障。任意有限预算都存在更多但有限次丢失的同类反例。正向承诺必须约束“预算内至少有一份完整重放能送达”。
- **有限总轮询次数 + 没有服务完成时间上界，也不能保证 UI sent。** `boundary-finite-poll-budget` 没有故障，三次 GET 可以都先于 SDK 的公平进展，前端先停止，SDK 后来成功。若要求硬 deadline，活性必须以预算窗口内可完成为前提，或允许停止写入后继续只读查询。

还需在实现时关闭这些漏洞：split lookup/start 会让两个已加载 handler 各持旧创建资格；GC 删除 intent 会重开 ID；unknown 重发会第二次 SDK；漏验实际字节摘要会接受同 ID 换图；receipt 失败后将 sent 改 unknown 会撤销已经明确的成功；GET 后不重查上下文会在用户切换账号或取消后继续自动 POST。`cases.json` 对这些分别要求真实反例及指定观察，不把编译失败算作检出。

**关于“commit 未知”的措辞：** Steam commit unknown 始终禁止同 ID 重执行。SQLite 提交结果不确定且 intent 已持久化也始终只读；模型显式检查这种路径。若另要求“SQLite 实际未落盘、原进程崩溃后仍永久记住这次不确定”，仅靠这个没有留下记录的 DB 不能实现；它与从未收到请求不可区分，需额外持久隔离记录/协议。这里没有假装能从丢失的内存事实恢复它，也不会因一次不确定 DB 提交直接调用 SDK。

## 关键非空证据

witness 覆盖两个 payload 同时 ready；GET 410 在原请求登记前且双 ready 后最终一次发送；首次未收到后自动发送；真正 LoseReply 后零次重放查询成功；prepared 自动 start；调用后 crash/GC 恢复 unknown；登记结果不确定且 0 次调用；登记失败且 0 次调用；receipt 失败当前 GET sent；receipt 成功落盘、crash 清空旧 GET 快照后**重新 GET** 得 sent；读错与上次 missing 的区别；unknown 停止；GET→apply→上下文变化→StopChanged 的实际停止点。witness 的目标谓词在 TLA 源码内，不靠人为说明补充。

范围固定一个 ID、两个请求、一个进程生命周期切换、一次 GC、相等/单字段不同的绑定代表。SDK 计数允许达到 2，目的是让坏变体真的出现第二次调用；正确协议必须始终 <=1。没有把“最多调用一次”作为状态约束剪掉反例。故障恢复不要求 crash 后在 intent 已存在时自动完成；即使 crash 发生在 intent 后、首次 SDK 前，也可永久 unknown，这是安全协议明确接受的可用性代价。

## 建模时的源码基线

仅定向阅读了 `web/app.ts` 的上传/查询入口、`src/server/chat-service.ts` 的图片任务路由和 `src/server/send-operations.ts` 的 prepare/loadAndStart/start。当前页面预存随机 operationID，但上传 catch 后主要走查询；当前 manager 缺失返回 410，加载后用对象身份检查防 ABA；这些不能替代本轮所需的持久 image intent。当前 success receipt 查找与内存身份锁也不自动证明跨重启的执行屏障。

这一基线阅读不能作为实现通过的证据。落地必须定向核对真实 SQLite FULL/独占连接、所有 `/upload` 和 `/start` 的统一屏障、加载后同步复查、实际字节 SHA、GC pin/永久 intent、GET 状态码语义、上下文代际与账号取消检查、浏览器 budget 和原 payload 生命周期。SDK 明确提交前重试与 batch 排序保留原契约，另由已有模型和实现测试覆盖。

## 实现映射

| 协议边界 | 实现 |
| --- | --- |
| 不可变、永久 intent | `src/server/image-send-intents.ts`：独占 FULL/WAL SQLite、原会话摘要、元数据／批次位置与实际图片 SHA-256 绑定 |
| FULL 在排队和外部调用之前 | `SendOperations.start` 同步调用 `reserveIntent`，首次成功才设置 digest／buffer 并发布 queued；重复 start 不再领取执行权 |
| 原 ID 只读分流 | `chat-service.ts`：成功凭据优先；内存缺失而有 intent 返回 readonly recovered unknown；两种持久记录都成功核对为缺失才返回带 `safeToUpload:true` 的 `image_operation_missing` |
| 同 ID 自动恢复 | `web/app.ts`：显式 capability 开启；捕获原上传体，在 missing／live prepared 时有界重传；queued／sending／sent 只读接管，unknown 不执行 |
| 迟到结果和预算 | 写入最多 6 次、窗口 120 秒；停止写后继续后台读；发送点重新核对上下文、账号、授权与取消 |
| 慢上传 | 保留 120 秒总预算，30 秒停滞计时随 XHR 上传进度重置；不因传输请求体超过 15 秒反复重启 |
| success 写失败 | 已确认结果在当前进程 pin，普通 GC 不回收；字节仍释放，保留的任务继续占用有界容量 |

实现对“已有 intent、却仍为 live prepared”的异常中间状态采取更保守处理：返回只读 unknown，不再次 start。普通首次 FULL 登记与排队之间没有 await，不向其他 handler 暴露新的执行资格。正常可自动恢复的 prepared 是尚无 intent、当前进程仍持有的预留任务。

真实请求的原图和网页上传体仅保留在当前页内存；刷新只恢复元数据查询。有限模型不是任意次数重放或端到端 exactly-once 证明。源码指纹、真实 HTTP／进程故障注入、桌面和手机浏览器结果见 [IMPLEMENTATION.md](IMPLEMENTATION.md)。
