import type publicCopy from "../en/public";

export default {
	myNotes: "我的笔记",
	rssFeed: "RSS 订阅",
	noPublishedNotes: "还没有公开的文档。",
	sharedNote: "共享文档",
	sharedViaApp: "通过 Lutra 分享",
	redirecting: "正在跳转…",
	privacy: {
		title: "隐私政策",
		updated: "Lutra · 最后更新于 2026 年",
		intro: "Lutra 是一款笔记应用。本政策说明我们收集哪些信息以及为什么收集。",
		collectTitle: "我们收集的信息",
		accountTitle: "账户信息",
		accountBody: "当你使用 Google、GitHub 或通行密钥登录时，我们会存储你的姓名、邮箱地址和账户标识符，以便将文档与你的账户关联。",
		contentTitle: "你的内容",
		contentBody: "你创建的文档、文件夹和图片会被存储，以便在你的设备之间同步。",
		usageTitle: "内容的使用方式",
		usageBody: "你的文档和图片仅用于提供同步服务。我们不会出售你的数据，也不使用第三方广告或跟踪 SDK。",
		storageTitle: "存储位置",
		storageBody: "数据存储在部署 Lutra 后端的服务器上，传输过程通过 HTTPS 加密。",
		deletionTitle: "删除账户",
		deletionBody: "你可以随时在应用的 {settingsPath} 中，或联系我们，永久删除账户及所有关联的文档、图片和文件夹。删除会立即生效且无法撤销。",
		settingsPath: "设置 → 删除账户",
		contactTitle: "联系我们",
		contactBody: "如有疑问，请发送邮件至 {email}。",
	},
} satisfies typeof publicCopy;
