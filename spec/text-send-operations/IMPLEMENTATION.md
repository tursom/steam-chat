# 文字发送任务：实现验证

文字任务 ID、SQLite 意图／成功账本、短请求创建、只读恢复和页面原 ID 查询已实现；当前验证不代表已提交或部署。TLC 的 69 项有界检查见 [RESULTS.md](RESULTS.md)，不以协议模型代替产品验证。

## 验证结果

- TypeScript 服务端、测试、网页编译及网页资源构建通过。
- 新增任务相关定向测试 **104/104** 通过，旧文字、图片及历史相关回归 **398/398** 通过，共 **502 项**。网页修复冻结后，其中受影响的 **216 项**网页回归另外重跑通过，不重复计数。未运行全仓测试。
- 新浏览器脚本在 1440px、390px 各检查 10 个场景，共 **20/20** 通过。覆盖创建回复中断／502、GET 错误后停止余段和图片、正常逐段确认、刷新及重启只读恢复、unknown 永不自动重发、replacement CAS 失败者接管真实获胜 ID、显式 retry 的版本 CAS。另覆盖原请求丢包后 version=0 的 CAS 竞争，以及早期 sent 缺少 eventId、任务 WS 丢失后继续 GET 完成 canonical 衔接。
- 原有文字人工操作、outgoing 展示、多图顺序、图片成功凭据恢复浏览器脚本在两个宽度均通过，共 **10 个回归场景**。所有浏览器场景合计 **30/30**。
- SQLite 测试覆盖真实事务、只读磁盘、损坏、提交异常、独占连接、进程退出和真实 SIGKILL 后新进程只读恢复。API 测试使用真实认证、HTTP 与 SQLite，Steam 发送使用测试替身。canonical 测试使用实际双写历史层，验证先到回显的完整历史 item 与 eventId 保持一致。
- `git diff --check` 通过。未向真实联系人发送测试消息，未修改生产服务。

## 复跑

```sh
./node_modules/.bin/tsc -p tsconfig.json
./node_modules/.bin/tsc -p tsconfig.web.json
node scripts/build-web.cjs
STEAM_CHAT_DISABLE_AUTOSTART=1 node --test --test-timeout=20000 --test-reporter=tap \
  dist/test/text-send-store.test.js dist/test/text-send-operations.test.js \
  dist/test/text-send-operations-api.test.js dist/test/text-send-canonical.test.js \
  dist/test/web-text-send-operations.test.js
STEAM_CHAT_DISABLE_AUTOSTART=1 node --test --test-timeout=20000 --test-reporter=tap \
  dist/test/text-send-reconciliation.test.js dist/test/text-send-check.test.js \
  dist/test/text-message-limit.test.js dist/test/text-message-split.test.js \
  dist/test/web-history.test.js dist/test/send-operations.test.js \
  dist/test/send-operations-api.test.js dist/test/send-receipts.test.js \
  dist/test/send-receipt-recovery.test.js dist/test/send-receipt-echo.test.js \
  dist/test/web-send-receipts.test.js dist/test/web-image-paste.test.js \
  dist/test/web-image-progress.test.js
NODE_PATH=/root/dev/claude-web/node_modules STEAM_CHAT_DISABLE_AUTOSTART=1 node test/browser/text-send-operations.cjs
NODE_PATH=/root/dev/claude-web/node_modules STEAM_CHAT_DISABLE_AUTOSTART=1 node test/browser/text-manual-actions.cjs
NODE_PATH=/root/dev/claude-web/node_modules STEAM_CHAT_DISABLE_AUTOSTART=1 node test/browser/outgoing-messages.cjs
NODE_PATH=/root/dev/claude-web/node_modules STEAM_CHAT_DISABLE_AUTOSTART=1 node test/browser/image-batch-order.cjs
NODE_PATH=/root/dev/claude-web/node_modules STEAM_CHAT_DISABLE_AUTOSTART=1 node test/browser/image-send-recovery.cjs
python3 spec/text-send-operations/check.py
```

Playwright 使用本机已有安装，未修改依赖。TLC 采用 5 项正向检查、19 条可达性轨迹、2 条旧协议反例及 43 项变异检查；所有预期反例都要求指定性质、退出码和非空轨迹匹配。

## 实际保证与边界

浏览器在 POST 前保存随机 ID；服务端先 FULL 提交 intent，再允许一次业务 SDK 调用。创建请求返回 202，页面只按原 ID 查状态。重复创建、GET、GC、重启都不能领取新的执行权。明确 Ack 在等待名字和历史之前保存；成功保存失败不会进入发送重试，当前进程保留 sent。恢复只读 intent／success，只有 intent 的旧任务保持 unknown。

用户明确另发时，新任务与原 unknown 的 replacement 链接在同一事务创建；竞争失败者查询胜出的 ID。原 POST 丢回包、本地 version=0 不代表任务不存在，仍须关联 parent。服务端配置不可读时，页面暂停新发送，不退回旧请求。长文的 unknown、查询错误或上下文代际变化会结束本次发送链，后台恢复成功不会自动续发余段或图片。

