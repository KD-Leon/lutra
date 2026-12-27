# BlockNote 编辑器替换技术方案

- **文档状态**：历史迁移方案。当前电脑浏览器与手机 H5 共用 `src/client/pages/note.tsx` 和网页会话，下文原生端入口、鉴权与验收项仅保留作历史记录。
- **撰写日期**：2026-12-24
- **目标版本**：`@blocknote/core@0.59.0` + `@blocknote/react@0.59.0`
- **预估工作量**：全职开发约 **4–5 人日**（含联调与视觉打磨；由 AI 执行编码更快，但需 2–3 轮真实双窗口协同验收）

---

## 1. 背景与目标

当前编辑器基于 **TipTap 2.27.2** 手工组装（`useEditor` + 自写斜杠菜单 `slash-menu.tsx` + 自写气泡格式栏 + 手写图片上传占位插件），内容结构按块组织，但缺少真正的块级操作（拖拽把手、块菜单、块转换、块级移动复制）。

本次替换的目标：

1. 换用 **BlockNote 0.59** 获得开箱即用的完整块编辑体验：左侧拖拽把手、点击把手弹块菜单、拖动块排序、斜杠插入块、选中文字浮条、表格与图片块原生交互。
2. **保持产品外围能力不丢**：Yjs 实时协同、离线编辑与重连合并、版本历史与恢复、笔记加锁与只读分享、图片上传到 R2、公开页 / RSS / OG 图、全文搜索、标题与摘要派生。
3. **保持视觉风格一致**：继续使用现有灰白纸面（`--color-paper` / `--color-card`）、细边框、12px 圆角纸面与 15px 正文排版，不让 BlockNote 默认外观显得突兀。

---

## 2. 已确认的决策与前提

| 决策项 | 结论 | 理由 |
| --- | --- | --- |
| 老笔记兼容与迁移 | **不做**。开发阶段测试笔记可清，全库统一使用新格式 | 省去老 PM JSON → BlockNote 转换器与双格式长期维护 |
| 编辑器内核 | **彻底替换**，卸载全部旧 `@tiptap/*` 直接依赖（TipTap 2），统一使用 BlockNote 引入的 TipTap 3（`^3.31.4`） | 避免两套 TipTap / ProseMirror 并存导致包体积翻倍与冲突 |
| `note.content` 存储格式 | **统一存 BlockNote schema 的 ProseMirror JSON**（`{ "type": "doc", "content": [...] }` 字符串），**不存 Block[] 数组快照** | 保证客户端保存与服务端协同落库写同一种格式，服务端 Yjs 序列化零改动（详见第 4 节） |
| Yjs 协同网络层 | **保留 `KernProvider` 不变**（WebSocket、`y-protocols`、IndexedDB 离线缓存、awareness 广播、离线队列、close 4000 重置机制） | 已核实 BlockNote 协同 `provider` 只取 `{ awareness }`，其余同步走标准 `y-prosemirror` 绑定 `Y.XmlFragment` |
| Yjs Fragment 名 | 客户端与服务端继续使用 `"default"` | 服务端 `extractContentJson` 硬编码 `doc.getXmlFragment("default")`，沿用即可零改动 |
| 菜单语言 | 接入 BlockNote 内置简体中文语言包（`zh`） | BlockNote 0.59 自带 `zh` locale，斜杠/块菜单原生中文显示，贴合界面语言 |

---

## 3. 总体架构

```
┌─────────────────────────────────────────────────────────────┐
│ 外层页面（不改）：note.tsx / mobile-note.tsx / quick-note.tsx│
│ 传入 props：noteId / shareToken / readOnly / folderId / ...   │
└──────────────────────────┬──────────────────────────────────┘
                           │
┌──────────────────────────▼──────────────────────────────────┐
│ Editor 组件（重写内部，保持 props 签名不变）                  │
│ - useCreateBlockNote({ collaboration, uploadFile, ... })      │
│ - <BlockNoteView editor={editor} /> + 自定义灰白主题覆盖      │
│ - onChange 防抖保存 → JSON.stringify(editor.prosemirrorState  │
│   .doc.toJSON()) → saveNote / sendBeacon                      │
└──────────┬───────────────────────────────┬──────────────────┘
           │ y-prosemirror（BlockNote 内置）│
           ▼                               │
   Y.Doc / XmlFragment("default")          │ editor.isEditable = !readOnly
           │                               │ saveGuardRef 门控
┌──────────▼──────────────────────────────────────────────────┐
│ KernProvider（完全不改）                                      │
│ WebSocket /api/sync + awareness + IndexedDB(y-indexeddb)      │
└──────────┬──────────────────────────────────────────────────┘
           │ y-protocols 二进制帧（与内容 schema 无关）
           ▼
┌─────────────────────────────────────────────────────────────┐
│ 服务端 Durable Object（user-notes.ts，同步转发与 XML 序列化不改）│
│ Y.Doc + applyUpdate 广播 + yNodeToTiptap → notes.content     │
└─────────────────────────────────────────────────────────────┘
```

---

## 4. 核心架构决策：`note.content` 为什么存 PM JSON 而不是 Block[]

这是本方案最关键的一条决策，直接避免了隐蔽的数据互相覆盖 bug。

### 4.1 发现的服务端机制（排查实锤）

`src/durable-objects/user-notes.ts` 中：

1. 服务端为每篇协同中的笔记维护一个 `Y.Doc`（`getYDoc`），通过 `Y.applyUpdate` 应用客户端同步过来的二进制更新，并把 `yjs_state` 二进制持久化。
2. **每 500ms 协同防抖（以及最后一个连接关闭时）**，`persistDocNow` 会调用 `extractContentJson(noteId)`：
   - 读取 `doc.getXmlFragment("default")`；
   - 通过 `yNodeToTiptap`（文件第 11–44 行）把 `Y.XmlElement` 转成 `{ type: nodeName, attrs, content }`、把 `Y.XmlText.toDelta()` 转成 `{ type: "text", text, marks }`；
   - 包装成 `{ "type": "doc", "content": [...] }` 字符串；
   - **直接 `UPDATE notes SET content = ..., title = ..., preview = ..., search_text = ...`**（带非空守卫 `isEmptyDoc`）。

