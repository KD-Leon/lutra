# Local AI Bridge

Lutra 的本地 AI Bridge 让网页编辑器调用用户电脑上已经安装并登录的 Codex 或 Claude Code。Bridge 只监听 `127.0.0.1:3520`，网页必须先被加入站点白名单。

AI 助手目前默认隐藏。需要先把 `src/lib/ai-enabled.ts` 里的 `AI_ENABLED` 改为 `true` 并重新构建，下面的入口才会出现。

## 安装

在 Lutra 的笔记页打开 AI 助手，复制页面显示的命令并在本机运行。命令会下载当前站点发布的 `lutra-bridge.mjs`，登记当前站点，并在 macOS 上设置登录时自动启动。

如果装了 [Kern Bridge 应用](local-ai-bridge-app.md)，也可以点「用应用连接」，在应用弹出的确认框里允许当前站点，不需要终端。应用正在运行时，上面的命令只登记站点，不会再装登录启动项。

Bridge 不要求安装 Magpie。它直接使用 Codex 或 Claude Code 自己的本地登录状态和默认模型。电脑上至少需要安装并登录其中一个 CLI。

## 模型

没有额外配置时，每个 CLI 显示一个 `Default model`，由该 CLI 使用自己的默认模型。需要固定模型时，可以在 `~/.lutra-bridge/config.json` 中配置：

```json
{
  "codex": { "models": ["gpt-5-codex"] },
  "claude": { "models": ["sonnet", "opus"] }
}
```

Bridge 会把这些值作为对应 CLI 的 `--model` 参数传入。Bridge 会关闭工具和子代理，Codex 使用只读沙箱，两个 CLI 都不保存会话。

## Agent 工具

Agent 的工具由 Lutra 网页端执行，Bridge 和本地 CLI 只负责生成模型回答。当前提供四个工具：

- `search_notes` 搜索当前账号有权限访问的笔记
- `read_note` 读取搜索结果中的一篇笔记
- `get_current_note` 读取编辑器当前笔记
- `propose_note_edits` 生成当前笔记的修改提案

搜索和读取会直接返回结果给 Agent。修改工具只会在编辑器中显示待确认提案，用户点击接受前不会写入笔记。

## 移除

```sh
node ~/.lutra-bridge/lutra-bridge.mjs remove
```

这会停止 macOS 登录启动项。Bridge 的站点列表、配置和日志保存在 `~/.lutra-bridge/`。

## 当前边界

Bridge 是本机适配层。它不会替用户登录 Codex 或 Claude Code，也不会为用户提供模型服务。CLI 没有登录、模型不可用或网络不可达时，Lutra 会显示连接失败，详细原因写入 `~/.lutra-bridge/log.txt`。

网页端以非流式请求（`stream: false`）调用 Bridge，Bridge 会把 CLI 的完整回答聚合成一个标准的 OpenAI `chat.completion` JSON 响应返回；只有调用方显式传 `stream: true` 时，Bridge 才返回 `text/event-stream`。从 HTTPS 页面连接本机 Bridge 时，浏览器会做私有网络预检，Bridge 的 `OPTIONS` 响应会返回 `Access-Control-Allow-Private-Network: true`。
