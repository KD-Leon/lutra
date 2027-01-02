<p align="center">
  <img src="docs/lutra.svg" width="208" alt="Lutra">
</p>

<p align="center">
  <img src="docs/github-home-illustration.webp" width="100%" alt="Lutra illustration of a quiet river and an otter writing beside the water.">
</p>

<p align="center">
  <strong>一款可以自己部署的协作笔记应用</strong><br>
  随手记录灵感，邀请朋友一起写作，把文章发布到自己的主页。
</p>

<p align="center">
  <a href="https://www.lutra.stream/welcome">体验 Lutra</a> ·
  <a href="README.md">English</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#版本历史">版本历史</a> ·
  <a href="#自托管部署">自托管部署</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/editor-zh-dark.webp">
  <img src="docs/editor-zh-light.webp" width="100%" alt="春日漫游壁纸下的《春日漫游》手记，配有石桥、白鹭与小船的水乡插画。">
</picture>

| 书架 | 协作批注 |
| :--- | :--- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/bookshelf-zh-dark.webp"><img src="docs/bookshelf-zh-light.webp" width="100%" alt="书架上排列着十本不同封面的笔记。"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/comments-zh-dark.webp"><img src="docs/comments-zh-light.webp" width="100%" alt="小满在《春日漫游》中标注了两处文字，林川在侧栏回复。"></picture> |

## 快速开始

准备好 **Node.js 22.18+** 和 **npm**，运行以下命令即可在本地启动网页和 API。试用时无需创建 `.env` 或配置 OAuth。

```sh
git clone https://github.com/KD-Leon/lutra.git
cd lutra
npm ci
npm run dev
```

