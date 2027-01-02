# Lutra 编辑器

在「页面样式」中选择字体、行距或专注写作。行距按文档保存在本机。按 Esc 或点右上角按钮退出专注写作。同一标签页重新打开自己的笔记时，会按上次的滚动距离恢复位置。评论定位和变更提示优先。

- 在空段输入 / 或 ／，再输入中文、拼音或常用首字母。例如 bt 查标题，bg 查表格。输入法选词时，页面快捷键让位给输入法。
- 用 Cmd/Ctrl + F 查找正文，用 Cmd/Ctrl + Option/Alt + F 展开替换。Enter 和 Shift + Enter 切换匹配项。选中文字后打开，可限定选区。大小写可选，按字面匹配，不跨段落或图片。替换继承首字样式，全部替换可一次撤销。只读模式不能替换。
- 选中文字可查看选区与全文字数。Cmd/Ctrl + Shift + ↑ 或 ↓ 移动选中的块。
- 在空段落中粘贴纯文本表格，使用制表符分列、换行分行。支持 2–200 行、2–32 列，最多 100,000 个 UTF-16 单元。含双引号、列数不一致或有 HTML 时沿用原粘贴逻辑。
- 粘贴或拖入图片后遇到网络或服务端临时错误，可在提示中重试。重试仅对当前仍存在的空图片块有效，刷新后需重新选择文件。

- 表格可横向滚动。光标在最后一个单元格时，按 Tab 新增一行并进入首格。
- 代码块左侧可折叠、搜索语言，右侧可切换换行、放大查看和复制原文。放大后可显示行号。折叠与换行只影响当前视图。选中多行后用 Tab 缩进、Shift + Tab 反向缩进。在空的纯文本代码块粘贴时，支持读取 VS Code 剪贴板中标注的语言。

## 文档列表

最近访问按本地日期分组。收藏可在列表和封面网格间切换，拖动列表行或选择「自定义排序」后用上下按钮调整。视图和顺序按账号和空间保存在当前浏览器。新增收藏记录收藏时间，旧收藏按修改时间排在其后。回收站支持多选恢复，剩余天数按服务器返回的清理时间计算，包含旧文档保护期。

## English

Recent notes are grouped by local date. In Favorites, switch between list and grid, drag rows or use the arrows in Custom order. View and order preferences are local to this browser, account and space. Older favorites without a timestamp follow new favorites in modification order. Trash supports bulk restore and shows time left until automatic deletion, including the grace period for older notes.

Tables scroll horizontally. Press Tab in the last cell to append a row and move to its first cell. Code blocks support language search, folding, wrapping, copying and an expanded reader with optional line numbers. Folding and wrapping are local view settings. Use Tab or Shift + Tab to indent or outdent selected lines. Empty plain-text code blocks recognize supported language metadata from VS Code.

Page style includes line spacing and focus mode. Exit with Escape or the top-right button. Find body text with Cmd/Ctrl + F, or add Option/Alt for replacement. Use Enter and Shift + Enter to navigate. Select text before opening Find to restrict scope. Replace all is one undo step. Use Cmd/Ctrl + Shift + Up/Down to move selected blocks. Paste rectangular tab-separated text into an empty paragraph to create a table. Retry a failed image upload from the notification before leaving the note.

## 输入法回归

使用临时 HOME、空数据目录和独立的本地前后端。确保 Playwright 可由 Node 解析，并安装 Chrome。运行 `node scripts/check-editor.mjs http://localhost:19794`。脚本以全新浏览器上下文创建访客笔记，覆盖组合键、保存、重载、两个窗口同时修改标题及撤销重做。仅传入隔离测试实例的本机地址。Chrome DevTools 输入模拟无法覆盖系统候选窗口、移动键盘或异常退出时的本地缓存行为。
