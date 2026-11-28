# 成功发送凭据：独立 TLA+ 模型

本目录先独立建模，再据此实现成功凭据恢复。TLC 仅检查协议模型，产品实现由下述回归测试验证；没有执行队列持久化，也不迁移/回填历史截图。

运行全部检查（默认使用用户指定的 jar）：

```sh
cd /root/dev/steam/steam-chat
python3 spec/send-receipts/check.py
```

可传 `--jar PATH --jobs 3 --timeout 90`。`--case NAME` 可重复，用于定向复核；定向运行会重写 RESULTS，因此交付前应完整运行一次。`Safety.cfg`、`Recovery.cfg` 是两个正式检查配置，其余变体按 cases.json 生成配置。脚本所有输出均在本目录，独立 Java 进程运行 TLC，状态目录和各场景独立的 Java 临时目录完成后删除，保留每例 `.tla`、`.cfg`、完整 `tlc.txt` 和 manifest（输入、配置、日志、jar SHA-256、命令、退出码）。每个进程独立解压标准模块，避免并发检查争用系统临时文件。不依赖 npm 或产品代码，不调用 Steam。

## 协议与实现约束

`SteamAccept`（Steam 已产生外部效果）、`Ack`（服务拿到明确 HistoryItem）、`StageSuccess`（写入尚未 durable）、`FsyncSuccess`、`Crash` 是不同动作。GC 同样能丢失 operation。只有成功 ack 产生的原始 item 可以写入成功凭据；凭据包含 operationId、owner 用户、原 session hash、Steam account、peer 和明确 item，存盘后只读。模型把 fsync 后的完整原子发布作为一个 durable 动作；真正实现仍须保证文件及必要目录同步、原子/校验读取、并发同 ID 不覆盖和读取时校验 schema。内存 ack 可以显示 sent，但不能声称结果已经 durable。

凭据独立于 operation GC。启动读库不生成 prepared/queued/unknown 任务、不生成可执行 buffer、不调度 Steam。写入失败保持成功外部效果与存储错误分离，不能进入发送重试。GET 读错返回可重试的读取错误，只有真实不存在才返回 missing/unknown；两者都不靠相同图片内容、URL、时间或条数推断成功。没有凭据时，模型始终保留另一条内容相同但不属于此 operation 的历史消息。

GET 的只读成功响应要求同 owner、原 session hash、同 account 和当前 chat/account/peer 授权。模型以相等/不等值抽象这些隔离域，不涉及 hash 算法；重登后不同 session 不可读取旧凭据。客户端还检查当前上下文，拒绝上下文切换前在途响应。凭据是有明确类型的成功终态，优先于内存 operation 的局部 version：旧浏览器 version=9 必须可以接受凭据 version=1；之后延迟的 unknown/missing/旧 operation 不能把它降级。这里要求终态优先级/上下文绑定，未指定产品 API 必须采用哪种版本编码。

每条可执行重放入口（旧 `/upload`、prepare、start、retry、自动 replacement）在分配任务/加载图片/执行前查询成功凭据。同 ID 已有凭据时只能返回匹配的 sent 或冲突；peer 不同必须冲突。读失败也不能当不存在来发送。模型的 `Replay` 将真正启动外部发送抽象成 attempts 增加，并检查已有凭据时绝不增加。内存仍存在时的并发互斥、异步图片加载身份检查沿用既有机制，未在本模型复刻。

没有 durable 凭据的跨重启重放存在真实边界：旧 `/upload`/prepare 的**显式新请求**仍可能被当作新任务，产生第二次外部发送。模型有意保留这个行为，并用 `reachable-missing-receipt-duplicate` 给出证据。它不是启动恢复队列，也不是存储写失败触发的自动重试；模型不声称在没有 durable 身份的窗口能安全辨认所有旧请求。start/retry/自动 replacement 在没有原内存任务及凭据时均不恢复为可执行任务。新 operationId 的人工重发也不在去重保证内。

## 检查组织

- `fixed-safety`：所有故障交错下穷尽检查 Safety，包括一次 crash 或 GC、ack 前后、fsync 前后、读写错误、当前权限撤销、请求隔离、UI 上下文变化、所有重放路径。无公平性前提。
- `fixed-durable-recovery`：独立 `RecoveryInit/RecoverySpec` 从成功 fsync 且已丢内存的状态开始，检查 `<> sent`。恢复期间磁盘可读、服务最终启动并加载、原 owner/session/account 仍有效且有权限、上下文稳定、浏览器继续公平查询和应用。用 WF 明确列出这些调度前提，不承诺离线/无限崩溃/永久读错/退出会话后的活性。
- `legacy-lost-success`、`legacy-crash-lost-success`、`legacy-gc-lost-success`：旧算法不保存成功凭据；分别找出 Steam 已成功且 ack 后，内存丢失、GET missing、UI unknown 的一般轨迹、明确 crash/restart 轨迹和明确 GC 轨迹。
- `reachable-*`：反向不变量寻找可达状态，必须被指定性质击破；分别证明 crash/GC 后正常恢复、无 ack 的外部成功、ack 后 fsync 前丢内存、已暂存未 fsync 时 crash、读错、写失败后 unknown、以及无凭据显式重放重复确实可达，防止只得到空洞的安全通过。
- `mutation-*`：逐个删除一个约束，必须产生对应反例。数值版本过滤 mutation 必须出现 temporal violation，其余为特定 invariant violation；解析失败和超时不计成功。

