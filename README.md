<p align="center">
  <img src="docs/lutra.svg" width="208" alt="Lutra">
</p>

<p align="center">
  <img src="docs/github-home-illustration.webp" width="100%" alt="Lutra illustration of a quiet river and an otter writing beside the water.">
</p>

<p align="center">
  <strong>A self-hosted notebook for writing together.</strong><br>
  Capture ideas, write with friends and publish to your own page.
</p>

<p align="center">
  <a href="https://www.lutra.stream/welcome">Try Lutra</a> ·
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#version-history">Version history</a> ·
  <a href="#self-hosting">Deploy</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/editor-en-dark.webp">
  <img src="docs/editor-en-light.webp" width="100%" alt="Spring Walk in the editor, with the Spring Walk wallpaper and an illustration of a stone bridge, an egret and a boat.">
</picture>

| Bookshelf | Comments and replies |
| :--- | :--- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/bookshelf-en-dark.webp"><img src="docs/bookshelf-en-light.webp" width="100%" alt="Ten illustrated notebook covers on the bookshelf."></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/comments-en-dark.webp"><img src="docs/comments-en-light.webp" width="100%" alt="May highlights two passages in Spring Walk and Eli replies in the sidebar."></picture> |

## Quick start

With **Node.js 22.18+** and **npm** installed, run the web app and API locally. You can try Lutra without an `.env` file or OAuth credentials.

```sh
git clone https://github.com/KD-Leon/lutra.git
cd lutra
npm ci
npm run dev
```

