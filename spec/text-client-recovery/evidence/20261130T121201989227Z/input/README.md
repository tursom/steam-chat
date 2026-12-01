# 文字客户端恢复与 SW 安全升级：TLA+ 抽象协议

本轮只新增本目录。两个小有限模型分别描述文字恢复接口与 shell 升级接口；不修改产品、ImageRecovery 目录、commit、fullsuite 或门禁。模型不是 TypeScript refinement/实现证明，也不是生产发送结果证明。生产提供的截图文字 `mua` HTTP 502、任务 ledger 无对应记录以及 chat.jsonl 的 19:48:29 本人回显，不能合并为“某次发送已成功”的证据；模型只承认原 operation 的明确 Ack/成功记录。

## 运行

```sh
python3 spec/text-client-recovery/check.py --case small-text-safety --case small-text-liveness --case small-shell-safety --case small-shell-liveness
python3 spec/text-client-recovery/check.py
```

默认 jar `/root/.cache/tla-reviews/Voucher-20261028-final-v3/tla2tools.jar`；可用 `--jar` 或 `TLA2TOOLS_JAR` 覆盖。Python 3.9+ 与 Java。每例 BFS、单 worker、seed=1、fp=0、512 MiB，每 JVM 独立 tmpdir 和 metadir；默认两个 JVM 并行，每例 120 秒。没有状态约束、深度裁剪或模拟抽样；关闭终态死锁报告，活性单独配置弱公平。

首轮小完整检查先行通过，文字安全/活性各 393 个不同状态，SW 安全/活性各 5,368 个，四例均 exit 0；完整快照在 `evidence/20261130T120118889137Z/`。随后扩展最终模型，不能用首轮结果代替最终检查。最初语法错误、trace 格式不匹配、witness 动作顺序不够精确的失败轮次也保留，其 manifest 为 success=false。

最终故障、witness、变异和活性边界矩阵由 RESULTS.md 指向证据目录。每轮快照 README、模型、cases.json、check.py 和 SOURCE_BASELINE.json，保存 cfg、完整日志、退出码、状态数、trace 动作顺序、执行命令、Java/Git/jar 信息和 SHA-256。每次运行结束核对模型输入及定向阅读过的源码指纹未改变；源码指纹只用于标识阅读基线，不表示实现已满足模型。定向检查只生成 PARTIAL.md，不冒充完整矩阵。证据 SHA256SUMS 不自包含，根 SHA256SUMS 指向输入、完整结果和最终证据 manifest/SHA。

正向要求 exit 0 和 TLC 完整成功标记。安全反例及非空 witness 要求 exit 12、准确不变量名、至少两个 trace 状态、指定字段及动作顺序。活性反例要求 exit 13、唯一配置的准确 PROPERTY 名、lasso/stuttering trace 和指定字段。解析失败、错误性质、超时或空状态都不算检出。witness 检查反向目标不变量，预期违反表示目标可达，不表示安全失败。

## 文字接口

`TextRecovery` 固定一个逻辑发送、两个 HTTP 请求（一原始、一同 ID 重放）、最多一次 crash、一次自动写预算。服务端以原子 Handle 抽象已有 TextSendStore 的 FULL/WAL immutable intent barrier：owner/session/account/peer/raw/digest/prev 七元组在排队之前登记，只有首次创建可执行，同 ID submit 已有 intent 只查不执行。GET 快照与 Apply、AutoPost 分离，允许早期 missing、原请求延迟、两个请求并发 ready 和上下文在 GET 后变化。模型不重新证明已有账本实现；单进程、持久账本不丢失、原子登记、认证授权、摘要无碰撞均是接口假设。

恢复入口已经持有完整 `textSendRecovery:true` 能力；独立 caps 流检查实际发送前的协商门槛：初始 unknown，partial auth/config 不提供完整能力事实，也不清除已知 true（包括 textSendOperations:true 与 recovery:true）。每次准备 legacy 均需成功获取完整 capability 快照；刷新失败保持阻塞，不降级。完整结果分 recovery、旧 text operation、真正 legacy 三种；旧 text capability 无恢复时保留只查行为，真正 legacy 只在明确完整快照之后进入 `/message`。完整快照新鲜度在一次 legacy 发送时消耗，展开最多两次 legacy 发送，并要求第二次重新 FullCaps；模型不证明服务端从刷新到发送期间永不换版本。旧 text protocol 下这里仅建模丢 POST/回复后的观察路径，已有明确 not_sent 的手动重试不受本模型改动。

