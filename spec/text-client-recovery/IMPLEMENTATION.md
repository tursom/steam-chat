# 本轮实现与模型的对应范围

基线为 `cf04a39`。生产截图显示文字请求返回 502；只读检查发现聊天回显中有同文记录，而文字任务账本中没有对应原文。它与旧入口发送相容，但未取得该浏览器实际运行的脚本版本，不能据此确定浏览器版本，也不能把同文回显作为原请求成功的凭证。

本轮修复包含三个部分：

- GET 原文字任务只有在持久账本成功读取且该 ID 不存在时，才返回 `410 / text_operation_missing / safeToSubmit:true`。有 intent 的任务仍返回当前状态或 recovered unknown，读错、权限错误不提供补交许可。共享 manager 的 miss 使用独立内部错误码；缺失的 retry 目标或 replacement parent 不携带补交许可。
- 支持 `textSendRecovery:true` 的客户端在临时故障后查询原 ID，只在上述明确许可、原上下文和原 payload 均有效时有限补交同 ID。每次调用最多六次写入，恢复窗口 30 秒；现有 FULL intent 屏障负责并发去重。实际 unknown、上下文变化及预算耗尽后停止自动写入，后台仍可只读查询。丢回复后的长文不自动续发后续段或附带图片。
- 完整能力协商防止缺少字段的 auth 配置被解释为旧服务器。进入 legacy `/message` 前重新获取完整配置；配置读取失败不能被当作降级许可。

PWA 使用独立审查建议的较小实现：固定 `BUILD` 整包校验和完成标记成功后 `skipWaiting()`，保留旧缓存及旧 hash 资源，不强制导航或 `clients.claim()`。当前 worker 仍按自己的完整 BUILD 提供 shell；发现新版本依赖浏览器更新检查及新版页面主动检查。这里没有实现每次 navigation 动态下载、解析新版 HTML 的方案。因此 ShellUpgrade 的“完整新包导航”在实现中由新 worker 成功安装并激活后提供，不应把模型通过解释为每次在线导航立即发现最新部署。缓存逐项写入、完成标记、部分写入失败和真实多窗口更新由实现测试补充验证。

迁移前的缓存没有完成标记，不能作为新版 shell 导航来源；其中单个旧脚本和样式仍可按请求 URL 的精确 hash 独立验证后供已打开的旧页使用。旧 hash 的网络回退同样验 hash，绝不把当前服务器的新字节冒充旧资源。缓存故意保留，不引入未建模的自动回收。

自动刷新仅允许新版页面在保守的空闲条件下执行；有草稿、未完成发送或未保存编辑时保留页面。已运行旧代码的窗口没有新增的安全检查，不能远程热替换其中的 JavaScript。首次迁移需要妥善处理草稿与发送状态后，真正刷新或关闭后重新打开页面。已经通过旧入口丢失的结果不能凭新任务账本追溯确认。

实现回归入口：

- `test/text-client-recovery-api.test.ts`：真实 HTTP、认证、SQLite，检查只有 GET 的成功账本 miss 才授权补交，读错/损坏/权限错误/已有 intent 不授权。
- `test/web-text-client-recovery.test.ts` 与 `test/browser/text-client-recovery.cjs`：同 ID 原 payload、丢请求/丢回复、503、unknown、预算、上下文、能力协商、长文和附带图片暂停。
- `test/web-shell-update.test.ts`：实际页面函数的描述符身份、空闲/草稿/发送/编辑/恢复保护和同步复查。
- `test/web-build.test.ts` 与 `test/browser/pwa-upgrade.cjs`：完整标记、写失败、损坏、旧无标记缓存迁移、两窗口 A→B 激活及草稿保留、部分 C 拒绝、离线及私密 URL bypass。
- 原文字任务、历史、图片草稿及浏览器手动操作回归继续执行；legacy 测试明确模拟完整 `/api/config`，等待新增 preflight 后的实际请求。版本零 CAS 浏览器场景在 GET 503 保持期间等待自动恢复预算结束，再点击人工另发。

模型的固定输入和证据仍位于 README、RESULTS 和 SHA256SUMS 指向的归档中；本说明是实现范围补充，不改写模型输入或归档结果。模型不证明任意故障下最终送达，也不证明 Steam 上游 exactly-once。