Visit the [Lutra introduction](http://localhost:5174/welcome) to preview the collaborative editor, read the [changelog](http://localhost:5174/changelog), or choose **Open app** to enter the workspace.

A new web workspace opens with three editable Lutra guides: **Write your first Lutra note**, **Organize notes and tasks**, and **Share, comment and publish**. Practice formatting text, checking off tasks and commenting on a sentence right in the guides. They start private and won’t reappear after deletion.

Press <kbd>N</kbd> on the shelf to start a blank note. Enter a title, press <kbd>Enter</kbd>, then type `/` to insert an image or a table. Choosing a heading, quote, list or code block converts the current paragraph. Press Enter first to keep the original paragraph intact. Lutra saves as you write.

> [!IMPORTANT]
> You can write as a guest. Choose **Sign in** to use an email and password, Google, GitHub or a passkey. New users can choose **Sign up** to enter a display name, set and confirm a password, and verify their email. Self-hosters must [configure email delivery](docs/deployment.md) to send codes. Temporary notes may be removed after the session expires. Signing in merges your temporary notes into your account. Add a passkey in **Settings → Account**.

## Version history

Open a note you own in your workspace and select the clock icon at the top right, or **Version history** in the mobile menu. **Restore** brings back the saved text and comments and keeps a copy of the work it replaces. After an upgrade, saved drafts appear in the same timeline without changing the current note.

### From draft to publication

- **Invite a reader.** In **Share**, grant view or edit access by email or link. Web links open the document on its own. Open it from **Shared with me** to keep the workspace sidebar visible. New links default to collaborators only. Change access for each link independently without changing its URL. Disabling a link removes access granted through that link. Separate invitations stay valid. Editors can write together and leave comments on selected text. Click a colored number in the text to open a discussion, or the matching excerpt in the comments list to jump back to the text. Images they upload count toward the note owner's storage.
- **Publish to your page.** Sign in and choose **Share → Publish**. A public username is generated automatically and can be changed later in **Settings → Public page**. Readers can visit `/u/username` or subscribe to `/u/username/rss`. Edits stay in the draft until you select **Update published version**. Unpublishing removes the public copy and keeps the draft.
- **Keep a copy.** Choose **Share → Export** to download Markdown, PDF, Word, or an image.

<details>
<summary><strong>Finding notes and working offline</strong></summary>

Organize notes in folders, star favorites, or press <kbd>⌘ K</kbd> / <kbd>Ctrl K</kbd> to search.

Select **My space** in the sidebar to create a space. Choose **Share space** to invite people or create a link. Access covers current and future documents at the root and in its folders. Moving a document changes inherited access and preserves direct shares. Personal space cannot be shared as a whole. Previously shared folders become spaces with their existing links and members. Search and recent activity remain account-wide.

- **Recently accessed** lists the last 100 distinct notes you opened with this account on this device. Clearing the list keeps your notes. **Recently modified** sorts by edit time.
- In the web app, open **Artifacts** directly in the sidebar to search by name, filter by format, or browse favorites and published works. Visible cards render the work in an isolated sandbox, including scripts. Open the work to interact with it. Open **More** for **Sharing & publishing**. **Shared with me** appears when you receive shared notes or folders. **Shared by me** groups links and invitations by note. Select **Manage access** to change link permissions or revoke access. **Published** shows live titles and publication dates. Select **Manage publication** to open, update, or unpublish the public copy.
- Folders support five levels including the top level. Create a subfolder inside a folder or from its menu. Drop a folder on another folder to nest it, or on Uncategorized to return it to the top level. Moves stay within the current space and retain its permissions. Move subfolders out before deleting a folder. Its documents move to Uncategorized. Artifacts are managed separately.

- Drag or select Markdown, HTML, SVG, JSX or TSX files in **Artifacts** (2 MiB each). Switch between preview and source, enter fullscreen, download or share. Markdown supports Mermaid fences, KaTeX and slides separated by `---` with blank lines on both sides. For React, default export a single-file component or name it App. Only React and React DOM are bundled. Embed assets and remove secrets before sharing the source.
- Open **Trash** next to your account at the bottom of the sidebar to restore or permanently delete notes. Moving a published note to Trash takes it offline immediately. Restoring it, including with **Undo**, leaves it unpublished. Existing collaboration links work again after restoration. Permanent deletion removes links and invitations.

If you go offline, keep editing an open personal note. Lutra caches edits in IndexedDB and syncs them when you reconnect. Notes opened through share links or **Shared with me** skip this cache.

</details>

## Self-hosting

Run **one Lutra server per data directory** behind an HTTPS reverse proxy with WebSocket support. The server keeps active editing sessions in memory.

[Deployment guide](docs/deployment.md) · [Bare Node.js](docs/deployment.md#3-bare-nodejs) · [Backups and restore](docs/deployment.md#4-backups) · [Upgrades](docs/deployment.md#5-upgrades)

External AI clients can connect over MCP independently of the built-in assistant. Open `/agents` on your instance for setup, `/skill.md` for agent instructions, or see the [MCP guide](docs/mcp.md). Public link management requires separate consent.

The AI assistant is experimental and hidden by default. To try it, set `AI_ENABLED` to `true` in [`src/lib/ai-enabled.ts`](src/lib/ai-enabled.ts) and rebuild. It can then use Codex or Claude Code installed on your computer, as described in the [Local AI Bridge guide](docs/local-ai-bridge.md).

<details>
<summary><strong>Deploy with Docker Compose</strong></summary>

Docker Compose binds to `127.0.0.1:8787` and persists `/data` in the `kern-data` volume.

1. Create `.env` from [`.env.example`](.env.example) if you don't already have one.
2. Set `BETTER_AUTH_URL` to your public HTTPS origin and `SUPPORT_EMAIL` to your contact address. Generate a fresh `BETTER_AUTH_SECRET` with `openssl rand -base64 48`.
3. For a single domain, leave `PUBLIC_URL` and `VITE_API_URL` empty. For separate web and API hostnames, route both to the same container and set these values **before building**.

```dotenv
PUBLIC_URL=https://notes.example.com
BETTER_AUTH_URL=https://api.notes.example.com
VITE_API_URL=https://api.notes.example.com
```

Start the container and check that the API returns `{"status":"ok"}`.

```sh
docker compose up -d --build
curl -fsS http://127.0.0.1:8787/api/health
```

**Backups** need to cover `auth.db`, each user's `users/<userId>.db`, and the media and version snapshots in `uploads/` or S3. The backup script copies SQLite and local uploads. Back up existing S3 objects separately.

</details>

## Development

Desktop and mobile browsers share one React app. It uses [BlockNote](src/components/editor.tsx) for editing and [Yjs over WebSocket](src/lib/yjs-provider.ts) for live updates. [Fastify](src/server/app.ts) serves the API, public pages, and RSS. [Better Auth](src/server/auth-service.ts) manages accounts and sessions.

<details>
<summary><strong>Development commands and web builds</strong></summary>

| Command | Purpose |
| --- | --- |
| `npm run dev:hot` | Run Vite on port `5174` with the API already running. |
| `npm run dev:server` | Run the API alone on port `8787`. |
| `npm run typecheck` | Check TypeScript without emitting files. |
| `npm test` | Check sync, sharing, version history, and publication with temporary databases. |
| `npm run build` | Build the web client and Node.js server. |
| `npm run start` | Serve the built app. Set `NODE_ENV=production` for production. |
| `npm run backup` | Back up the Node.js server's data directory. |

`npm run dev` and `npm run dev:server` load Google sign-in settings from the project `.env` even when a local preview uses `DOTENV_CONFIG_PATH=/dev/null`. Set `LUTRA_SKIP_LOCAL_GOOGLE=1` alongside that override for isolated tests.

</details>

## Acknowledgements

Thank you to [Craft](https://www.craft.do/) for inspiring Lutra’s interface.

Thank you to [Dhravya](https://github.com/Dhravya) for releasing [Notty](https://github.com/Dhravya/notty) under the MIT license. Lutra began as a project built on Notty.

We also thank the maintainers and contributors of [BlockNote](https://github.com/TypeCellOS/BlockNote), [Yjs](https://github.com/yjs/yjs), [Fastify](https://github.com/fastify/fastify), [Better Auth](https://github.com/better-auth/better-auth), and the other open-source projects Lutra relies on.

## License

[AGPL-3.0 with an additional non-commercial term](LICENSE). Modifying, distributing, or making this software (or any derivative work) available over a network requires releasing your changes under the same license with complete source code; commercial use is not permitted.