| 查询/事件 | 自动行为 |
| --- | --- |
| DB 成功读取无 intent，GET 410 `code:text_operation_missing,safeToSubmit:true` | 原上下文/原 raw/未取消/期限和写预算均有效时，重 POST 同 ID 原 payload |
| queued/sending/sent | 只查，明确 sent 可更新当前 UI |
| unknown/recovered unknown | 停写，保持后续只读查询，后来的明确成功也不恢复长文自动续段 |
| DB 读错 503 | 只查；不能合成 missing，不沿用旧 missing authority |
| deadline/写预算耗尽 | 停止写入，后台 GET 可以继续采纳 sent |
| owner/session/account/peer/raw/cancel 变化 | 实际 POST 点再核对；禁止新写入，长文暂停 |

`authority` 表示完整 410/code/safeToSubmit 契约，不泛化到任意 410、404 或 502。`s.ack` 是 operation 关联的明确成功，历史本人回显单独建模，不能设置 sent。账本 success 和当前 live sent 都可 GET；crash 可把未保存的 live 结果变为 recovered unknown。unknown 后可出现迟到 Ack，但不得执行第二次 SDK。

长文只抽象当前段与“是否自动续下一段”的许可，不真正发送下一段。丢 POST/回复或 502 先走 GET，并不直接产生成功，也不等同于原调用已中断。当前调用始终未暂停、原 ctx 未变且未超时，并在预算内取得原 operation 的明确 sent，才可续段；Budget=2 的 witness 展开首次 POST 丢失、同 ID 恢复后在本次调用内明确成功续段。观察 unknown/recovered unknown、GET 读错、上下文变化、deadline 或写预算用尽会令 paused 粘住；后台 GET 后来得到 sent 也不能自动续段。显式用户继续、新副本和 `/retry` 的明确 not_sent 契约不在此模型自动恢复范围。

`HealthySpec` 的条件活性从四种恢复入口开始：原 POST 丢失、延迟、回复丢失、正常回复。条件为 recovery capability 已确认、上下文稳定、期限未耗尽、DB 可读、预算内重放能送达、服务端给出 Ack；对网络到达、原子处理、SDK、GET/apply/post 施加弱公平。检查最终 UI sent，未给 sent 本身添加公平性。故障安全 Spec 不加公平性。有限写预算即使故障总次数有限，也不能保证 global eventual sent；单次重放丢失且预算为 1 的独立活性反例保留此边界。

## Shell 接口

`ShellUpgrade` 将资源哈希验证抽象为经过验证的 `<<build,html/js/css>>` 身份。安装候选完整同 build 才整体发布并 skipWaiting；激活不要求当前窗口关闭，也不 reload 旧 page。保留旧 complete cache，使旧 page 的旧 hash 请求继续拿旧资源。自动 reload 必须由页面明确报告 safe，并在 reload 点仍满足 idle、无 draft、无 inFlight、无 unknown payload pending；busy 状态保留更新提示。用户自行提交/处理 pending 内容的 `UserSettles` 与升级动作区分，只有它可以正常清除旧页负载。

导航读取最新 HTML 指向的 hash JS/CSS，完整验证后才发布整组；失败采用已验证完整组离线 fallback。具体展开三个身份：旧 page=`old`，新 worker 安装完整 `new`，导航最新候选为 `new` 或更新但缺 CSS 的 `future`。partial witness 要求 future 候选非空且不完整，回退到更旧的完整 new 组，绝不混入 future 资源；不是在已经缓存完整 new 时假装 new 本身从未完整。另有 partial install witness 确认不完整安装期间 old worker/cache 保持可用。导航观察者是另一次导航/另一个页面，不是强制 reload 当前仍有 draft 的 page。PrivateRequest 分别代表 auth、API、用户图，均不得进入 shellcache。

模型哈希是理想身份，FetchInstall/FetchNavigation 只把通过 HTML 引用/可信 hash 清单检查的资源加入私有候选；失败资源不加入。单资源、任意子集和缺失均展开，完整组之外不发布。模型不检验真实 SHA、浏览器 Cache API 的部分写入/配额/重定向细节；实现必须用暂存/complete marker/回滚确保模型的整体发布接口。

`HealthySpec` 仅在完整候选资源最终可取、浏览器公平执行 install/activate/navigation、用户最终确实 safe 时证明新导航与安全 reload。`BusySpec` 刻意不假定用户处理 pending 工作：网络/worker/navigation 仍公平健康，但 busy page 永远保留原 payload；`EventuallySafeReload` 的预期 exit 13 反例说明此时不能承诺 reload。不会声称网络永久故障、草稿永不处理的旧页也最终 reload。

## 检查覆盖与边界

