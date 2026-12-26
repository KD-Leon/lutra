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
		notes: "文档",
		noteCount: {
			one: "{count} 篇文档",
			other: "{count} 篇文档",
		},
		all: "全部",
		newFolder: "新建文件夹",
		nothingHereYet: "这里还没有内容",
		tapToCreateBefore: "点击",
		tapToCreateAfter: "按钮写下第一篇文档。",
		noAdditionalText: "没有更多正文",
		newNote: "新建文档",
		searchPlaceholder: "搜索文档",
		clear: "清除",
		searchHint: "搜索你的全部文档。",
		searching: "搜索中…",
		noMatches: "没有找到“{query}”。",
	},
} satisfies typeof home;
