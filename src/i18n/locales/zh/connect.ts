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
	cannot: "它不能删除或分享笔记。",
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
	copyTitle: "让 AI 自己配置",
	copyDescription: "复制一段说明发给你的 AI 工具，它会帮你添加 Lutra。",
	copy: "复制给 AI",
	copied: "已复制",
	copyFailed: "复制失败，请选中文字手动复制。",
	scope: "已连接的工具可以搜索、读取和新建笔记。只有开启「修改」的工具能改动已有笔记，每次修改前都会在版本历史里留下备份。它们读取的笔记会发送给各自所用的 AI 服务。",
	connected: "已连接的工具",
	none: "还没有连接任何工具。在浏览器里点「允许」后，工具会出现在这里。",
	loadFailed: "无法加载已连接的工具。",
	used: "{created} 连接 · 最近使用 {used}",
	disconnect: "断开",
	disconnected: "已断开",
	disconnectFailed: "断开失败，请重试。",
	canEdit: "修改已有笔记",
	canEditHint: "每次修改前，都会在笔记的版本历史里留下备份。",
	palette: "连接 AI 工具",
	addressHint: "把这个 MCP 地址添加到你的 AI 工具，然后在打开的 Lutra 页面点「允许」。",
	copyAddress: "复制地址",
	localHint: "这个地址只能给这台电脑上的 AI 工具使用。ChatGPT 等云端服务需要公网 HTTPS 地址。",
	client: "AI 工具",
	other: "其他",
	copySetup: "复制配置",
	openCursor: "在 Cursor 中打开",
	clients: {
		claude: "在终端运行这两条命令。如果没有 login 命令，就在 Claude Code 里打开 /mcp，为 lutra 授权。",
		codex: "在终端运行这条命令。如果没有弹出授权页，再运行 codex mcp login lutra。",
		cursor: "在 Cursor 中打开，或把这段配置粘贴到 mcp.json，再到 Cursor 的 MCP 设置里登录。",
		other: "把这段配置粘贴到工具的 MCP 设置里，或直接把上面的地址添加为远程 HTTP 服务器。",
	},
	editShort: "修改",
	editFor: "允许 {client} 修改笔记",
	editOn: "已允许修改。如果工具没有识别到，请重新连接一次。",
	editOff: "已关闭修改权限",
	editFailed: "无法更改权限，请重试。",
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