| 类别 | 核心观察 |
| --- | --- |
| 文字正向安全 | at-most-once、intent before call、仅 authoritative missing 写、原 ID/七元组、写预算、原 operation Ack、长文许可 |
| capability 安全 | 初始 unknown、partial 不清 true、失败刷新不 fallback、每次 legacy 单独完整刷新 |
| shell 正向安全 | 完整验证后激活、cache 整组、草稿/inflight/unknown payload 不丢、明确 safe reload、busy 提示、旧 hash 身份、私密资源不入 cache |
| 非空 witness | lost POST→GET missing→同 ID POST→一次 SDK→sent；lost reply→仅 GET→sent；早期 missing 与双 ready；超时后后台 GET；live/recovered unknown 停写；ctx 在 GET/apply 后变化；旧 capability；两次 legacy 刷新；完整/partial 导航、partial 安装、旧资源与安全 reload |
| 坏变体 | 503 冒充 missing、新 ID 与第二次 SDK、unknown/active 重发、原 raw 换字、POST 点漏查 ctx/deadline、超预算、partial false/刷新失败 legacy、历史 echo 冒充成功、后台续段、升级 reload 丢草稿、stale safe、auth/API/用户图入 cache、混 build、删旧 cache、旧 hash 回新字节、未完整就激活 |
| 活性边界 | 有限预算+有限丢包不足以推出 global sent；健康网络不足以令永远 busy 的 page reload |

范围固定单逻辑消息、两个 HTTP 槽位、七字段相等/换 raw 的代表、单 crash、写预算 1（另有预算 2 的正向检查；预算变异可达 2）、最多两次 legacy、单旧页面/新导航、三个 build 与三个资源类别。没有任意窗口数、任意重试次数、墙钟界限、DB/浏览器实现或端到端 exactly-once 证明。局部性质可能由构造直接保证，对应 mutation/witness 用于检查关键保护与入口非空；性质数量不等于独立证明强度。两个模型按人工审查接口组合，没有机械 refinement 或跨模型组合定理。

## 源码核对与父设计仍需确认的事项

基线 `cf04a395e71fc965a5c0cf0f2608fad88b1e53e1`：

- `src/server/text-send-store.ts`：独占 WAL、synchronous FULL、immutable owner/session hash/account/peer/raw/digest/prev；`text-send-operations.ts` 中 register 在发布 queued 之前，同 ID submit 已存在 intent 只读。
- `src/server/chat-service.ts`：现有 capabilities 有 textSendOperations，尚无本轮 textSendRecovery；missing 现为通用 410，尚非模型的 authoritative code/safeToSubmit 契约。
- `web/app.ts`：bootstrap 的 partial config 可导致 textSendOperations=false；sendOutgoingText 仅 unknown 时阻塞，false 可到 `/message`；本轮模型提出完整刷新门槛。此处是源码问题陈述，不是生产旧窗口路由的直接取证。
- `web/sw.js`：install 已验证 BUILD.resources 的响应 hash，缓存写错会删新 cache，但无 skipWaiting；activate 删除旧 build cache，无 clients.claim；导航/已知资源 cache-first。它与本轮拟议安全升级接口存在明确差距。
- `scripts/build-web.cjs`：实际资源是 `/app.js?v=<hash>`、`/console.js?v=<hash>`、`/style.css?v=<hash>`，不是 hash 文件名；manifest 还含 HTML、manifest、icons。本模型只展开 HTML/JS/CSS，JS 代表全部脚本依赖。`web/app.ts` 另有未纳入当前 shell manifest 的动态 Artplayer vendor import。`chat-service.ts` 静态服务仅在 v 匹配当前 bytes 时给 immutable；v 不匹配仍可返回当前文件 bytes，未保存旧版本。因此旧 hash 网络请求不能仅凭 HTTP 200 接受为旧资源，保留旧 complete cache/校验 hash 是实质要求。

父设计需继续核对 latest HTML/可信 hash 清单发现方式、HTML 引用闭包（包括 console/vendor/动态依赖）、缓存原子完成标记及配额失败、旧 cache 多窗口生命周期、导航与正在安装 worker 的交错、controllerchange 与页面 safe 信号。模型不规定必须 clients.claim；只要求激活与导航可由新策略处理，而旧页面不会被强制 reload。

已运行旧旧 JS/旧 worker 的窗口不会因远端发布而热替换页面代码。首次跨越到新机制仍需用户重新打开/强制刷新一次；不能把 skipWaiting 当作旧 JS 热更新。之后的安全升级接口才在这里的假设下适用。生产截图、日志、部署和 PWA 实测均未在本轮执行。
