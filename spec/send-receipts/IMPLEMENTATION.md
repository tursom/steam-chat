# 图片发送凭据：实现验证

成功凭据、重启后只读查询及页面清理已实现；当前验证不代表已提交或部署。TLC 的 39 个有界场景见 [RESULTS.md](RESULTS.md)，不以协议模型代替实现测试。

## 验证结果

- TypeScript 服务端、测试及网页编译，网页资源构建通过。
- 166 项定向测试全部通过。包含磁盘不可读／不可写、owner 与权限、读取途中撤权、内容冲突、GC、真实 SIGKILL 后新 Node 进程恢复、归档失败后不重发、回显先到的 BBCode 历史身份，以及成功后迟到的查询／上传错误和进度回调。
- `image-send-recovery.cjs` 在 1440px、390px 各检查自动重载和手动 410 后恢复，共 4 个场景通过。成功历史已先加载时，凭据仍能移除未知条目和 sessionStorage 元数据；相同图片的另一个未确认任务保留未知。
- 原有多图顺序及单图发送浏览器脚本，在 1440px、390px 均通过，共 4 个回归场景。恢复不新增 Steam commit。
- `git diff --check` 通过。全部网络验证使用本地 HTTP、真实认证／会话及已安装 SteamCommunity SDK，Steam 底层网络使用测试替身，无真实联系人发送。

```sh
./node_modules/.bin/tsc -p tsconfig.json
./node_modules/.bin/tsc -p tsconfig.web.json
node scripts/build-web.cjs
STEAM_CHAT_DISABLE_AUTOSTART=1 node --test --test-reporter=tap \
  dist/test/send-receipts.test.js dist/test/send-receipt-recovery.test.js \
  dist/test/send-receipt-echo.test.js dist/test/send-operations.test.js \
  dist/test/send-operations-api.test.js dist/test/web-send-receipts.test.js \
  dist/test/web-image-paste.test.js dist/test/web-image-progress.test.js
NODE_PATH=/root/dev/claude-web/node_modules STEAM_CHAT_DISABLE_AUTOSTART=1 node test/browser/image-send-recovery.cjs
NODE_PATH=/root/dev/claude-web/node_modules STEAM_CHAT_DISABLE_AUTOSTART=1 node test/browser/image-batch-order.cjs
NODE_PATH=/root/dev/claude-web/node_modules STEAM_CHAT_DISABLE_AUTOSTART=1 node test/browser/image-send-operations.cjs
python3 spec/send-receipts/check.py
```

Playwright 使用本机已有安装，未修改项目依赖。测试没有模拟真实断电／fsync 故障或不可控的 Steam 网络。收到确认后、凭据持久化前硬崩溃仍可能未知；旧版本没有保存的关联不能自动回填。

## 输入指纹

源码或测试变化后，本记录中的实现验证需要重新核对。模型指纹独立记录在 TLC manifest 中。

| 输入 | SHA-256 |
| --- | --- |
| `src/server/send-receipts.ts` | `fb7c6b13ba8aa17037b13220b8148484ae59b76ff9d597133c2cdde2e3ccc8e6` |
| `src/server/send-operations.ts` | `78d91966fe84c1a7a00741a53986b5d52eb5e14a5323a612dc0d5af6d2ebbd3b` |
| `src/server/chat-service.ts` | `925a0dc96b7f19d3c1a758492b23cdf5b26f116ccb9987c3c1d1dcad6552151e` |
| `src/storage/history-message.ts` | `71ae15af4a23f2b95a5c4ef9633d5326a84fc2842f103248444d78a4b58f6465` |
| `web/app.ts` | `291472452b813d557e3de30d424a54337a9d6682238956ae5762f6b148b798e3` |
| `test/send-receipts.test.ts` | `9b0fbef391d1ff6a7d8ed6c5bc3cdaa9152044ab20e6f7ea9e67f176a2e8509c` |
| `test/send-receipt-recovery.test.ts` | `b480d96c26b38007b510d638e80726794033c41e633daa5b7de80802017fe251` |
| `test/send-receipt-echo.test.ts` | `cb70563cfc0e5207eb4fdd9b276a0f644e2621c19b0ba77cfec4295d6d1c2810` |
| `test/send-operations.test.ts` | `db12dede4f9c0d219210d7021e4c85c0642ffafc7b17692f1727f5d6262c5b7d` |
| `test/send-operations-api.test.ts` | `932372ec8b9e11e5e65f75d3683b2ef421eb209b326e70cb27ff0ac6248ed421` |
| `test/web-send-receipts.test.ts` | `55833f9efe5f89a0b4483d19d66938b02be89fd2c2f14632e0fe1066cd9dde34` |
| `test/web-image-paste.test.ts` | `7667d6f0feefcd56b08c4165e1d2efb56af500690095b16a3f4d7c7250d4dc40` |
| `test/web-image-progress.test.ts` | `7b637de5ab12c86309aeae95491cb2026d23d7b4e605d0a5ec38db7159e25ad7` |
| `test/browser/image-send-recovery.cjs` | `1f4f5d4336efe659bd9ade90811468e2ea18a989745f4ffafd6f310858e0b8d4` |
| `test/browser/image-batch-order.cjs` | `2b93676e8e92328596a3f317944db00d8c0a278d14935a37bf50aab35223c5a4` |
| `test/browser/image-send-operations.cjs` | `0e7f0b954daec138286a92f45365803fb29c1fe982a5ce13ca830f8643b8b8ea` |
| `docs/message-retry-design.md` | `aa3e00b17b642637bfc75f16585db2ab9a73fb5c8201b9413d8882ad013d0611` |
| `spec/send-receipts/README.md` | `9e190cf33cbaa7d452aa7e846575ada8d90f8157a09986c3fd4a9495d2e03581` |
| `package.json` | `5034d7dcb023170d3d62d2f0c316b3cf59a54d9312fe8e641022c98023c8c8f5` |
| `package-lock.json` | `0964a85ee2281a21af2f84b08cf2fa399beddae5067529f917588c192e5078f1` |

## 本机测试日志

| 文件 | SHA-256 |
| --- | --- |
| `/tmp/steam-send-receipts-final.tap` | `ad9850c03a6095ed45415273000be27fa9217393e5628e44710c4a856aeaf0bf` |
| `/tmp/steam-send-receipts-browser.log` | `d204c2b4e2feeb39a31b6946e158c3f0800911a267228f72a5bf83ee98867dd2` |
| `/tmp/steam-send-receipts-batch.log` | `2b56157e6d277b685b9c93b607f8983e536217c3a10d9d6a330802bd90cc27e6` |
| `/tmp/steam-send-receipts-single.log` | `17bb14700dab34d6e6f2a7ac64975563563cd97fa1b2a68e29b7329b9358aa2f` |
