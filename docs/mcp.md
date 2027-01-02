# Lutra MCP

公开接入指南位于 `/agents`，机器可读说明位于 `/skill.md`。在「设置 → AI 工具」复制当前实例的 MCP 地址，使用支持 Streamable HTTP 和 OAuth 的客户端连接。浏览器里确认账号、工具名称和访问范围。远程服务需要能访问该地址。

分域部署时，将前端构建参数 `VITE_WEB_URL` 设为服务端 `PUBLIC_URL` 对应的站点源，并在该域名转发 `/mcp`、`/oauth/*` 和 `/.well-known/*`。指南优先使用这个地址，未配置时依次使用 API 地址和当前站点。

## 权限与记录

- 新授权默认读取全部笔记并允许新建笔记。关闭所有写入开关即为只读。修改已有笔记、创建文件夹、上传图片、管理公开链接需要分别开启。旧连接保留原有的新建和修改权限，新增权限默认关闭。
- 选择单个文件夹后，只能读写其中的笔记。新笔记自动归入该文件夹，无法移出或创建其他文件夹。文件夹失效时拒绝访问。变更范围需断开并重新授权。
- 设置页可以独立修改各项写入权限。下一次调用即生效，客户端可能需要刷新工具列表。断开后令牌失效。
- 每个连接保留最近 10 次已授权工具调用的名称、时间与成功状态。成功编辑时还会保存目标文档 ID，点击可在版本历史中预览并确认恢复。记录不包含正文、其他参数及返回内容，也不包含被拒绝的工具名。刷新设置页可查看。

## 工具

| 工具 | 使用方法 |
| --- | --- |
| list_folders | 查看可访问的文件夹和笔记数 |
| list_notes | 按更新时间和 ID 倒序，默认 10 条，最多 20 条。下一次传相同 folder 和上次的 next_cursor 作为 cursor，直到返回 null。浏览期间修改笔记可能改变排序 |
| search_notes | 支持 query、folder、updated_after、limit。先过滤再限制条数 |
| read_note | 传 id 或笔记链接，返回 Markdown 和 revision。长文使用 next_offset 继续读取 |
| create_folder | 传 name，使用返回的 id 归档笔记 |
| upload_image | 传标准 base64 图片数据，不含 data URL 前缀，原始文件最多 600 KiB。使用账号的媒体配额，返回私有路径和 Markdown。将该 Markdown 置于独立段落，每篇最多 50 张不同的私有图片。远程图片保留为链接 |
| create_note | 传 title、可选 folder，并在 markdown 和 html 中选择一个，正文最多 200000 字符 |
| update_note | 先读取，传 id 和最新 revision。可传 edits、append、prepend，或传 markdown 或 html 替换整篇正文。冲突后重新读取并核对，正文修改前自动备份。纯文件夹移动不生成正文版本 |

HTML 保存在笔记的 HTML 代码块中，读取时以 Markdown 代码围栏返回。编辑器中点击「预览 HTML」打开静态沙箱。打开后直接展示作品，按 Esc 或点击页面外侧退出。脚本、表单提交和外部资源停用。版本恢复使用笔记历史。普通 HTML 笔记保持原类型。MCP 不提供删除文档工具。

## 独立作品

- `create_artifact` 接收 title、format、source 和可选 folder。作品只保存在空间根目录，folder 仅可传空间 ID，省略时保存到个人空间（受限授权仍遵守授权范围）。format 可选 `md`、`html`、`svg`、`jsx`、`tsx`，source 传完整单文件源码。HTML 也可以只传 title 和 html。返回的 `/artifact/:id` 是工作区地址。作品共用文档版本、回收站和权限。个人主页卡片保持静态，公开详情页展示上次发布的快照。读者可查看和下载源码，分享前请移除密钥等敏感内容。
- Markdown 支持 mermaid 围栏、KaTeX 行内和块级公式。演示时用前后留空行的 `---` 分页。JSX 和 TSX 支持默认导出组件或定义 App，可引用 react、react-dom 和 react-dom/client。依赖与资源需自包含。
- 公开详情页在顶栏下铺满视口，长作品在作品内滚动。新旧作品打开时均会运行内联脚本。沙箱隔离父页面、Cookie 和账号存储，禁用表单提交、弹窗和顶层跳转。
- `list_artifacts` 支持 folder、cursor、limit，分页语义同 list_notes。`get_artifact` 接收 id 或作品地址，返回 revision 和 format、source（HTML 返回 html）。用 `update_artifact` 传 id、revision、完整 format 和 source 或 html，可选 title。更新保留原链接，沿用笔记创建和编辑授权。
- 使用内联 CSS、页内锚点和 data 图片。外部脚本、远程图片、外部字体和 API 请求不可用。隐藏编辑器不等于源码保密。

## AI 管理公开链接

独立开关 canShare 默认关闭。开启后可管理范围内自有文档的所有公开链接，包括网页端创建的链接。指定用户的邀请、协作者专用链接和文件夹链接不在范围内。授予 edit 会允许持链接者编辑，请先确认。

- `create_share_link` 传文档 id，可选 permission（view、comment、edit）和 expires_in（3600、86400、604800 或 2592000 秒）。默认七天只读。每次新建独立链接。
- `list_share_links` 传 id，返回 links，包括过期链接。expires_at 为 UTC 时间或 null。
- `update_share_link` 传 id、link_id 与 permission 或 expires_in。有效期从修改时起计算。
- `revoke_share_link` 传 id、link_id，撤销链接。关闭 AI 分享授权只会停止后续管理操作，已发出的链接需另行撤销。

## 分享作品

在笔记右上角选择「分享」，将链接权限设为「任何获得链接的人可查看」并复制链接。只读访客打开仅含一个 HTML 代码块的笔记时，直接看到静态作品。混合内容、评论和编辑视图保留原有笔记布局。分享范围是整篇笔记，隐藏源码不代表源码保密。撤销链接后，访客重新打开会看到失效提示。

## 验证

运行 `node --import tsx --test tests/mcp.test.mjs` 和 `npm run typecheck`。联调使用临时数据目录、独立浏览器和测试账号，避免修改正式笔记。

### 本地兼容性记录

| 客户端 | 隔离环境中实际完成的步骤 |
| --- | --- |
| 官方 TypeScript SDK 1.32.3 | 经浏览器授权，发现全部 16 个工具，创建、读取、列出、更新作品，创建、修改、撤销链接。关闭授权后分享工具不再可见 |
| Codex CLI 0.180.0 | app-server OAuth 登录，默认授权发现 8 个工具，直接调用 create_artifact、list_artifacts |
| Claude Code 2.1.358 | mcp add、mcp login 和 mcp list 检查连接成功。未调用模型执行工具 |
| Cursor Agent 2026.10.16-e3cb207 | mcp enable、login、list-tools 发现 8 个默认工具。未验证 IDE 图形界面或写入 |
| ChatGPT、Claude Desktop | 未验证。需要可从连接器服务访问的 HTTPS 测试实例和支持自定义连接器的账号 |

上线前应以非生产账号分别完成授权、工具发现、写入、更新、匿名访问及撤销测试。localhost 只适用于能直接访问本机的客户端。
