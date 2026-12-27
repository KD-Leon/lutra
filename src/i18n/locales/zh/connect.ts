import type connect from "../en/connect";

export default {
	title: "允许 {client} 使用你的笔记？",
	hint: "只有在你刚刚让 AI 工具连接 Lutra 时，才点「允许」。",
	account: "账户",
	temporary: "此浏览器中的临时账户",
	noteCount: "{count} 篇笔记",
	empty: "这个账户里没有笔记。如果笔记在别的账户里，请先登录那个账户。",
	can: "它可以",
	canRead: "搜索和读取你的全部笔记",
	canCreate: "新建笔记",
	cannot: "它不能修改、删除或分享已有的笔记。",
	privacy: "它读取的笔记会发送给它所用的 AI 服务。你可以随时在设置中断开连接。",
	returnsTo: "连接会交给 {host}，而不是这台电脑上的工具。",
	allow: "允许",
	deny: "取消",
	allowed: "已允许",
	denied: "没有连接",
	close: "可以关闭这个页面，回到你的 AI 工具。",
	invalid: "这个连接链接无法使用",
	invalidHint: "链接可能不完整或已过期。请让 AI 工具重新连接 Lutra。",
	failed: "连接失败，请检查网络后重试。",
	setup: "连接",
	copyTitle: "让你的 AI 工具使用笔记",
	copyDescription: "复制下面的内容，发给你电脑上的 AI 工具。它会自己完成配置，你只需在浏览器里点「允许」。",
	copy: "复制给 AI",
	copied: "已复制",
	copyFailed: "复制失败，请选中下面的文字手动复制。",
	scope: "它可以搜索、读取和新建笔记，不能修改、删除或分享已有的笔记。它读取的笔记会发送给它所用的 AI 服务。",
	connected: "已连接的工具",
	none: "还没有连接任何工具。",
	loadFailed: "无法加载已连接的工具。",
	used: "{created} 连接 · 最近使用 {used}",
	disconnect: "断开",
	disconnected: "已断开",
	disconnectFailed: "断开失败，请重试。",
	prompt: `请帮我连接 Lutra 笔记。
MCP 地址：{url}（HTTP，名称用 lutra）

1. 判断你是哪个工具，用对应的方式添加：
   - Claude Code：claude mcp add --transport http --scope user lutra {url}
     登录：macOS 运行 script -q /dev/null claude mcp login lutra（这条命令需要交互式终端，要一直等到我点完「允许」）
     其他系统请让我自己在终端运行 claude mcp login lutra
   - Codex：codex mcp add lutra --url {url}
     如果没有自动弹出授权，再运行 codex mcp login lutra
   - 其他工具：按它自己的 MCP 配置方式添加
2. 登录前先告诉我：浏览器会打开 Lutra 页面，需要我点「允许」。
3. 告诉我是否需要重开对话，以及怎么试用。`,
} satisfies typeof connect;
