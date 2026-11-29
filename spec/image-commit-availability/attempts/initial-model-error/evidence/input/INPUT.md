# 本轮协议输入

真实现象：beginPUT 后跨 commit，Steam 聊天出现 image echo，但提交 HTTP 500；
源图与缩略图 GET 404。SDK 无成功 Ack，operation 保持 unknown 且不重试是正确行为。

修复范围：诊断明确 Steam 提交 500；失败图片“重新加载”仅 GET 资源，不能重发，
不能把聊天 echo 或资源 200 替代明确 SDK Ack。跨 commit 错误后 unknown 永不自动
retry；所有加载结果不改变发送状态；明确 Ack 可 sent，后续 404 不撤销 sent。
资源允许从 404 恢复 200。explicit resend 不在本小模型，不宣称解决上游 500。

交付范围仅 spec/image-commit-availability/，不改其他文件，不 commit，不运行
fullsuite 或 design_review。独立 TLA 模型不读取 TS。必须实跑 TLC，并严格检查正向
安全、有条件加载活性、真实失败及恢复 witness、五种 badvariants 的指定性质反例。
