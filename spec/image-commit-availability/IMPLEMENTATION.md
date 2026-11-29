# 图片提交 500 与资源恢复：实现验证

当前实现改善错误诊断及远端图片加载恢复，不保证消除 Steam 上游提交 500。修改尚未提交或部署。独立有界模型的 11 项检查见 [RESULTS.md](RESULTS.md)；模型不直接运行 TypeScript。

## 验证结果

- 服务端、测试、网页 TypeScript 编译及网页资源构建通过。
- **277/277 项定向与回归测试通过**，覆盖 SDK 图片适配器、图片任务／API、成功凭据和重启恢复、图片粘贴／进度、消息渲染、文字任务网页逻辑。未运行全仓测试。
- `steam-image-links.cjs` 在 1440px、390px 均通过：持续 404 每次只执行一次显式读取；资源恢复后成功显示；缓存失败不会被复用；没有消息写请求。
- `image-send-operations.cjs` 在两个宽度均通过：使用真实本地认证、HTTP、WS、双写历史与已安装 SDK，仅替换 Steam 底层网络。复现消息回显、commit 500 与图片 404；反复检查／加载以及资源随后恢复为 200，都不新增发送提交，原任务继续保持 unknown。
- 两个浏览器脚本共 **4 个视口场景通过**。渲染单元测试还覆盖旧按钮重复点击、旧图片迟到错误、失败 srcset 不复用和历史事件身份保持。
- `git diff --check` 通过。验证没有向真实联系人发送消息，没有修改生产任务或历史。

```sh
./node_modules/.bin/tsc -p tsconfig.json
./node_modules/.bin/tsc -p tsconfig.web.json
node scripts/build-web.cjs
STEAM_CHAT_DISABLE_AUTOSTART=1 node --test --test-timeout=20000 --test-reporter=tap \
  dist/test/image-upload.test.js dist/test/send-operations.test.js \
  dist/test/send-operations-api.test.js dist/test/send-receipts.test.js \
  dist/test/send-receipt-recovery.test.js dist/test/send-receipt-echo.test.js \
  dist/test/web-send-receipts.test.js dist/test/web-image-paste.test.js \
  dist/test/web-image-progress.test.js dist/test/web-message-render.test.js \
  dist/test/web-text-send-operations.test.js
NODE_PATH=/root/dev/claude-web/node_modules STEAM_CHAT_DISABLE_AUTOSTART=1 node test/browser/steam-image-links.cjs
NODE_PATH=/root/dev/claude-web/node_modules STEAM_CHAT_DISABLE_AUTOSTART=1 node test/browser/image-send-operations.cjs
python3 spec/image-commit-availability/check.py
```

## 实现边界

已知 SDK HTTP 5xx 用明确的来源与阶段描述；commit 500 显示“Steam 提交图片返回 HTTP 500，发送结果未确认，请先检查聊天记录。”`upstreamStatus` 只接受 100–599 的整数，不从自定义发送器的异常字符串猜测。日志按白名单记录任务号、阶段、次数与上游状态，不记录正文、上传 URL、Cookie、HMAC 或请求体。原有提交前安全重试、Timeout/16 与限流规则保留；提交后错误不自动重试。

图片消息回显、原图／缩略图可读取和本次 SDK 明确确认是不同证据。资源读取成功或失败都不改变发送状态；只有本次成功确认能令 unknown 成为 sent。此轮没有增加根据正文、URL 或回显自动认领发送结果的路径。

失败图片提供明确提示、“重新加载”和“打开原图”。重新加载只请求原有受认证的 `/proxy/image`，使用新的本地查询参数避开失败缓存，读取原图，不继续使用失败的缩略图 srcset。服务端仍按原 source 参数读取资源并复验访问权限。generation 约束阻止旧按钮／错误事件覆盖新尝试。没有调用创建任务、retry 或另发接口。

TLA 的 GET 批次抽象同时观察源图与缩略图；真实界面每次读取选中的资源，手动重载读取原图。条件活性要求待处理 reload 和资源持续可读，不能推导无限 404、用户不操作或外部服务持续故障时最终恢复。模型不包含并发任务、重启、缓存或浏览器事件；实现测试提供这些相关衔接的具体证据，不宣称自动 refinement。

旧任务即使已有图片消息回显，若没有 SDK 成功确认，仍可能保持 unknown。若远端资源永久不存在，本次修改不能补出该文件，也不会擅自重发原图片。

## 输入指纹

| 输入 | SHA-256 |
| --- | --- |
| `src/server/image-upload.ts` | `6c4047b47031996d8e0014f6139267a9c99d7fc754202521702ed1acd659ac1f` |
| `src/server/chat-service.ts` | `15bbe567b74c9a1d1b56529976eec038b894d1a700907acd9b7bde90d6711154` |
| `web/app.ts` | `875b57a8416f82027c41461516ed1280b862fc8305559dfc0c253af3b6be5173` |
| `web/style.css` | `6126d0c5f55a4e50604fd50fab033d7e535b37d98e8ec0bcfad001b36854b72b` |
| `test/image-upload.test.ts` | `f34b386ad9df514509987fe37546395aea9558661367281ca25a006367765534` |
| `test/web-message-render.test.ts` | `9acc3764ca4a90ab9294d6068c04206a8a65196044d5668dae1760f720dbcecb` |
| `test/browser/image-send-operations.cjs` | `f17e808b329355ae5d6149314c309f977be23ecceb3af6d6ecd4052c1f2a103d` |
| `test/browser/steam-image-links.cjs` | `d5dd1d6cb3c98f7b7cc7602e8dfe58896f368e4d4e65901eb05854764b00a469` |
| `docs/steam-image-upload-errors.md` | `33ce55973f67da3da2d23bf37c9b47d4261d35691c7ce41d0da914049cc31855` |

## 本机完整日志

| 文件 | SHA-256 |
| --- | --- |
| `/tmp/steam-image-availability-final.tap` | `d8a21528d1cfb990206f1121dcee235272838354eeff3d9ec0901ed0429711aa` |
| `/tmp/steam-image-availability-browser.log` | `c0947c8439b70a250ffe5418f4297ad9a658bacf501218566e61cb5b102059df` |
| `/tmp/steam-image-availability-send-browser.log` | `52f207c6debd750d2bd51e89dcbdee6dc36306d5ace715bd1f4c9d8fea216259` |
