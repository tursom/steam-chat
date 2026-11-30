# 图片上传自动恢复：实现验证

本轮先完成 TLA+ 协议检查，再实现同 ID 自动恢复；目标是短暂故障后实际完成发送并清理临时提示。修改当前尚未提交、推送或部署。协议 32 项检查的完整证据见 [RESULTS.md](RESULTS.md)，源码和实际传输测试独立核对，不以模型替代产品验证。

## 最终结果

- 服务端、测试与网页 TypeScript 编译、网页资源构建通过。
- **532/532 项定向及回归测试通过**：核心／新恢复及相关旧 API、图片凭据测试 172 项；网页、图片历史及文字 API 回归 360 项。两组文件不重复计数，未运行全仓测试。
- 新浏览器脚本在 **1440px、390px 各 10 项，共 20/20 通过**。使用真实认证、HTTP 代理、WS、SQLite、历史存储与构建后的页面，仅替换 Steam SDK 的底层 request。操作结果不依赖任务 WS 提示：代理会丢弃该提示，必须由 HTTP 恢复查询完成。
- 真实 1152×1152 噪声 PNG，通过 CDP 将上行限制为 **256 KiB/s**，在两个宽度均验证上传耗时超过旧 15 秒中止点而不 abort、不重新上传；最终均为 **1 个上传 POST、1 次原 ID 查询、1 次 Steam commit**。单元测试还沿实际 XHR 回调链推进 40 秒进度，验证持续上传不触发停滞恢复。
- 原图片发送操作、成功凭据自动／手动恢复、多图排序三个浏览器脚本在两个宽度均通过，共 **8 个回归场景**。浏览器合计 **28/28 场景通过**。
- 最终独立只读复审通过；`git diff --check` 通过。未向真实联系人发送测试消息，未修改生产任务、凭据或历史。

## 自动恢复场景

新浏览器脚本逐项覆盖：健康慢速大图；原 POST 未到达而返回 502；服务端已接收但回复丢失；GET 连续暂时 503；live prepared 自动接续同 ID 上传；服务重启后的低版本 readonly unknown；无 capability 的旧服务器不自动重放；取消停止后续写；导航停止后续写；连续丢包耗尽写预算后仍继续只读查询。

可恢复的健康场景最终只留下正常 canonical 历史消息，没有 unknown／状态失效提示或重复发送，不需要用户点击重试。只有原请求明确未登记或当前 live prepared 才能按原 ID 重传。所有自动 POST 保持相同 ID 与完全相同序列化上传体；没有生成新 ID 来掩盖错误。

真实 HTTP／SQLite 测试另覆盖 GET410 早于延迟原 POST、并发加载、实际摘要与元数据冲突、所有者／权限隔离、读写故障、COMMIT 结果不确定、GC、真实 SIGKILL 与新进程只读恢复。成功凭据写失败时，current-process sent 跨 GC 保留；重启后仅有 intent 时保守恢复 unknown。

## 实现边界

`image-send-intents.sqlite` 使用 FULL/WAL 及独占连接，保存原用户、会话摘要、账号、联系人、名称、原任务关联、批次位置与实际图片字节摘要。首次 `SendOperations.start` 在设置队列／图像绑定前同步登记；重复 start 只校验原 digest，不能再领取执行资格。意图不随 GC 删除。

GET 优先查询 live；live 缺失则成功凭据优先于意图，已有意图只能恢复 sent 或 readonly unknown。只有成功凭据和意图都成功核对为空时，才返回 `410 + image_operation_missing + safeToUpload:true`。存储读取失败为 503，不当作不存在。上传已有意图只匹配原绑定并读取状态，不恢复可执行任务。

页面仅在 capability 明确开启时自动恢复，首次请求前保存 ID 元数据；原图与上传体仅留当前页内存。最多 6 次上传写请求、120 秒总恢复窗口，有退避；30 秒停滞计时随 XHR 上传进度重置。上下文代际、账号、授权、取消、已确认终态都约束实际写入点。写预算耗尽后继续后台 GET，不因暂时 missing 永久关闭查询。旧 capability 路径不因 sessionStorage 不可写而拒绝原上传。

未持久化成功凭据的 sent 会在当前进程保留，图片字节按原 drain 规则释放，保留项继续占用有界任务容量。硬重启后若没有成功凭据，意图不构成成功或重发权。永久网络故障、超过有限预算的连续丢包、原图仅在浏览器内而页面被关闭、或 Steam 已提交但确认丢失，都不保证最终自动完成；TLA 已保留对应有限预算边界反例。SQLite 持久性依赖实际磁盘与一致性备份，数据库删除／回滚不在保证内。

模型把已确认提交前的安全 SDK 重试折叠为一次业务执行；不声称任意跨 Steam 与本地存储的 exactly-once。正常多图排序及既有提交前重试契约保持，另由旧模型与本轮回归验证。

## 复跑