`yNodeToTiptap` 本质上是 **ProseMirror XML → ProseMirror JSON** 的通用映射器：只要 `y-prosemirror` 把 PM 节点映射为同名 `Y.XmlElement`、属性放 `getAttributes()`、文本 marks 放 `XmlText` delta 属性，**无论 PM schema 是旧 TipTap 还是 BlockNote，转出来的都是合法的 PM JSON**。

### 4.2 如果存 Block[] 会发生什么

BlockNote 内部 PM 树的结构是：

```text
doc
└── blockGroup                    (同级块分组容器)
    └── blockContainer            (单个块容器，attrs 携带块 id 等)
        └── paragraph / heading / bulletListItem / checkListItem / image ...
            └── text (带 marks)
```

- 客户端 HTTP 自动保存若写 `JSON.stringify(editor.document)`（即 `Block[]` 数组）；
- 服务端 500ms 协同落库却写 `{ type: "doc", content: [blockGroup...] }`（对象）；
- **同一列两种 JSON 形态每 500ms 互相覆盖**，标题/预览/公开页会在正常与错乱之间来回跳。

### 4.3 因此采用：统一存 BlockNote schema 的 PM JSON

- **客户端保存内容**：`JSON.stringify(editor.prosemirrorState.doc.toJSON())`（已核实 `BlockNoteEditor.d.ts:437` 存在 `get prosemirrorState(): EditorState`）。
- **服务端生成内容**：`yNodeToTiptap` / `extractContentJson` / `persistDocNow` **一行代码都不用改**，天然产出的就是同一形态的 PM JSON。
- 内存与交互层需要使用 `Block[]`（如块操作、菜单项自定义）时，直接通过 `editor.document` 读写即可；**持久化层只认 PM JSON**。

---

## 5. 依赖变更清单（`package.json`）

### 5.1 新增依赖

```bash
npm install @blocknote/core@0.59.0 @blocknote/react@0.59.0
```

版本要求核对（来自 BlockNote 0.59.0 包内 `package.json`）：

- 依赖 `@tiptap/core@^3.31.4`、`@tiptap/pm@^3.31.4` 等（作为它自己的 dependency 自动安装）。
- `peerDependencies` 包含 `yjs@^13.6.33`、`y-protocols@^1.0.6`、`y-prosemirror@^1.3.7`（以及 `@y/*` 预发布 peer 声明）。
- **防坑措施 1（`yjs` 版本与唯一实例）**：当前项目 `package.json` 中 `yjs` 写的是 `^13.6.30`，若 lockfile 固定版本 `< 13.6.33`，需执行 `npm update yjs`（或改成 `^13.6.33` 以上）。
- **防坑措施 2（严禁两份 `yjs`）**：安装完成后必须执行 `npm ls yjs` 与 `npm ls y-protocols` 确认**全依赖树只有一份 `yjs` 和一份 `y-protocols`**。若 BlockNote 传递依赖带进了第二份 `yjs`，会导致协同报 "Yjs instance mismatch" 并损坏文档。如有重复，在 `package.json` 的 `overrides` 中强制固定 `yjs`、`y-protocols` 版本。
- 若 npm 因 `@y/y` rc peer 报 `ERESOLVE`，先检查为何解析到 `@y/*`（BlockNote 兼容声明包含多套 y 包 peer）；不要直接用 `--force` 忽略冲突掩盖双 yjs，优先用精确版本锁定 + `overrides` 解决。

### 5.2 移除依赖（确认无其他文件引用后）

现有直接依赖共 16 个 TipTap 2 包 + 拖拽把手包：

```text
@tiptap/core
@tiptap/extension-character-count
@tiptap/extension-collaboration
@tiptap/extension-collaboration-cursor
@tiptap/extension-highlight
@tiptap/extension-horizontal-rule
@tiptap/extension-image
@tiptap/extension-link
@tiptap/extension-placeholder
@tiptap/extension-task-item
@tiptap/extension-task-list
@tiptap/extension-underline
@tiptap/pm
@tiptap/react
@tiptap/starter-kit
@tiptap/suggestion
tiptap-extension-global-drag-handle
```

### 5.3 保留依赖

`yjs`、`y-protocols`、`y-indexeddb`（`KernProvider` 使用），`lib0`（若它是顶层依赖则保留，否则由 `y-protocols` 传递安装）。

### 5.4 旧文件清理

| 文件 | 处理 |
| --- | --- |
| `src/components/editor-extensions.tsx` | **删除**（旧 TipTap 2 扩展拼装与斜杠 suggestion，改用 BlockNote 内置斜杠菜单） |
| `src/components/slash-menu.tsx` | **删除**（仅被 `editor-extensions.tsx` 引用） |
| `src/lib/image-upload.ts` | **删除**（依赖 `@tiptap/pm/state`、`@tiptap/pm/view`），纯上传逻辑迁移至新文件 `src/lib/upload-media.ts` |

> 执行删除前先用 `grep -rn "image-upload\|editor-extensions\|slash-menu" src/` 二次确认没有其他引用方（已核查当前仅 `editor.tsx`、`editor-extensions.tsx` 引用）。

---

## 6. 模块改造详细设计

### 6.1 纯图片上传函数（新文件 `src/lib/upload-media.ts`）

**现状**：`src/lib/image-upload.ts` 导出的 `uploadFn` 是绑定 ProseMirror 事务的 `(file, view, pos) => void`，内部核心上传走 `getActiveAdapter().uploadMedia(file, dimensions)` + `adapter.getMediaUrl(mediaId)`。

**改造**：抽出纯上传函数供 BlockNote 的 `uploadFile` 回调使用：