早期 Ack 的 sent 若尚无 eventId，仍保存任务元数据并继续只读 GET。非正文的 `confirmedSent` 标记保留同标签页已观察到的确认，刷新后 404／503 或 intent-only unknown 不会撤销 sent、阻断后续查询。该标记不能提供事件身份、按内容归因或授予执行权；只有原任务返回准确 canonical eventId，才能清除临时成功行及元数据。定向测试同时覆盖当前页面和刷新后的错误路径。

这些验证没有重现或证明某个历史 502 的具体网关原因。截图中的旧请求没有任务 ID，不能从同正文历史补造可信成功记录。SQLite 的 FULL 持久性依赖实际文件系统；未模拟真实断电。Steam 已接受但未 Ack，或 Ack 后成功记录 FULL 提交前硬崩溃，仍可能 unknown。模型检查业务 SDK 调用次数，不能代替外部 SDK 的内部网络重试契约。不同新 ID 且没有共同 parent 的人工发送不在去重保证内。

账本沿用持久数据挂载，一个库只允许一个活跃执行管理器。数据库读写错误 fail closed；不会恢复发送队列。intent 与成功记录不自动删除，磁盘用量随任务数增长。备份必须使用 SQLite 一致性方法覆盖未 checkpoint 的 WAL；数据库回滚／丢失会缩小保证。

## 输入指纹

源码、测试或文档变化后需重新核对；模型指纹独立记录于 TLC manifest。

| 输入 | SHA-256 |
| --- | --- |
| `src/server/text-send-store.ts` | `33c207d088cbcf79e393bcd088ee8810df36f7f12cd9a5afee8e4aa06a6d1638` |
| `src/server/text-send-operations.ts` | `79f43e345c808edf37c6e52f7b4913a258726db5a8d7c144779e8e84dda8ea58` |
| `src/server/chat-service.ts` | `574dd8bd647856fa18f5708b52f9f30fca08869da2870ccee1a28b8b08d4cd14` |
| `web/app.ts` | `3207e120d438c0d7fbc580f72a8ccee18583ec5d6a94e6ad47085604ef659fd4` |
| `test/text-send-store.test.ts` | `6ad102cd5b649fb248660f25fb53ebad75f2170bedcd9a17a8d27c6f337c49a0` |
| `test/text-send-operations.test.ts` | `ac22afb66ce0c7ab43f63a6e80c254917b839e33ffea92c0435e6ad9214ff8dd` |
| `test/text-send-operations-api.test.ts` | `44aac9e15d2d2753d3b4387fd387dfabe1d29898ae2daf0eea335cbf533a3863` |
| `test/text-send-canonical.test.ts` | `3382653813a3ab72c34625e05f9866b718f313748a23d30059cd6456a4e92ce0` |
| `test/web-text-send-operations.test.ts` | `cdc509c218b046d112c7fa073b097e17686726da52d47bb101e6cd9e58354563` |
| `test/browser/text-send-operations.cjs` | `14c7d1d86e42af0df24dd332185d3b44bc3f7430f873581bd47ecb627d89abcf` |
| `test/send-operations-api.test.ts` | `30bf95a71de25e10cf0fca1d4a6a0bdafff08643968980fb5cdfccd5f7eff7bc` |
| `docs/message-retry-design.md` | `5ae5500f7dec10ebd44433159f774fb097b22c3caeb78bca49a52f3e6bf30555` |
| `spec/text-send-operations/README.md` | `ab94751edcd2a10c3cacafd3db5f88739084139c832afaf662c280c5a6bd3dd3` |
| `package.json` | `5034d7dcb023170d3d62d2f0c316b3cf59a54d9312fe8e641022c98023c8c8f5` |
| `package-lock.json` | `0964a85ee2281a21af2f84b08cf2fa399beddae5067529f917588c192e5078f1` |

## 本机完整日志

| 文件 | SHA-256 |
| --- | --- |
| `/tmp/steam-text-operations-release.tap` | `21cdecb8404a9c0165f30479e86c9cd0e498552b52bb4466a7502b7e60a3ead4` |
| `/tmp/steam-text-operations-regression-final.tap` | `010a375ffb730f180650948eddde56fea57f1d3c0589b7b3b96408a4aec59223` |
| `/tmp/steam-text-operations-web-release.tap` | `a9c2bc5ca8d92c9c49367d813ac134effa4b89a31b1863642a49efa00f83b1e0` |
| `/tmp/steam-text-operations-browser-release.log` | `42e0f98e0afb48a366bc00bc6124fee05c76157d7a1b9b3fc132d25f4a6e271d` |
| `/tmp/steam-text-operations-manual-final.log` | `6189f64328a9b603e13ab88f396e68212ded03167df3d9e68ebf6670c1d13b31` |
| `/tmp/steam-text-operations-outgoing-final.log` | `dae771fee7d87aba43e9916d0c01e5f74fdcc1eef31638f178e78da85bd24fbc` |
| `/tmp/steam-text-operations-image-batch-final.log` | `2b56157e6d277b685b9c93b607f8983e536217c3a10d9d6a330802bd90cc27e6` |
| `/tmp/steam-text-operations-image-recovery-final.log` | `d204c2b4e2feeb39a31b6946e158c3f0800911a267228f72a5bf83ee98867dd2` |
| `/tmp/steam-text-operations-tla-final.log` | `7e30727a173b3a1972831d2f949da8374a99c79e7f773dd7624a1f362e91f748` |
