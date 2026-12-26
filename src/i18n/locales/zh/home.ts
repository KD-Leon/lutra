import type home from "../en/home";

export default {
	fileCount: {
		one: "{count} 个文件",
		other: "{count} 个文件",
	},
	newNote: "新建文档",
	editFolderName: "编辑文件夹名称",
	descriptionPlaceholder: "添加描述…",
	recentlyAccessed: "最近访问",
	recentlyModified: "最近修改",
	clearHistory: "清除记录",
	confirmClear: "清除此设备上的访问记录？文档会保留。",
	noVisits: "在此设备上打开的文档会显示在这里。",
	noShares: "通过链接或邮箱共享的文档会显示在这里。",
	noPublications: "发布到公开主页的文档会显示在这里。",
	manageAccess: "管理共享",
	managePublication: "管理发布",
	sharedCount: { one: "已共享给 {count} 人", other: "已共享给 {count} 人" },
	draftTitle: "草稿标题为《{title}》",
	openedAt: "访问于 {date}",
	publishedAt: "发布于 {date}",
	sharedAt: "共享于 {date}",
	loadFailed: "无法加载列表，请重试。",
	dateCreated: "创建日期",
	folderEmpty: "此文件夹为空",
	noNotesYet: "还没有文档",
	pressNBefore: "按",
	pressNAfter: "创建第一篇文档。",
	timeAgo: {
		justNow: "刚刚",
		minutes: "{count} 分钟",
		hours: "{count} 小时",
		days: "{count} 天",
	},
	mobile: {
		noteCount: {
			one: "{count} 篇文档",
			other: "{count} 篇文档",
		},
	},
} satisfies typeof home;