```ts
export async function uploadImageFile(file: File): Promise<string> {
    if (!file.type.startsWith("image/")) {
        toast.error(t("errors.onlyImages"));
        throw new Error("Only images are supported");
    }
    if (file.size / 1024 / 1024 > MAX_SIZE_MB) {
        toast.error(t("errors.imageTooLarge", { max: MAX_SIZE_MB }));
        throw new Error("Image too large");
    }
    const dimensions = await getImageDimensions(file);
    // 必须走 adapter，保留 X-Session-Token / 移动端 base URL 逻辑，
    // 严禁简化为裸 fetch("/api/media")（移动端 WebView 会失败）。
    const adapter = getActiveAdapter();
    // ...完全复用原 onUpload 中 adapter / fetch 回退逻辑，最终 return url;
}
```

BlockNote 侧配置：

```ts
uploadFile: async (file: File) => uploadImageFile(file),
```

BlockNote 会在上传期间显示它自带的加载占位块，上传 resolve 后自动填入返回的图片 URL，无需自己写占位 decoration 插件。

### 6.2 标题 / 预览 / 搜索派生（`src/lib/note-preview.ts`）

这是收益最大的收口点：`src/durable-objects/user-notes.ts`（17 处调用）、`src/server/public-page.ts`（标题）、`src/server/og-image.ts` 全部通过 `deriveTitleAndPreview` / `deriveNoteFields` / `isEmptyDoc` 读取正文。**只要改这个文件，服务端列表、搜索索引、OG 图全部自动恢复正确**（导出函数名与签名保持不变）。

新 JSON 结构特点：顶层 `doc.content` 是 `blockGroup` → 内含 `blockContainer` → 内含真实内容块（如 `paragraph`、`heading`、`bulletListItem`），列表嵌套则体现在块的子 `blockGroup` 中。而 `node.text` 仍然只出现在文本叶子节点上。

改造要点：

- **文本拼接工具**（复用原有递归 `blockText` 思路）：递归拼接 `node.text`，链接等 inline 容器递归其 `node.content`。
- **块遍历规则**：递归遍历节点；遇到 `type === "blockGroup"` 或 `type === "blockContainer"` 时**不把它自身当作一个文本块**，继续向下递归其 `content`；遇到其他有内容的块节点时取其 `blockText` 作为一行文本，同时继续处理嵌套子块（如嵌套列表项中的子列表）。为免重复提取嵌套块文本，建议定义辅助函数 `collectBlockTexts(node, out)`：遇到包装容器仅向下收集子块；遇到实体块时，仅收集**该实体块自身的行内文本**（即递归它的非块级 inline 子节点，不跨进嵌套块容器），然后再对它的子块递归调用 `collectBlockTexts`。
- **标题与预览语义（2026-12-27 起更新：标题已与正文解耦）**：`title` 存放在独立的 `notes.title` 列（非编辑器模式下由独立标题输入框编辑，并通过 Yjs 文档中的 `Y.Text("title")` 实时同步与持久化），不再从正文第一行推导；正文块完全属于正文，新建空白笔记只包含一个正文段落。列表 `preview` 取正文前 6 个非空块用 `"  ·  "` 连接并截断到 160 字符（`deriveBodyPreview`）。旧笔记首次进入 Yjs 协同时，若首块一级标题（H1）的文字与 `title` 一致（或 `title` 为默认 `Untitled` 而 H1 有文字），服务端/编辑器会一次性把该 H1 迁入标题字段并从正文移除（`meta.titleMigrated` 标记保证只迁移一次）；普通正文段落永不移动或删除。公开页、RSS、OG 卡片与导出文件均使用 `notes.title` 作为标题、完整正文作为内容，不再 `skipFirst`。
- **搜索文本**（`deriveSearchText`）：继续递归收集所有 `node.text`（只需确保跳过空白无意义节点），用空格连接、`200_000` 字符截断逻辑不变。
- **`isEmptyDoc`**：当且仅当 `collectBlockTexts` 结果全为空（没有任何非空文本块）时返回 `true`。**这一点必须准确**：服务端 `persistDocNow` 依赖它防止空白协同快照覆盖掉数据库里已有的非空 `content`（见 `user-notes.ts` 第 275–278 行守卫）。

代码骨架：

```ts
const WRAPPER_TYPES = new Set(["doc", "blockGroup", "blockContainer"]);

function inlineText(node: TipTapNode): string {
    if (node.text) return node.text;
    if (!node.content) return "";
    // 只拼接 inline 子节点（text / link 等），不跨进嵌套的子块容器
    return node.content
        .filter((child) => child.type === "text" || child.type === "link" || (child.text != null))
        .map(inlineText)
        .join("");
}

function collectBlockTexts(node: TipTapNode, out: string[]): void {
    const type = node.type || "";
    if (type === "doc" || type === "blockGroup") {
        for (const child of node.content ?? []) collectBlockTexts(child, out);
        return;
    }
    if (type === "blockContainer") {
        for (const child of node.content ?? []) collectBlockTexts(child, out);
        return;
    }
    // 实体块：自身行内文本
    const own = inlineText(node).replace(/\s+/g, " ").trim();
    if (own) out.push(own);
    // 子块（嵌套列表 / 块组等）
    for (const child of node.content ?? []) {
        if (child.type === "blockGroup" || child.type === "blockContainer") collectBlockTexts(child, out);
    }
}
```

> 注：`inlineText` 中 inline 包裹节点的精确 `type`（例如链接在 PM 里是 `link` mark 还是 inline node）在联调第 1 步用真实文档 JSON 核实后对齐；包装层过滤逻辑保证不会把子块文本拼进父块。

### 6.3 公开页正文 HTML 转换（`src/server/public-page.ts`）

**现状**：`tiptapToHtml`（第 54 行起）在 215、256 行被公开页正文与嵌入卡片调用；RSS（`src/server/rss.ts`）若复用同一出口则同步受益（实施时确认 `rss.ts` 与 `og-image.ts` 的正文来源）。

**改造**：将 `tiptapToHtml` 内部改为适配 BlockNote PM JSON 的渲染器，保持纯字符串拼接 + `escapeHtml` + 现有 `safeUrl` 防 XSS（不用浏览器 DOM，兼容 Cloudflare Workers 运行时）。

渲染映射表：