访问 [Lutra 介绍页](http://localhost:5174/welcome) 可以预览协作编辑器，查看[更新记录](http://localhost:5174/changelog)，或点击「打开应用」进入工作区。

新工作区的书架上有三篇 Lutra 使用教程：《初识 Lutra · 写第一篇文档》《整理书架与待办》《共享、批注与发布》。可以直接在教程里练习排版、勾选待办和划词评论。三篇文档默认私密，删除后不会再自动出现。

在书架按 <kbd>N</kbd> 新建空白笔记。输入标题，按 <kbd>Enter</kbd> 进入正文。输入 `/` 可以插入图片或表格。选择标题、引用、列表或代码块会转换当前段落。想保留原段落时，先按回车另起一段。写作时会自动保存。

> [!IMPORTANT]
> 网页版支持访客写作。点击「登录」，可使用邮箱和密码、Google、GitHub 或通行密钥。没有账号时，点击「去注册」填写用户名、设置并确认密码，再验证邮箱。自托管需先[配置发信服务](docs/deployment.md)。会话过期后，临时笔记可能被清理。登录已有账户会合并当前临时笔记。可在「设置 → 账户」添加通行密钥。

## 版本历史

在自己的工作区打开一篇笔记，点击右上角的时钟图标查看「版本历史」。手机上从「更多」菜单进入。选择「恢复」会把正文和评论还原到保存时的状态，替换前的内容也会保留在历史中。升级后，旧草稿的已保存版本会出现在同一条时间线上，当前正文保持不变。

### 从合写到发布

- **邀请别人改稿。** 打开「共享」，通过邮箱或链接授予查看或编辑权限。网页版分享链接会打开独立文档页。从「与我共享」打开文档时，仍会显示工作区侧栏。直接复制新链接时，默认只有已获授权的协作者能打开。每条链接可以单独修改权限，原网址保持不变。停用链接后，通过这条链接获得的权限会被收回，单独发出的邀请仍然有效。有编辑权限的人可以实时合写，选中文字就能发起评论。点击正文中的彩色编号可查看讨论，点击评论列表中的同号摘录可跳回原文。协作者上传的图片占用文档所有者的存储空间。
- **发到个人主页。** 登录后直接选择「共享 → 发布」即可。公开用户名会自动生成，也可以之后在「设置 → 公开页面」里修改。读者可以访问 `/u/username`，也可以通过 `/u/username/rss` 订阅。继续编辑只会改变草稿。点击「更新发布」后，读者才能看到新版。取消发布会保留草稿。
- **留一份副本。** 在「共享 → 导出」里选择 Markdown、PDF、Word 或图片。

<details>
<summary><strong>查找笔记与离线写作</strong></summary>

用文件夹整理笔记，给常用笔记加星，或按 <kbd>⌘ K</kbd> / <kbd>Ctrl K</kbd> 搜索。

点击侧栏左上角「我的空间」创建空间，选择「共享空间」邀请成员或创建链接。权限覆盖空间根目录和下一级文件夹中现有及以后加入的文档。跨空间移动会更换继承权限，保留单篇分享。个人空间不能整体分享。原先共享的文件夹会转为同名空间，原成员和链接保留。搜索和最近访问仍按整个账号展示。

在网页版侧栏直接打开「作品中心」，可搜索名称、筛选格式、查看收藏或已发布的作品。可见卡片在隔离沙箱中渲染作品并运行其中的脚本，点击作品即可进入交互。点击「更多」中的「共享与发布」，可管理「我共享的」和「已发布」的文档。收到共享文档或文件夹后，菜单里也会显示「与我共享」。回收站图标在侧栏底部的账号旁边。

在「作品中心」拖入或选择 Markdown、HTML、SVG、JSX、TSX 文件，每个最大 2 MiB。作品可切换预览和源码、全屏、下载及分享。Markdown 支持 Mermaid 代码块、KaTeX 公式和演示模式，用前后留空行的 `---` 分页。React 作品采用单文件组件，默认导出或命名为 App，仅内置 React 和 React DOM。请使用内嵌资源，分享前移除源码中的密钥。

断网后可以继续编辑已打开的个人笔记。Lutra 将改动缓存在浏览器的 IndexedDB，联网后自动同步。通过共享链接或「与我共享」打开的协作文档会跳过这层缓存。

</details>

## 自托管部署

在支持 WebSocket 的 HTTPS 反向代理后运行 Lutra。服务器将实时协作状态保存在内存里，**每个数据目录只运行一个服务进程**。

[部署指南（英文）](docs/deployment.md) · [直接用 Node.js 部署](docs/deployment.md#3-bare-nodejs) · [备份与恢复](docs/deployment.md#4-backups) · [升级](docs/deployment.md#5-upgrades)

外部 AI 客户端可直接通过 MCP 接入，无需启用内置助手。访问实例的 `/agents` 查看接入指南，或使用 `/skill.md` 获取 Agent 说明。公开链接管理需要单独授权。详见 [MCP 文档](docs/mcp.md)。

AI 助手仍是实验功能，默认隐藏。想试用的话，把 [`src/lib/ai-enabled.ts`](src/lib/ai-enabled.ts) 里的 `AI_ENABLED` 改为 `true` 后重新构建。开启后可以连接本机已安装的 Codex 或 Claude Code，详见[本地 AI Bridge 指南](docs/local-ai-bridge.md)。

<details>
<summary><strong>使用 Docker Compose 部署</strong></summary>

Docker Compose 默认监听 `127.0.0.1:8787`，用 `kern-data` 卷持久化容器内的 `/data`。

1. 如果还没有 `.env`，从 [`.env.example`](.env.example) 复制一份。
2. 将 `BETTER_AUTH_URL` 设为对外提供服务的 HTTPS 地址，填写联系邮箱 `SUPPORT_EMAIL`，用 `openssl rand -base64 48` 生成新的 `BETTER_AUTH_SECRET`。
3. 前端和 API 共用一个域名时，留空 `PUBLIC_URL` 和 `VITE_API_URL`。如果使用两个子域名，将两者都代理到同一个容器，并在**构建前**设置以下变量。

```dotenv
PUBLIC_URL=https://notes.example.com
BETTER_AUTH_URL=https://api.notes.example.com
VITE_API_URL=https://api.notes.example.com
```

启动容器并检查 API，正常时会返回 `{"status":"ok"}`。

```sh
docker compose up -d --build
curl -fsS http://127.0.0.1:8787/api/health
```

**备份**要覆盖账户库 `auth.db`、每位用户的笔记库 `users/<userId>.db`，以及 `uploads/` 或 S3 中的媒体和版本快照。备份脚本会复制 SQLite 数据库和本地上传目录。已存放在 S3 中的对象需要单独备份。

</details>

## 本地开发

电脑浏览器和手机 H5 共用同一个 React 应用。网页端使用 [BlockNote](src/components/editor.tsx) 编辑文档，通过 [Yjs 和 WebSocket](src/lib/yjs-provider.ts) 同步改动。[Fastify](src/server/app.ts) 提供 API、公开页面和 RSS，[Better Auth](src/server/auth-service.ts) 管理账号与会话。

<details>
<summary><strong>开发命令与网页构建</strong></summary>

| 命令 | 用途 |
| --- | --- |
| `npm run dev:hot` | 已有 API 服务时，单独启动 Vite，端口为 `5174`。 |
| `npm run dev:server` | 单独启动 API，默认端口为 `8787`。 |
| `npm run typecheck` | 运行 TypeScript 类型检查。 |
| `npm test` | 使用临时数据库验证同步、共享、版本历史与发布。 |
| `npm run build` | 构建网页客户端和 Node.js 服务端。 |
| `npm run start` | 启动构建后的服务，生产环境需设置 `NODE_ENV=production`。 |
| `npm run backup` | 备份 Node.js 服务使用的数据目录。 |

`npm run dev` 和 `npm run dev:server` 默认从项目 `.env` 加载 Google 登录配置。隔离预览使用 `DOTENV_CONFIG_PATH=/dev/null` 时仍会读取这两项。完全离线测试可同时设置 `LUTRA_SKIP_LOCAL_GOOGLE=1`。

</details>

## 致谢

感谢 [Craft](https://www.craft.do/) 为 Lutra 的界面设计带来灵感。

感谢 [Dhravya](https://github.com/Dhravya) 以 MIT 协议开源 [Notty](https://github.com/Dhravya/notty)，Lutra 最初就是在这个项目的基础上开发的。

也感谢 [BlockNote](https://github.com/TypeCellOS/BlockNote)、[Yjs](https://github.com/yjs/yjs)、[Fastify](https://github.com/fastify/fastify)、[Better Auth](https://github.com/better-auth/better-auth) 等开源项目的维护者和贡献者。

## 许可协议

[AGPL-3.0 + 禁止商用附加条款](LICENSE)。修改、分发或通过网络提供本软件及其衍生作品，必须以相同协议公开完整源代码；禁止任何商业用途。

文件夹最多嵌套 5 层，最外层算第 1 层。打开文件夹或点击「…」即可新建子文件夹。拖到文件夹中央可移入，拖到「未分类」可回到顶层。也可以用「移动到」选择位置。子文件夹沿用所在空间的权限，不能跨空间移动。删除前请先移出子文件夹，直接包含的文档会移至「未分类」。作品在作品中心单独管理。