```sh
./node_modules/.bin/tsc -p tsconfig.json
./node_modules/.bin/tsc -p tsconfig.web.json
node scripts/build-web.cjs
STEAM_CHAT_DISABLE_AUTOSTART=1 node --test --test-timeout=20000 --test-reporter=tap \
  dist/test/image-send-intents.test.js dist/test/send-operations.test.js \
  dist/test/image-upload-recovery.test.js dist/test/web-image-upload-recovery.test.js \
  dist/test/send-operations-api.test.js dist/test/send-receipt-recovery.test.js \
  dist/test/image-upload.test.js
STEAM_CHAT_DISABLE_AUTOSTART=1 node --test --test-timeout=20000 --test-reporter=tap \
  dist/test/web-history.test.js dist/test/web-send-receipts.test.js \
  dist/test/web-image-paste.test.js dist/test/web-image-progress.test.js \
  dist/test/web-message-render.test.js dist/test/web-text-send-operations.test.js \
  dist/test/send-receipts.test.js dist/test/send-receipt-echo.test.js \
  dist/test/text-send-operations-api.test.js
NODE_PATH=/root/dev/claude-web/node_modules STEAM_CHAT_DISABLE_AUTOSTART=1 node test/browser/image-upload-recovery.cjs
NODE_PATH=/root/dev/claude-web/node_modules STEAM_CHAT_DISABLE_AUTOSTART=1 node test/browser/image-send-operations.cjs
NODE_PATH=/root/dev/claude-web/node_modules STEAM_CHAT_DISABLE_AUTOSTART=1 node test/browser/image-send-recovery.cjs
NODE_PATH=/root/dev/claude-web/node_modules STEAM_CHAT_DISABLE_AUTOSTART=1 node test/browser/image-batch-order.cjs
python3 spec/image-upload-recovery/check.py
```

Playwright 沿用本机已有安装，未改依赖。新浏览器脚本支持 `IMAGE_RECOVERY_WIDTH=1440`／`390` 分开执行，及 `IMAGE_RECOVERY_CASE` 定向复核。

## 输入指纹

| 输入 | SHA-256 |
| --- | --- |
| `src/server/image-send-intents.ts` | `22faccb0d5663309e878aa42d3370f757373b5c88379497c317ee340c418be94` |
| `src/server/send-operations.ts` | `5f51ab7374e21c46cf0c0cfb3339c08f37448b00f6f04a3d20bba13659fed817` |
| `src/server/chat-service.ts` | `c5159b1b05ee3faa9a787e18d03ce57459b914a7eaa84dcb722c14c1c441b7f4` |
| `web/app.ts` | `7386e77557c7d39c5edcb23fc6cf8af4abf9529b3a6926fec3082acf7b4b2ead` |
| `test/image-send-intents.test.ts` | `ef82d7e37e7705d33e9fe151ef3b4a7f9c0b6fd348d67333e1101dea20c9cb4f` |
| `test/send-operations.test.ts` | `e1fc9bf64ae0774b047b9c99fa862b84ed55321676f4d8c3f500ae842a958ae1` |
| `test/image-upload-recovery.test.ts` | `a0d04c17e92f6bf45660e8a2796639570367cbaa8dcde4659e59b31cc9c86be9` |
| `test/web-image-upload-recovery.test.ts` | `20319737716aa084017298c29558a743a4a7192d7e1b6c10f3d0e3c1e9f38c82` |
| `test/send-operations-api.test.ts` | `564dba33be10e2bad75e30277eca82dd7f902c888eecd4ff3e3197934b91b29e` |
| `test/send-receipt-recovery.test.ts` | `ae55d9925fca90624d2e76f9809ec50dd45ad4c083fe466676cbc1eff499312d` |
| `test/browser/image-upload-recovery.cjs` | `19c5cd62b37ccf71e4d4ca931a1cb884d93efeab4590ae19e3de1b5e58b856f1` |
| `test/browser/image-send-operations.cjs` | `52735a1bb5b8bf3528bb1310c8a8ad3420eb9778023b0555e9c4214b857683ec` |
| `test/browser/image-send-recovery.cjs` | `1142a64ef67759cc4d5c160d2625caf014f2ebaff79adf4f8c22985fed4654c5` |
| `docs/message-retry-design.md` | `5ae45046d38619a9765d8084626b54b09ae1aa5b5cdeb5ebafd7c189634de121` |
| `docs/steam-image-upload-errors.md` | `8be2fffb29604f0d74cd67ee49bebc1da2de12728da47ffdbb6292cad34d02d6` |
| `spec/image-upload-recovery/README.md` | `645295ebbdd434e32cf091da672377cd2604bd0e49a3dcb516cb7661af579a05` |

## 本机完整日志

| 文件 | SHA-256 |
| --- | --- |
| `/tmp/steam-image-recovery-after-review.tap` | `28362a51429ab9b0cdbb6d77536a63bdd84f06b3c8d4ca04b3c529aaf07a9ec8` |
| `/tmp/steam-image-recovery-regression.tap` | `515cc60bcaa47e2547d9792b2fd39cba325ef917f458711903344745b5373f51` |
| `/tmp/steam-image-recovery-browser-1440.log` | `e9671a10d7ccb89d55c81f7555ccbfac3c4120b0e8bef293ae52635c540a466e` |
| `/tmp/steam-image-recovery-browser-390.log` | `47d1ef775542aa7d1fe05107f5535f71ee9b51fcd01451c1a9a7f3e1aef60894` |
| `/tmp/steam-image-recovery-slow-browser.log` | `fe364f49fe5572e27fb95196ebb52dbb59ed6e824500122d8bfc9024d27ce3f4` |
| `/tmp/steam-image-recovery-receipt-browser.log` | `d204c2b4e2feeb39a31b6946e158c3f0800911a267228f72a5bf83ee98867dd2` |
| `/tmp/steam-image-recovery-operations-browser.log` | `52f207c6debd750d2bd51e89dcbdee6dc36306d5ace715bd1f4c9d8fea216259` |
| `/tmp/steam-image-recovery-batch-browser.log` | `2b56157e6d277b685b9c93b607f8983e536217c3a10d9d6a330802bd90cc27e6` |
| `/tmp/steam-image-recovery-tla-final.log` | `c69f3d3b867ada2d191c353fc9c67e829b00f8f88716f59df95e0b0b8fb7c4da` |