| PM 节点 `type` | 输出 HTML 说明 |
| --- | --- |
| `doc` / `blockGroup` / `blockContainer` | 容器层：不输出标签，直接渲染子节点拼接 |
| `paragraph` | `<p>...</p>`（空段落输出 `<p><br></p>`） |
| `heading` | `<h{level}>...</h{level}>`（取 `attrs.level`，兜底 2，限制 1–6） |
| `bulletListItem` | 连续同类项合并为 `<ul><li>...</li>...</ul>` |
| `numberedListItem` | 连续同类项合并为 `<ol><li>...</li>...</ol>` |
| `checkListItem` | 任务列表 `<ul class="task-list">` + `<input type="checkbox" disabled>`（`props/attrs.checked` 决定是否 `checked`），取 `attrs.checked` 或实际字段名（联调时核实 `checkListItem` 在 PM JSON 中的属性名） |
| `quote` | `<blockquote>...</blockquote>` |
| `codeBlock` | `<pre><code>...</code></pre>`（内部内容全部 `escapeHtml`） |
| `divider` | `<hr>` |
| `image` | `<img src="..." alt="..." loading="lazy">`（`src` 取 `attrs.url` 或 `attrs.src`，经 `safeUrl` 校验；`caption` 包 `<figure><figcaption>`） |
| `blockTable` / 表格节点 | 按实测结构渲染 `<table><tbody><tr><td>`（联调时用真实表格 JSON 对齐行列字段） |
| 嵌套 `blockGroup` | 作为列表项的子内容渲染在 `<li>` 内部，保持层级缩进正确 |

**行内内容渲染规则**：

- `node.type === "text"`：先 `escapeHtml(node.text)`，再遍历 `node.marks` 包裹标签：
  - `bold` → `<strong>`，`italic` → `<em>`，`underline` → `<u>`，`strike` → `<s>`，`code` → `<code>`
  - 链接两种可能都兼容：mark 为 `link`（`mark.attrs.href`）或 inline 节点 `type === "link"`（`node.attrs.href`，递归渲染其 `content`）→ `<a href="${escapeHtml(safeUrl(href))}" rel="noopener nofollow">...</a>`
  - 文本颜色 / 背景色 mark 若存在：只允许白名单颜色 token 映射到固定 CSS class（**不要把任意颜色字符串直接拼进 `style`**，防止 CSS 注入），不支持的直接忽略样式保留文字。
- 对齐方式 `textAlignment`：仅白名单 `left | center | right` 映射到 class 或安全样式。

公开页 CSS：现有页面样式基于旧 HTML 标签（`p`、`h1`、`ul`、`blockquote` 等），因输出仍是标准 HTML 标签，原有样式基本直接适用；为 `ul.task-list` 和表格补充少量样式即可。

### 6.4 版本历史文本提取（`src/components/note-history.tsx`）

**现状**：第 45–60 行 `jsonToText` → `extractText(node)` 递归拼接文本（`node.content.map(...)`），输出纯文本交给 `computeDiff` 做行级 diff。对比逻辑本身不需要改。

**改造**：

- 让 `extractText` 在遇到 `blockGroup` / `blockContainer` 时返回其 `content.map(extractText).join("")`（不在容器层加换行）；
- 在实体块层末尾补 `"\n"`（使每个段落/标题/列表项各占一行，diff 更清晰）；
- 列表嵌套子块自然递归换行。
- **附带好处**：这个写法对开发期已存在的旧 PM JSON（`paragraph` 等直接位于 `doc.content` 下）同样能正确提取文本——所以**历史版本列表的旧测试快照仍然可以正常查看 diff**，只是旧快照执行「恢复」时若含非 BlockNote 节点会被新 schema 忽略。开发期建议重建测试笔记（见第 10 节回滚与清理）。

### 6.5 编辑器主体重写（`src/components/editor.tsx`）

**核心约束：保持默认导出组件 `Editor` 的 props 签名完全不变**：

```ts
{ noteId, shareToken, readOnly, folderId, saveGuardRef, compact, initialMeta, onContentReset }
```

这样以下三个调用方**零改动**：

- `src/client/pages/note.tsx`（桌面主笔记页，传 `readOnly={isViewOnly}`）
- `src/client/pages/mobile/mobile-note.tsx`（传 `compact`）
- `src/client/pages/quick-note.tsx`（快速笔记小窗，传 `compact`）

#### 6.5.1 编辑器创建与配置

使用 `@blocknote/react` 导出的 `useCreateBlockNote(options, deps)` 与 `<BlockNoteView>`：

```tsx
import "@blocknote/react/style.css";
import { BlockNoteView, useCreateBlockNote } from "@blocknote/react";
import { zh } from "@blocknote/core/locales";
```

核心 options：

```ts
const editor = useCreateBlockNote({
    dictionary: zh,                        // 原生中文斜杠/块菜单
    collaboration: {
        fragment: ydoc.getXmlFragment("default"), // 沿用 "default"
        provider: { awareness: provider.awareness }, // 类型上只需 awareness，传 provider 本身亦可
        user: { name: userName, color: userColor },
        showCursorLabels: "activity",
    },
    isEditable: !readOnly,                 // 锁定/只读/无权限分享时只读
    uploadFile: async (file) => uploadImageFile(file),
    // initialContent 不在此处盲目传入：与 collaboration 同用时需按第 6.6 节时序在空文档上 seed
}, [noteId]); // 与 ydoc / provider 生命周期一致：noteId 变化或 reset 时通过外层 key 重建
```

渲染层：

- 外层保留灰白纸面容器（现在 `note.tsx` 已负责纸面圆角卡片），编辑器容器宽度：
  - 非 `compact`：`mx-auto w-full max-w-[760px] px-6 sm:px-12 pb-24`（延续刚定下的 720–760 行长与舒适边距）；
  - `compact`：`px-4 py-3`。
