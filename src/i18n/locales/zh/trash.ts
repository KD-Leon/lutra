import type trash from "../en/trash";

export default {
	title: "回收站",
	selectAll: "全选",
	select: "选择《{title}》",
	restoreSelected: "恢复所选（{count}）",
	restored: "已恢复 {count} 篇文档",
	daysLeft: "剩余 {days} 天",
	soon: "即将永久删除",
	count: {
		one: "回收站中有 {count} 篇文档",
		other: "回收站中有 {count} 篇文档",
	},
	emptyTrash: "清空回收站",
	confirmEmpty: "永久删除回收站中的所有文档？",
	confirmDelete: "永久删除《{title}》？此操作无法撤销。",
	empty: "清空",
	emptyTitle: "回收站为空",
	deletedNotesHere: "已删除的文档会显示在这里。",
	deletedAt: "已删除 · {date}",
	restore: "恢复",
	deleteForever: "永久删除",
	back: "返回",
	retention: "回收站中的文档会在 {days} 天后永久删除。",
} satisfies typeof trash;
