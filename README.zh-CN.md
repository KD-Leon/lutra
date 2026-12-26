# ![Lutra](docs/lutra.svg)

<p align="center">
  <strong>一款可以自己部署的笔记应用。给草稿开个分支，和朋友一起改稿，定稿后直接发布到个人主页。</strong>
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#在-lutra-里写作">在 Lutra 里写作</a> ·
  <a href="#自托管部署">自托管部署</a> ·
  <a href="#本地开发">本地开发</a>
</p>

## 快速开始

准备好 **Node.js 22.18+** 和 npm，在仓库根目录运行以下命令，同时启动网页和 API。本地试用无需创建 `.env`，也无需配置 OAuth。

```sh
npm ci
npm run dev
```

打开 [localhost:5174](http://localhost:5174)，在文档列表按 <kbd>N</kbd> 新建笔记。输入「山野观察」，按 <kbd>Enter</kbd> 换行，再输入 `/` 插入清单或图片。Lutra 会把第一个有文字的内容块当作标题，写作时自动保存。

> **长期保存笔记** · 网页版首次打开时会自动创建匿名会话。服务器默认会定期清理过期的匿名账户及其数据。要跨设备使用笔记，请通过已配置的 Google 或 GitHub 账户登录。登录后可在「设置 → 账户」中添加通行密钥。

## 在 Lutra 里写作

**试着换一个开头。** 在网页版写好初稿，返回文档列表，再打开这篇笔记。点击右上角的分支图标，在「版本历史」中确认原稿已保存。点击 **+**，将新分支命名为 `short-intro`，再点击分支名切换过去。改完开头后，切回 `main` 就能重读原稿。

如果更喜欢新稿，把鼠标移到 `short-intro` 上，选择「合并到 main」。Lutra 会先备份当前正文，再用 `short-intro` 已保存的版本**替换整篇笔记**。需要找回原稿时，可以在同一个面板里恢复旧版本。

| 想做什么 | 在网页版里怎么做 |
| --- | --- |
| 找到一篇笔记 | 用文件夹整理笔记，给常用笔记加星，或按 <kbd>⌘ K</kbd> / <kbd>Ctrl K</kbd> 搜索。 |
| 断网后继续写 | 已打开的笔记可以继续编辑。Lutra 将改动缓存在浏览器的 IndexedDB，联网后自动同步。通过共享链接打开的笔记会跳过这层缓存。 |
| 邀请别人改稿 | 打开「共享」，通过邮箱或链接授予查看或编辑权限。有编辑权限的人可以实时合写，选中文字就能发起评论。 |
| 发布文章 | 登录后在「设置 → 公开页面」里设置用户名，再选「共享 → 发布」。读者可以访问 `/u/username`，也可以通过 `/u/username/rss` 订阅。 |
| 导出副本 | 在「共享 → 导出」中选择 Markdown、PDF、Word 或图片。 |

**macOS 客户端**将笔记保存在本机 SQLite 中，并按文件夹导出 Markdown 到 `~/Documents/Kern/`。在其他应用中也能按 <kbd>⌘ ⌥ N</kbd> 打开速记。分支管理、实时协作和评论在网页版中提供。

## 自托管部署

在支持 WebSocket 的 HTTPS 反向代理后运行 Lutra。服务器将实时协作状态保存在内存里，**每个数据目录只运行一个服务进程**。Docker Compose 默认监听 `127.0.0.1:8787`，用 `kern-data` 卷持久化容器内的 `/data`。

1. 如果还没有 `.env`，从 [`.env.example`](.env.example) 复制一份。
2. 将 `BETTER_AUTH_URL` 设为对外提供服务的 HTTPS 地址，填写联系邮箱 `SUPPORT_EMAIL`，用 `openssl rand -base64 48` 生成新的 `BETTER_AUTH_SECRET`。
3. 启动容器并检查 API，正常时会返回 `{"status":"ok"}`。

```sh
docker compose up -d --build
curl -fsS http://127.0.0.1:8787/api/health
```

前端和 API 共用一个域名时，留空 `PUBLIC_URL` 和 `VITE_API_URL`。如果使用两个子域名，将两者都代理到同一个容器，并在**构建前**设置以下变量。

```dotenv
PUBLIC_URL=https://notes.example.com
BETTER_AUTH_URL=https://api.notes.example.com
VITE_API_URL=https://api.notes.example.com
```

**备份**要覆盖账户库 `auth.db`、每位用户的笔记库 `users/<userId>.db`，以及 `uploads/` 或 S3 中的媒体和版本快照。备份脚本会复制 SQLite 数据库和本地上传目录。已存放在 S3 中的对象需要单独备份。

[部署指南（英文）](docs/deployment.md) · [直接用 Node.js 部署](docs/deployment.md#3-bare-nodejs) · [备份与恢复](docs/deployment.md#4-backups) · [升级](docs/deployment.md#5-upgrades)

## 本地开发

React 客户端使用 [BlockNote](src/components/editor.tsx) 编辑文档，通过 [Yjs 和 WebSocket](src/lib/yjs-provider.ts) 同步改动。[Fastify](src/server/app.ts) 提供 API、公开页面和 RSS，[Better Auth](src/server/auth-service.ts) 管理账号与会话。

| 命令 | 用途 |
| --- | --- |
| `npm run dev:hot` | 已有 API 服务时，单独启动 Vite，端口为 `5174`。 |
| `npm run dev:server` | 单独启动 API，默认端口为 `8787`。 |
| `npm run typecheck` | 运行 TypeScript 类型检查。 |
| `npm run build` | 构建网页客户端和 Node.js 服务端。 |
| `npm run start` | 启动构建后的服务，生产环境需设置 `NODE_ENV=production`。 |
| `npm run backup` | 备份 Node.js 服务使用的数据目录。 |
| `npm run tauri:dev` / `npm run tauri:build` | 安装 [Tauri 所需工具](https://v2.tauri.app/start/prerequisites/) 后，运行或打包 macOS 客户端。 |

[构建桌面端和移动端](docs/deployment.md#6-desktop--mobile-apps)时，`VITE_CLOUD_URL` 指向 API，`VITE_WEB_URL` 指向浏览器访问的网站。两者同域时，后者默认沿用前者。

## 许可协议

[MIT](LICENSE)
