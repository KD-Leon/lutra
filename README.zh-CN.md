<p align="center">
  <img src="docs/lutra.svg" width="208" alt="Lutra">
</p>

<p align="center">
  <strong>一款可以自己部署的协作笔记应用</strong><br>
  同一篇文章，试写几个开头。保留每版草稿，挑一版发到自己的主页。
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#一篇笔记两个开头">草稿分支</a> ·
  <a href="#自托管部署">自托管部署</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/editor-zh-dark.webp">
  <img src="docs/editor-zh-light.webp" width="100%" alt="Lutra 网页编辑器中的《河流醒来之前》。左侧是田野笔记文件夹，正文包含河景插图和下次观察的待办清单。">
</picture>

## 快速开始

准备好 **Node.js 22.18+** 和 **npm**，运行以下命令即可在本地启动网页和 API。试用时无需创建 `.env` 或配置 OAuth。

```sh
git clone https://github.com/KD-Leon/lutra.git
cd lutra
npm ci
npm run dev
```

打开 [localhost:5174](http://localhost:5174)，在文档列表按 <kbd>N</kbd> 新建笔记。输入「河流醒来之前」，按 <kbd>Enter</kbd> 换行，再输入 `/` 插入图片或清单。Lutra 会把第一个有文字的内容块当作标题，写作时自动保存。

> [!IMPORTANT]
> 首次打开网页版时，你会以匿名身份使用 Lutra。服务器默认会清理过期的匿名账户及其笔记。要长期保存，记得导出副本，或在服务端配置好登录方式后，用 Google 或 GitHub 登录。登录后可在「设置 → 账户」中添加通行密钥。

## 一篇笔记，两个开头

上面这篇笔记从一条船写起。如果先让读者听见桨声呢？

| 分支 | 开头 |
| --- | --- |
| `main` | 五点十七分，第一条船从雾里划了出来。我们还没看见船，就先听见了桨声。 |
| `short-intro` | 雾里先传来了桨声。 |

1. **存好原稿。** 在网页版写下第一个开头，返回文档列表，再打开这篇笔记。点击右上角的分支图标，在「版本历史」里确认原稿已保存。
2. **试写短版。** 点击 **+**，把新分支命名为 `short-intro`，再点击分支名切换过去。新分支会保留创建时的正文和评论。改完开头，切回 `main` 就能重读原稿和当时的评论。
3. **选稿。** 可以同时保留两版。如果更喜欢短版，把鼠标移到 `short-intro` 上，选择「合并到 main」。Lutra 会先备份 `main`，再用 `short-intro` 已保存的版本**替换整篇笔记**。需要时，可以在同一面板里恢复旧版本。

### 从合写到发布

- **邀请别人改稿。** 打开「共享」，通过邮箱或链接授予查看或编辑权限。修改链接权限后，原网址仍然有效。有编辑权限的人可以实时合写，选中文字就能发起评论。协作者上传的图片占用文档所有者的存储空间。
- **发到个人主页。** 登录后在「设置 → 公开页面」里设置用户名，再选「共享 → 发布」。读者可以访问 `/u/username`，也可以通过 `/u/username/rss` 订阅。继续编辑或切换分支只会改变草稿。点击「更新发布」后，读者才能看到新版。取消发布会保留草稿。
- **留一份副本。** 在「共享 → 导出」里选择 Markdown、PDF、Word 或图片。

<details>
<summary><strong>查找笔记、离线写作与 macOS 速记</strong></summary>

用文件夹整理笔记，给常用笔记加星，或按 <kbd>⌘ K</kbd> / <kbd>Ctrl K</kbd> 搜索。

断网后可以继续编辑已打开的个人笔记。Lutra 将改动缓存在浏览器的 IndexedDB，联网后自动同步。通过共享链接或「与我共享」打开的协作文档会跳过这层缓存。

使用 macOS 客户端时，在其他应用中也能按 <kbd>⌘ ⌥ N</kbd> 打开速记。客户端将笔记保存在本机 SQLite 中，并按文件夹导出 Markdown 到 `~/Documents/Kern/`。分支管理、实时协作和评论在网页版中提供。

</details>

## 自托管部署

在支持 WebSocket 的 HTTPS 反向代理后运行 Lutra。服务器将实时协作状态保存在内存里，**每个数据目录只运行一个服务进程**。

[部署指南（英文）](docs/deployment.md) · [直接用 Node.js 部署](docs/deployment.md#3-bare-nodejs) · [备份与恢复](docs/deployment.md#4-backups) · [升级](docs/deployment.md#5-upgrades)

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

React 客户端使用 [BlockNote](src/components/editor.tsx) 编辑文档，通过 [Yjs 和 WebSocket](src/lib/yjs-provider.ts) 同步改动。[Fastify](src/server/app.ts) 提供 API、公开页面和 RSS，[Better Auth](src/server/auth-service.ts) 管理账号与会话。

<details>
<summary><strong>开发命令与客户端构建</strong></summary>

| 命令 | 用途 |
| --- | --- |
| `npm run dev:hot` | 已有 API 服务时，单独启动 Vite，端口为 `5174`。 |
| `npm run dev:server` | 单独启动 API，默认端口为 `8787`。 |
| `npm run typecheck` | 运行 TypeScript 类型检查。 |
| `node --import tsx --test tests/*.test.mjs` | 使用临时数据库验证同步、共享、版本历史与发布。 |
| `npm run build` | 构建网页客户端和 Node.js 服务端。 |
| `npm run start` | 启动构建后的服务，生产环境需设置 `NODE_ENV=production`。 |
| `npm run backup` | 备份 Node.js 服务使用的数据目录。 |
| `npm run tauri:dev` / `npm run tauri:build` | 安装 [Tauri 所需工具](https://v2.tauri.app/start/prerequisites/) 后，运行或打包 macOS 客户端。 |

[构建桌面端和移动端](docs/deployment.md#6-desktop--mobile-apps)时，`VITE_CLOUD_URL` 指向 API，`VITE_WEB_URL` 指向浏览器访问的网站。两者同域时，后者默认沿用前者。

</details>

## 致谢

Lutra 最初基于 [Notty](https://github.com/Dhravya/notty) 开发。感谢原作者 [Dhravya](https://github.com/Dhravya) 以 MIT 协议开源 Notty，为 Lutra 奠定了基础。

## 许可协议

[MIT](LICENSE)
