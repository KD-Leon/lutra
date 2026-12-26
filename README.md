# ![Lutra](docs/lutra.svg)

<p align="center">
  <strong>A self-hosted notebook for writing together, trying alternate drafts, and publishing to the web.</strong>
</p>

<p align="center">
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#writing-in-lutra">Writing in Lutra</a> ·
  <a href="#self-hosting">Self-hosting</a> ·
  <a href="#development">Development</a>
</p>

## Quick start

Use **Node.js 22.18+** and npm. Run these commands from the repository root to start the web app and API. You can try Lutra locally without an `.env` file or OAuth credentials.

```sh
npm ci
npm run dev
```

Open [localhost:5174](http://localhost:5174) and press <kbd>N</kbd> in the note list. Type **Field notes**, press <kbd>Enter</kbd>, then type `/` to add a checklist or an image. Lutra uses the first text block as the title and saves as you write.

> **Keeping your notes** · The web app starts an anonymous session. By default, the server periodically removes expired anonymous accounts and their data. To use your notes across devices, sign in with Google or GitHub once the provider is configured. You can then add a passkey in **Settings → Account**.

## Writing in Lutra

**Try a different opening.** Write a draft in the web editor, return to the note list, and reopen the note. Click the branch icon at the top right and check that **Version history** shows your draft. Click **+**, name the branch `short-intro`, then select it to switch drafts. Rewrite the introduction and switch back to `main` to read the original.

To keep the rewrite, hover over `short-intro` and choose **Merge into main**. Lutra backs up the current text, then **replaces the entire note** with the saved draft from `short-intro`. You can restore an earlier version from the same panel.

| When you want to… | In the web app |
| --- | --- |
| Find a note | Organize notes in folders, star favorites, or press <kbd>⌘ K</kbd> / <kbd>Ctrl K</kbd> to search. |
| Keep writing offline | Continue editing an open note. Lutra caches your edits in IndexedDB and syncs them when you reconnect. Notes opened through share links skip this cache. |
| Ask for feedback | Open **Share** to grant view or edit access by email or link. Editors can write together in real time and comment on selected text. |
| Publish a post | Sign in, pick a username in **Settings → Public page**, then choose **Share → Publish**. Readers can visit `/u/username` or subscribe to `/u/username/rss`. |
| Take a copy | Choose **Share → Export** to download Markdown, PDF, Word, or an image. |

On **macOS**, the Tauri app stores notes in local SQLite and exports Markdown by folder to `~/Documents/Kern/`. Press <kbd>⌘ ⌥ N</kbd> to open Quick Note from any app. Use the web editor for branch history, live collaboration, and comments.

## Self-hosting

Run **one Lutra server per data directory** behind an HTTPS reverse proxy with WebSocket support. The server keeps active editing sessions in memory. Docker Compose binds to `127.0.0.1:8787` and persists `/data` in the `kern-data` volume.

1. Create `.env` from [`.env.example`](.env.example) if you don't already have one.
2. Set `BETTER_AUTH_URL` to your public HTTPS origin and `SUPPORT_EMAIL` to your contact address. Generate a fresh `BETTER_AUTH_SECRET` with `openssl rand -base64 48`.
3. Start the container and check that the API returns `{"status":"ok"}`.

```sh
docker compose up -d --build
curl -fsS http://127.0.0.1:8787/api/health
```

For a single domain, leave `PUBLIC_URL` and `VITE_API_URL` empty. For separate web and API hostnames, route both to the same container and set these values **before building**.

```dotenv
PUBLIC_URL=https://notes.example.com
BETTER_AUTH_URL=https://api.notes.example.com
VITE_API_URL=https://api.notes.example.com
```

**Backups** need to cover `auth.db`, each user's `users/<userId>.db`, and the media and version snapshots in `uploads/` or S3. The backup script copies SQLite and local uploads. Back up existing S3 objects separately.

[Deployment guide](docs/deployment.md) · [Bare Node.js](docs/deployment.md#3-bare-nodejs) · [Backups and restore](docs/deployment.md#4-backups) · [Upgrades](docs/deployment.md#5-upgrades)

## Development

The React client uses [BlockNote](src/components/editor.tsx) for editing and [Yjs over WebSocket](src/lib/yjs-provider.ts) for live updates. [Fastify](src/server/app.ts) serves the API, public pages, and RSS. [Better Auth](src/server/auth-service.ts) manages accounts and sessions.

| Command | Purpose |
| --- | --- |
| `npm run dev:hot` | Run Vite on port `5174` with the API already running. |
| `npm run dev:server` | Run the API alone on port `8787`. |
| `npm run typecheck` | Check TypeScript without emitting files. |
| `npm run build` | Build the web client and Node.js server. |
| `npm run start` | Serve the built app. Set `NODE_ENV=production` for production. |
| `npm run backup` | Back up the Node.js server's data directory. |
| `npm run tauri:dev` / `npm run tauri:build` | Run or package the macOS app with the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/). |

For [desktop and mobile builds](docs/deployment.md#6-desktop--mobile-apps), set `VITE_CLOUD_URL` to the API origin and `VITE_WEB_URL` to the browser-facing site. The latter defaults to `VITE_CLOUD_URL`.

## License

[MIT](LICENSE)