- `<BlockNoteView editor={editor} theme={dark ? "dark" : "light"} />`（跟随现有 `useIsDark()`）。
- **只读切换**：用 `useEffect` 监听 `readOnly`，动态设置 `editor.isEditable = !readOnly`（同时检查 BlockNote `isEditable` 是否会阻止内置上传面板/拖拽把手触发，只读时 BlockNoteView 自带工具栏会自动隐藏）。
- 移除原有的自定义 `BubbleMenu`、斜杠菜单、`cycleFont` / `showLines` 悬浮工具（或把「字体切换」入口挪到顶栏 `⋯` 菜单，按需保留——默认建议移除悬浮小工具，让纸面更干净）。

#### 6.5.2 旧保存生命周期 → BlockNote 映射表

旧 `editor.tsx`（691 行）中以下关键行为必须完整平移到新实现（不能只留一个简单防抖）：

| 旧实现（现有逻辑） | 新 BlockNote 对应实现 | 注意事项 |
| --- | --- | --- |
| `editor.on("update")` 触发 `debouncedSave` | 用 `editor.onChange(() => ...)` 订阅（或用 `@blocknote/react` 的 `useEditorChange`） | 必须在 `useEffect` cleanup 中取消订阅（`onChange` 返回取消订阅函数） |
| `editor.getJSON()` → 字符串 | `JSON.stringify(editor.prosemirrorState.doc.toJSON())` | 严格保证存 PM JSON（第 4 节决策） |
| `deriveTitle(json)` 计算标题 | 已废弃：使用独立标题字段（`notes.title` + Yjs `Y.Text("title")`） | 标题不再从正文第一行推导 |
| `text = editor.getText().trim()` 判空 | 使用新的 `isEmptyDoc(jsonString)` 或提取文本判空 | 避免含块属性的空文档被当成非空保存 |
| `provider.whenSynced` 之后才允许首次写入保存（防止旧空文档盖服务端） | 保留：等待 `provider.persistence?.whenSynced` 与 `provider.whenSynced` 完成（非联网分享/离线模式按现有超时逻辑兜底） | 现有 `Promise.race` + 超时兜底逻辑保留 |
| `provider.reset` / close 4000 → `onContentReset` → 外层 `key={editorKey}` 重挂载 | 完全沿用：`note.tsx` 的 `editorKey` 状态与 `handleContentReset` 不变；新 `Editor` 在重挂载 effect cleanup 中销毁旧 `ydoc` / `provider` | 注意 `provider.destroy()` 要放到 `persistence.whenSynced` 后（沿用原 495 行顺序）防丢最后编辑 |
| `saveGuardRef`（历史恢复防自动覆盖） | 所有 `onChange` 保存回调、`sendBeacon` 卸载回调、防抖回调执行前先检查 `saveGuardRef?.current`，为 `true` 直接跳过 | 这是防“恢复历史后旧文档回写覆盖新版本”的核心守卫 |
| 页面隐藏 / 卸载 `sendBeacon("/api/notes", ...)` | 载荷结构不变 `{ id, title, content }`，其中 `content` 为新 PM JSON 字符串 | 保留现有 flush 逻辑（防抖 timer 立即执行 + beacon） |
| `Collaboration` 的 `history: false`（由 Yjs 管撤销） | BlockNote 协同开启时由其内部 `y-prosemirror` 插件接管撤销栈 | 验证 Ctrl/Cmd+Z 在协同下正常撤销本地输入而不回滚远端内容 |

### 6.6 协同初始化与 Seed（初始内容灌入）时序

这是**本次迁移最容易产生线上数据问题的环节**，必须严格遵守以下状态机。

#### 风险：多端同时灌入 `initialContent` 导致内容翻倍

Yjs 协同的本质是合并 XML 节点。如果多个客户端同时打开一篇数据库里有内容、但协同服务端还没有 `yjs_state` 的新笔记（或刚 `resetNoteSync` 清空协同状态后的笔记），**所有客户端同时把 `note.content` 当 `initialContent` 插入空 fragment**，结果每段文字都会出现 N 份。

BlockNote 0.59 内部协同扩展包含 `yForkDoc`（`fork` / `replaceSnapshot`）机制，实施时需先实测它对「非空数据库内容 + 空协同 fragment」的默认行为。

#### 推荐初始化流程（保守、可验证）

```text
挂载 Editor
  │
  ├─ 创建新 Y.Doc() 与 KernProvider（含 IndexedDB 离线持久化）
  │
  ├─ 挂载 BlockNote（绑定 collaboration.fragment + provider.awareness，暂不灌入 initialContent）
  │
  ▼
等待初始数据就绪（provider.whenSynced 或本地 IndexedDB 同步完成 + 超时兜底）
  │
  ├─ 若 fragment.toArray().length > 0（服务端或本地缓存已有协同内容）
  │     → 什么也不做！y-prosemirror 已经把内容渲染进编辑器（严禁再塞 initialContent）
  │
  └─ 若 fragment 仍为空 且 note.content（或 latest content）非空
        → 执行一次原子 seed：将 note.content 解析为 PM doc，插入 fragment
          仅在「尚无其他协作者 presence」且使用单个本地事务完成
```

**额外防重保险**：

1. 用确定性块 id（例如基于 `noteId` 生成的固定前缀 + 块序号）填充块 `id` 属性，降低并发 seed 冲突时的破坏面。
2. 种子写入标记：本地记录一次 `seededRef`，并在挂载完成前用 ref 门控 `onChange` 保存（seed 触发的首次 `onChange` 走正常保存即可，它会立刻把协同内容落库）。
3. 历史恢复：服务端恢复正文和评论，重置协同状态并关闭 socket（code 4000）。客户端收到 4000 设置 `provider.reset = true` 并调 `onContentReset()` → `note.tsx` 重挂载 Editor → 新 `Y.Doc` 为空 → 从**数据库最新 `note.content`**（已是目标分支/目标版本内容）执行上述 seed。由于触发重置的 HTTP 请求是由本端发起、其他端收到 4000 后重连拉取服务端状态，需在联调时重点验证「多窗口同时在线执行分支切换」不会双份 seed。**若实测发现并发 seed 风险，兜底方案是在 Durable Object 服务端收到 4000 重置逻辑后，直接在服务端用种子 PM JSON 构建新 Y.Doc 并存入 `yjs_state`（服务端 seed 只有一处，天然单点幂等）**——这是比客户端 seed 更干净的做法，可作为实施时的优先备选。

