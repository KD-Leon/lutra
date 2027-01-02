import type shortcuts from "../en/shortcuts";

export default {
	title: "键盘快捷键",
	toggleHintBefore: "按",
	toggleHintAfter: "切换显示",
	global: {
		title: "全局",
		commandPalette: "命令面板",
		toggleDarkMode: "切换深色模式",
		toggleSidebar: "切换侧边栏",
		showShortcuts: "显示键盘快捷键",
	},
	home: {
		title: "主页 / 文档列表",
		newNote: "新建文档",
		selectNext: "选择下一篇文档",
		selectPrevious: "选择上一篇文档",
		openSelected: "打开所选文档",
		deleteSelected: "删除所选文档",
		focusSearch: "聚焦搜索",
		cycleSort: "切换排序方式",
		newFolder: "新建文件夹",
		goAllNotes: "前往所有文档",
	},
	editor: {
		title: "编辑器",
		backToNotes: "返回文档列表",
		saveNote: "保存文档",
		replace: "查找与替换",
		moveBlocks: "上移或下移选中的块",
		slashCommands: "斜杠命令（编辑器内）",
	},
	formatting: {
		title: "编辑器格式",
		bold: "粗体",
		italic: "斜体",
		underline: "下划线",
		strikethrough: "删除线",
		code: "代码",
	},
} satisfies typeof shortcuts;