模型状态：一个原 operation（含 commit 超时成为 unknown、之后迟到 ack 的路径）、一个不同 ID 的查询、各隔离字段的相等/不等代表、一个确切 HistoryItem 及一个无关联同内容 item、最多两次发送、一次内存丢失、两个 UI 上下文。安全检查允许任意多次只读查询、重放请求、延迟 UI 更新及 stuttering；恢复图允许无限查询。`facts` 是检查用 ghost evidence，服务器不能读取它来判断旧请求是否成功。

## 边界与后续落实

这是有界协议模型，不是 TypeScript refinement proof。不会证明任意数量 operation、并发进程/写者锁、真实文件系统断电语义、文件损坏/恶意篡改、路径遍历、hash 碰撞、HistoryItem 构造正确性、任意多次重启、存储配额/保留期、真实网络重排、原有 batch 顺序或既有内存 retry 算法正确性。只读 durable 成功凭据在本模型中不会过期；若实现允许删除，保证必须明确缩小到保留期内。磁盘损坏应映射到 read error，不能映射 missing；更细的落盘结构需在实现审查和故障注入测试中验证。

不能从当前历史记录反推旧截图的 operationId/原 session 绑定并补发凭据。原 commit 没收到 ack，或收到 ack 但 fsync 前 crash/GC，GET 仍可为 unknown。模型没有消除这个窗口，也没有证明任意跨重启 exactly-once。

## 实现映射与独立验证

- `src/server/send-receipts.ts` 将只读成功凭据写入分片文件，保存原用户、会话摘要、账号、联系人、内容摘要及明确成功 item；不保存 Cookie、原始会话标识或图片 Buffer。文件同步后不可覆盖发布，并同步目录。只有 ENOENT 表示无凭据；损坏及读取失败返回 503，不转成可发送状态。
- `src/server/send-operations.ts` 在发送确认后等待成功凭据写入，再推送 sent；写入异常单独记录，结果仍为已确认成功，不进入发送重试。关闭服务会等待这项正在执行的工作。成功凭据和执行队列独立，任务清理不删除凭据。
- `src/server/chat-service.ts` 对缺失内存任务的只读 GET 查询凭据；读取后重新检查原会话、账号和当前权限。旧 `/upload` 的查询、创建和成功发布按 ID 串行，相同绑定及内容只返回已确认结果；冲突或读错禁止发送。恢复可在 Steam 离线时查询，缺失 `/start`、`retry` 不恢复执行。
- `web/app.ts` 仅对同任务、同账号、同联系人且 item 为明确 outgoing image 的 recovered sent 放宽版本过滤，兼容回显先到时历史保存的完整图片 BBCode／Steam UGC URL 表示，复用原 eventId 而不重写历史。原事件已在历史中时也移除本地未知气泡并清理元数据；无事件 ID 时保留 sent 展示，迟到的 unknown 或 410 也不能撤销确认，不按同图内容合并。手动检查可再次查询已失效任务，权限或存储故障不冒充任务删除。

`test/send-receipts.test.ts` 验证文件发布、重新打开、绑定及异常；`test/send-receipt-recovery.test.ts` 验证真实 HTTP 和 SDK 边界的重启、清理、离线及重放，含真实 SIGKILL 后新进程读取；`test/send-receipt-echo.test.ts` 通过真实双历史存储检查回显先到的事件在重启后仍可恢复；`test/send-operations.test.ts` 检查存盘失败不重试、成功通知时机和关闭等待；`test/web-send-receipts.test.ts` 检查旧版本恢复、迟到响应及已加载历史；`test/browser/image-send-recovery.cjs` 在桌面和手机宽度复现真实服务重启后的页面恢复。这些实现测试不能扩大 TLA 的证明范围。

凭据目录默认是 `DATA_DIR/send-receipts-v1`；自定义 `imageEmoteDir` 时默认位于该目录的同级，也可用 `sendReceiptDir` 显式指定。目录须与 auth 数据和聊天数据一起持久挂载、备份。没有自动 TTL 删除，避免删除后再次开放同 ID 的旧 `/upload`；空间和 inode 随成功图片数增长，每个文件仅保存元数据。只按任务 ID 直接读取，不在请求或启动时扫描全目录，不修改 JSONL/RocksDB 格式及独立写入流程。此目录是成功凭据，不是可恢复的发件箱。

如果旧版本从未保存成功凭据，升级无法事后恢复原 operationId 与历史事件的可信关联；现有提示仍需人工核对后移除。写入失败或确认后、落盘前硬崩溃也仍可能未知，不会自动补发。

结果和反例入口见 [RESULTS.md](RESULTS.md)。日志中的 `facts.delivered/acked`、`srv.staged/write`、`disk.slot`、`facts.losses`、`ui.pending/state` 可直接核对外部效果、落盘边界与恢复结果。

实际源码指纹、定向测试命令和结果见 [IMPLEMENTATION.md](IMPLEMENTATION.md)，与协议模型检查分别记录。