---

## 7. 视觉统一方案（保持现有灰白纸感）

### 7.1 引入样式文件

在编辑器组件或入口引入官方样式（已核实包 exports 路径存在）：

```ts
import "@blocknote/react/style.css";
```

### 7.2 CSS 变量映射（已核实的 BlockNote 变量名）

新建 `src/styles/blocknote-overrides.css` 并在 `globals.css` 末尾 `@import`（确保层叠顺序在官方样式之后），或在全局 `@theme` 外编写普通 CSS：

| BlockNote 变量（已核实存在于官方 `style.css`） | 映射到项目值 |
| --- | --- |
| `--bn-editor-font-family` | `var(--font-sans)`（跟随项目字体栈，中文无衬线） |
| `--bn-editor-color` | `var(--color-ink)` |
| `--bn-editor-placeholder-color` | `color-mix(in srgb, var(--color-ink-muted) 50%, transparent)` |
| `--bn-background-color-editor` | `transparent`（透出外层纸面 `--color-card`） |
| `--bn-background-color-menu` | `var(--color-card)` |
| `--bn-border-color` | `var(--color-border-warm)` |
| `--bn-border-color-strong` | `var(--color-border-warm)` |
| `--bn-accent-color` | `var(--color-accent)` |
| `--bn-action-toolbar-radius` / `--bn-combobox-radius` | `8px`（小圆角，与项目一致） |
| `--bn-action-toolbar-background` | `var(--color-card)` |

同时对具体容器类补充少量覆盖（类名在联调时按 BlockNote 0.59 DOM 核对）：

- 菜单容器（`.bn-menu` / 斜杠菜单 / 块菜单）：`border: 1px solid var(--color-border-warm)`、`border-radius: 10px`、`box-shadow: var(--shadow-floating)`、内边距 `4px`。
- 菜单项字号 `13px`、行内图标颜色 `var(--color-ink-muted)`、hover 背景 `var(--color-sidebar-active)`。
- 拖拽把手与侧边 `+` 按钮颜色 `var(--color-ink-muted)`，hover 背景 `var(--color-sidebar-active)`。
- **正文排版延续第 4 次调整的标准**（覆盖之前调好的正文大小）：
  - `.bn-editor .bn-block-content` 或段落块内文本：`font-size: 0.9375rem`（15px）、`line-height: 1.75`；
  - 标题字号对齐 `26px / 22px / 18px`（H1 / H2 / H3），字重 650 / 600，字距 `-0.02em`；
  - 代码块背景 `var(--color-paper)`、细边框 `var(--color-border-warm)`、圆角 8px。
- `.dark` 模式下这些变量同样通过 `var(--color-*)` 自动映射（因为项目全局变量已在 `.dark` 下切换），额外把 `<BlockNoteView theme={dark ? "dark" : "light"}>` 的 `theme` 与 `useIsDark()` 绑定即可。

---

## 8. 明确不需要改动的部分（范围边界）

以下内容经核实**保持原样**，本次不动：

1. **数据库 schema**：`notes.content` 列类型不变（仍是 TEXT 字符串）；`yjs_state` 二进制列不变；不新增列、不写迁移脚本。
2. **`src/lib/yjs-provider.ts`**：`KernProvider` 全部代码不改。
3. **WebSocket 同步端点**：`/api/sync` 路由与 Yjs 二进制帧解析、`MSG_SYNC` / `MSG_AWARENESS` 转发逻辑不变（二进制 CRDT 同步与上层 JSON schema 无关）。
4. **服务端 XML → JSON 序列化**：`user-notes.ts` 中的 `yNodeToTiptap`、`extractContentJson`（fragment 名 `"default"`）、`persistDocNow` 的非空守卫逻辑本身不改（只要求 `isEmptyDoc` 在 `note-preview.ts` 中对新结构返回正确结果）。
5. **外层页面布局**：`note.tsx` 的纸面圆角与顶栏、`mobile-note.tsx`、`quick-note.tsx` 页面骨架不改（只通过原有 `readOnly` / `compact` / `saveGuardRef` / `key` 与 Editor 交互）。

> **一个实施时需要回归检查的细节**：`user-notes.ts` 中若存在按文本行 `applyPatch`（`src/lib/diff.ts`）合并版本内容的路径（例如版本 restore 的 patch 计算），因为 `diff.ts` 是按 pretty-print JSON 行做 LCS diff/patch，任何 JSON 格式都天然兼容，不需要改。

---

## 9. 测试与验收计划

### 9.1 单元测试（新增 `src/lib/note-preview.test.ts` 等）

项目当前没有配置测试 runner（`package.json` 无 `test` 脚本）。实施时可选：

- 用 Node 22+ 内置 `node --test`（通过 `tsx` / 直接编译运行）写一个轻量脚本测试纯函数（不引入新的大型测试依赖）；
- 或临时用 Vite 的 SSR `ssrLoadModule` 执行验证脚本（验证完可保留为 `scripts/verify-note-format.ts` 手动脚本）。

必测用例：

1. 空文档（`doc` 下空 `paragraph`）→ `preview === ""`、`isEmptyDoc === true`；`title` 来自独立标题列（空白时列值为 `Untitled`，输入框显示为空）。
2. 含 `blockGroup` / `blockContainer` 嵌套的文档：预览取正文前 6 个非空块且用 `"  ·  "` 连接，长预览截断 160 字符。
3. 粗体/斜体/链接文字在 `blockText` 中正确拼接，链接文字不丢失。
4. 嵌套列表项（父项带 `blockGroup` 子项）提取时不重复拼接、不串行。
5. `blockNoteToHtml`（公开页转换函数）：脚本 URL（`javascript:alert(1)`）被 `safeUrl` 拒绝；HTML 标签字符被转义；列表/代码块/任务项/图片/表格输出合法标签。
6. **模拟服务端 `yNodeToTiptap` 往返一致性**：构造一段 BlockNote 块 JSON → 转 `Y.XmlElement`（或对比真实协同产生的 PM JSON 与 `yNodeToTiptap` 产物）→ 确认客户端保存的 JSON 与服务端协同生成的 JSON 解析后等价（这是防止“两种格式互相覆盖”的针对性测试）。

