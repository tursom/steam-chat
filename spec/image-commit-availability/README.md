# Image commit 与资源加载的独立有界模型

运行 `python3 spec/image-commit-availability/check.py`。仅需 Python 3、Java 和
`/root/.cache/tla-reviews/Voucher-20261028-final-v3/tla2tools.jar`（也查找
`/root/dev/.cache/...`，可用 `--jar` 指定）。运行目录和 Java tmpdir 均隔离在本目录。

本模型不读取 TypeScript，不证明当前 SDK、backend 或前端实现符合模型。它描述
一个图片 operation：一次 SDK 调用内 beginPUT、跨 commit、HTTP 500 或明确 SDK
成功 Ack。外部聊天 echo 独立发生；源图、缩略图各自可从 404 恢复 200，也可再次
404；GET 同时观测两种资源，省略 HTTP 并发、URL、缓存、字节内容及缩略图生成细节。
`available` 是当前上游可读性，`lastGet` 是最近一次实际 GET 的观察。

跨 commit 后无 Ack 为 unknown，500 诊断明确为 `Steam commit HTTP 500`；echo、
GET 404/200 都不确认发送。明确 SDK Ack 才可 sent，后续 404 不撤销确认。
`sdkCalls` 统计 SDK 发送入口调用，初次调用内部的 PUT/commit 不分别计数；
`reloads` 统计用户点击，`gets` 统计资源加载批次。最多两次用户 reload、三次 GET，
每个 GET 批次抽象源图与缩略图两个只读请求。reload 不进入 SDK 发送入口。

`Spec` 只对已启用的 GET 要求弱公平，不要求用户点击、不保证 Steam 恢复。
`ConditionalLoad` 的条件是曾有失败 reload，随后 reload 已 pending，且从该时刻
两种资源持续 200；条件满足则最终 GET 读到两种资源。单独的前提 witness 与完整
404 → reload404 → 恢复200 → reload200 witness 排除空过。资源继续波动或用户
不再点击时，不保证显示成功。模型允许无限 stutter，不能无条件宣称加载活性。

安全检查包含类型、sent 必有 Ack、500 后 unknown、SDK 仅调用一次、无自动 retry、
Ack 不撤销、500 诊断，以及 GET/reload 保持发送状态的动作性质。五个 badvariants
分别把 echo 当 Ack、资源 200 当 Ack、reload 触发 SDK、500 自动 retry、404 撤销
sent；每个只检查指定性质，要求 TLC 退出码 12、准确性质名和至少两状态的反例。
四个 witness 也使用否定不变量取得 TLC 最短可达 trace，并核验具体 trace 字段；
Ack witness 要求先成功 GET 200，再 GET 404。这类预期反例不等于安全失败。

用户 explicit resend、并发 operation、持久化、重启和实际错误字符串传递不在本模型。
这里不改变发送/重试策略，也不宣称修复 Steam 上游提交 500。诊断和前端 only-GET
reload 的代码由并行实现负责；本目录只提供协议审计证据。

实现映射、定向测试及浏览器验证记录见 [IMPLEMENTATION.md](IMPLEMENTATION.md)，
其中单独说明资源加载批次抽象与实际浏览器请求的区别。

`INPUT.md` 固定建模输入；`ImageCommit.tla` 为模型；`configs/` 为各检查配置；
`evidence/<UTC时间>/` 每次新增独立运行，保留实际模型/输入/脚本/配置快照、完整
TLC 输出、每项退出码与性质核验，
以及覆盖这些文件和 jar 的 SHA-256 manifest。`RESULTS.md` 由成功运行的脚本生成。