### 9.2 协同与功能手动验收清单（真开两个浏览器窗口）

- [ ] **实时并发输入**：窗口 A 与窗口 B 打开同一篇笔记，各自不同位置连续打字，文字互不覆盖、无重复块；双方能看到对方的光标/用户名标签（`showCursorLabels`）。
- [ ] **拖拽块与块菜单**：拖动一个段落块到列表上方/下方，B 端顺序同步；点击把手转换成 H1 / 引用 / 代码块、复制块、删除块均同步。
- [ ] **断网队列合并**：窗口 A 断网输入若干行，窗口 B 在线输入另外若干行；A 恢复网络重连后，两边内容合并完整，无丢失、无整篇回滚。
- [ ] **离线冷启动**：断网刷新页面（验证 IndexedDB 本地缓存），本地内容仍在；重连后与服务端合并。
- [ ] **新笔记首次创建**：从未打开过的全新笔记在两窗口先后打开，正文不会重复 seed。
- [ ] **数据库已有内容但协同为空时的首次打开**：手动把开发库某行 `yjs_state` 置 NULL 模拟 reset，打开后内容完整且只出现一份。
- [ ] **历史版本查看与恢复**：版本列表纯文本 diff 正常显示差异；恢复历史版本后编辑器显示恢复内容，且不会在一两秒后被防抖保存改回恢复前的版本（验证 `saveGuardRef` 与 `key` 重挂载）。
- [ ] **加锁与解锁**：给笔记加锁（密码/Passkey 流程不变），锁定后编辑器只读；解锁后恢复可编辑。
- [ ] **分享链接只读与可编辑**：访客无权限时 `readOnly` 生效；允许编辑时访客可改且 Owner 端实时可见。
- [ ] **图片上传**：选择图片、粘贴图片、拖拽图片三种方式均上传到 R2 并显示正确 URL（重点在移动端或 WebView 模式下验证 adapter 鉴权头）。
- [ ] **公开页 / RSS**：发布公开笔记后，公开网页正文、标题、列表、代码块、图片、链接渲染正确，样式正常，无 XSS。
- [ ] **快速笔记与移动端**：`quick-note.tsx`（compact 模式）与移动端页面输入、保存、返回列表后标题/摘要正常刷新。
- [ ] **撤销/重做**：Ctrl/Cmd+Z 只撤销本地输入，不误删远端协作者刚写入的内容。
- [ ] **构建与依赖唯一性**：`npm run typecheck`、`npm run build` 通过；`npm ls yjs` 仅一个版本；对比构建产物体积变化。

---

## 10. 开发数据清理与回滚方案

### 开发数据说明（无需正式迁移）

因为不做老数据兼容，开发库中已有的测试笔记和测试历史快照仍存着旧 TipTap 2 JSON（不含 `blockGroup`）：

- 打开这类旧笔记时，`seed` 灌给 BlockNote 的 PM JSON 含非 BlockNote schema 节点 → BlockNote 的 schema 会把不认识的节点忽略或丢弃（通常保留纯文本段落，但行为不稳定）。
- **最干净做法（推荐）**：在切换上线后，删除开发数据库中的测试笔记记录（或通过现有回收站删除几篇测试笔记，再手动清理测试行）并重建测试数据。操作前先备份开发数据库（`.wrangler-state` 本地持久化目录或线上 D1/DO 数据），**任何删除操作都先跟你确认后执行，不擅自清库**。
- 如果不清理，也建议 seed 时加一个极轻量转换兜底：把 `doc.content` 下没有 `blockContainer` 包裹的裸块（如 `paragraph`）包一层 `blockContainer`——约 15 行代码，能让开发期旧测试笔记文本也顺利显示，避免打开旧测试页白屏。这个兜底成本极低，建议顺手加上。

### 回滚方案

1. 在独立分支（如 `feat/blocknote-editor`）上开发，不在 `main` 上直接改。
2. 不动数据库表结构、不动 `/api/sync` 协议，因此回滚只需切回原分支代码（由于协同 `yjs_state` 中存的是 BlockNote 的 PM 节点，回滚到旧 TipTap 2 编辑器后旧编辑器解析该 `yjs_state` 会不兼容——**回滚前提是开发数据可清**：回滚代码的同时清理对应的开发测试笔记即可，零外部用户影响）。

---

## 11. 实施步骤与工作量汇总

按 5 个可独立验证的里程碑推进（全程在独立 git 分支上进行）：

| 里程碑 | 内容 | 完成标志 | 人类全职估算 |
| --- | --- | --- | --- |
| **M1：依赖与数据读取层** | 安装 BlockNote、对齐 `yjs` 唯一版本；写 `note-preview.ts` 新解析 + `public-page.ts` HTML 转换 + `note-history.tsx` 文本提取；跑格式单测 | 单测通过；旧编辑器代码可暂时保留至 M2 一起替换 | **0.5–1 人日** |
| **M2：编辑器与协同替换** | 重写 `editor.tsx`（`useCreateBlockNote` + `<BlockNoteView>` + `KernProvider` 对接）；保留防抖保存、`whenSynced` 门控、`saveGuardRef`、`sendBeacon`、4000 reset 重挂载；删除旧 `editor-extensions.tsx`、`slash-menu.tsx`；移除全部旧 `@tiptap/*` 依赖 | `npm run typecheck` 与 `npm run build` 通过；基本打开/输入/保存可用 | **1–1.5 人日** |
| **M3：Seed 时序与上传/只读** | 实现第 6.6 节协同初始化状态机（必要时改为服务端单点 seed）；抽离 `uploadImageFile` 接 `uploadFile`；验证只读/加锁/compact 模式 | 新建笔记不重复 seed；图片上传 R2 成功；只读不可编辑 | **0.5–1 人日** |
| **M4：双窗口协同与外围回归** | 按第 9.2 节清单逐项实测协同、离线、历史恢复、公开页 | 全部勾通过；发现的问题修复完毕 | **1–1.5 人日** |
| **M5：视觉统一** | 编写 `blocknote-overrides.css` 覆盖菜单/把手/浮条变量与排版字号；深色模式检查；中文 locale 核对 | 内置菜单与工具栏和现有灰白细边框风一致 | **0.5–1 人日** |

**合计：约 4.5–6 人日（人类全职口径）**。相比最初估算减少的部分主要来自：`note.content` 存 PM JSON 使服务端 XML 序列化零改动、复用 `KernProvider` 不改网络协议、内置中文 locale 和 `uploadFile` 省去自写插件。

---

## 12. 开工前需要你拍板的 3 个小问题

1. **开发库现有测试笔记怎么处理**：建议在切换后直接清掉重建（最干净）；若你想保留其中某几篇，我就顺手加第 10 节提到的「裸块自动包一层容器」轻量兼容兜底。
2. **旧的悬浮小工具（切换字体 Aa、横线纸纹开关）**：BlockNote 有自己的块菜单和格式浮条，建议删掉旧的左上角悬浮小工具；「横线纸纹（ruled lines）」如果你还在用，可以挪到笔记右上角 `⋯` 菜单里保留。
3. **分支开发方式**：我直接在 `feat/blocknote-editor` 分支上按 M1 → M5 推进，每完成一个里程碑跑一次构建并向你同步进度，M4 时请你帮忙在真实浏览器里开两个窗口一起过一遍协同清单。确认后我就建分支开工。

---

## 13. 实施记录与方案修订（2026-12-24 实施完成后追加）

本次已在 `feat/blocknote-editor` 分支完成代码实施，以下是实施中发现并解决的关键差异（原方案第 5–7 节以此为准）：

1. **UI 包拆分为 `@blocknote/mantine`**：`@blocknote/react@0.59.0` 只导出 `BlockNoteViewRaw`；默认带完整工具栏 UI 的 `BlockNoteView` 在 `@blocknote/mantine` 中。
   - 安装版本组合：`@blocknote/mantine@0.59.0` + `@mantine/core@8.3.11` + `@mantine/hooks@8.3.11`（注意：npm 默认会选 Mantine `9.9.1` 要求 React ≥19.2，与本项目 React `19.1.5` 冲突，因此必须锁定 Mantine 8）。
   - CSS 只需引入 `@blocknote/mantine/style.css`（链式包含 Mantine 与 BlockNote 全部样式）。
2. **协同必须使用 `@blocknote/core/yjs` 的 `withCollaboration`，不能用 `options.collaboration`**
   - BlockNote 0.59 主入口的 `collaboration` 选项默认走新版 `@y/*` 协同扩展（依赖可选 peer `@y/y`（14.0 RC）与 `@y/prosemirror`，未安装时 Vite 会替换为 `throw` 的占位 shim，导致协同静默失效）。
   - 已改用 `import { withCollaboration } from "@blocknote/core/yjs"`，它底层基于项目现有的 `yjs@13.6.33` 和 `y-prosemirror@1.3.7`（已验证全依赖树 `yjs` 与 `y-prosemirror` 均只有一份）。
3. **协同下的 Seed 必须写入 `Y.XmlFragment`，不能调 `replaceBlocks` 或直接 dispatch PM 事务**
   - 实测在协同已挂载的编辑器上调用 `editor.replaceBlocks` 或 `view.dispatch` 修改文档，**会被协同 hydration 冲掉，且外部 `XmlFragment` 长度为 0**（内容写不进去）。
   - 正确做法：`_prosemirrorJSONToBlocks(editor, normalizedDoc)` 把存储的 PM JSON 转为块，再用 **`blocksToYXmlFragment(editor, blocks, ydoc.getXmlFragment("default"))`** 写入 Yjs fragment，由 `ySync` 插件自动渲染进编辑器并广播给协作者。
   - Seed 时序仍保留原方案第 6.6 节的「`yjs_initialized_at` 为空立即 seed、否则等 `provider.whenSynced`（最多 3s）后 fragment 仍为空才 seed」策略，避免多端 CRDT 双份插入。
4. **远端事务判断已验证有效**：`editor.onChange((ed, ctx) => ..., true)` 的 `ctx.tr.getMeta(ySyncPluginKey)?.isChangeOrigin`（`ySyncPluginKey` 从顶层 `y-prosemirror` 导入）在远端协同更新时返回 `true`。已在真实浏览器端到端测试中验证「远端 Yjs 更新不会触发本地 HTTP `saveNote`」。
5. **额外补齐的服务端格式读取方**：除方案列出的文件外，发现并改造了 `src/server/rss.ts`（原自带一套 HTML 转换器）与 `src/server/og-image.ts`（原直接取 `doc.content[0]`）。已抽出共享纯函数模块 `src/lib/content-html.ts`（公开页与 RSS 共用，含 XSS 白名单与图片 token 脱敏改写）供两处调用；`og-image.ts` 与 `note-history.tsx` 统一使用 `note-preview.ts` 的解析结果。
6. **产物体积实测**：旧编辑器 chunk 约 520 KB（gzip 164 KB），BlockNote 编辑器 chunk 约 **364 KB（gzip 109 KB）**，反而更小。
7. **已完成的真实浏览器自动化验证**：
   - 双客户端 Y.Doc 中继同步测试：块替换与文字插入实时同步到对端、写入 `XmlFragment("default")`。
   - 正式 `Editor` 组件端到端测试（mock adapter + 真实 Providers + `KernProvider`）：Seed 进 DOM、本地编辑 500ms 防抖保存 PM JSON 与派生标题、远端更新不触发本地 HTTP 保存、只读 `contenteditable=false`，零 console 报错。
   - 服务端读取层单元断言：客户端保存 JSON 与服务端模拟 XML 序列化后 JSON 的 HTML 渲染结果完全一致，XSS 用例全部拦截。

**仍需用户真实浏览器最终验收项**：登录账号下的真实 WebSocket 双窗口协同、断网重连合并、图片上传 R2、历史版本恢复（`saveGuardRef`）端到端流程。
