<p align="center">
  <img src="docs/lutra.svg" width="208" alt="Lutra">
</p>

<p align="center">
  <strong>A self-hosted notebook for writing together.</strong><br>
  Try a different draft, keep the original, and publish the version you like.
</p>

<p align="center">
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#one-note-two-openings">Branches</a> ·
  <a href="#self-hosting">Deploy</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/editor-en-dark.webp">
  <img src="docs/editor-en-light.webp" width="100%" alt="Lutra’s web editor showing Before the river wakes, an illustrated field note with a checklist and a folder of related notes.">
</picture>

## Quick start

With **Node.js 22.18+** and **npm** installed, run the web app and API locally. You can try Lutra without an `.env` file or OAuth credentials.

```sh
git clone https://github.com/KD-Leon/lutra.git
cd lutra
npm ci
npm run dev
```

Open [localhost:5174](http://localhost:5174) and press <kbd>N</kbd> in the note list. Type **Before the river wakes**, press <kbd>Enter</kbd>, then type `/` to add an image or a checklist. Lutra uses the first text block as the title and saves as you write.

> [!IMPORTANT]
> You start in an anonymous session. By default, the server deletes expired anonymous accounts and their notes. To keep your work, export a copy or sign in with Google or GitHub once the provider is configured. You can then add a passkey in **Settings → Account**.

## One note, two openings

The note above starts with a boat. What if the reader heard the oars first?

| Branch | Opening line |
| --- | --- |
| `main` | At 5:17 the first boat came out of the mist. We heard the oars before we saw it. |
| `short-intro` | First came the sound of oars. |

1. **Save the original.** Write the first opening in the web editor. Return to the note list, reopen the note, and click the branch icon at the top right. Check that your draft appears in **Version history**.
2. **Try the shorter version.** Click **+**, name the branch `short-intro`, then click its name to switch to it. The branch starts with the current text and comments. Rewrite the opening and switch back to `main` to read the original discussion and draft.
3. **Choose a draft.** Keep both branches or hover over `short-intro` and select **Merge into main**. Lutra backs up `main`, then **replaces the entire note** with the saved version of `short-intro`. You can restore an earlier version from the same panel.

### From draft to publication

- **Invite a reader.** In **Share**, grant view or edit access by email or link. Changing link permissions keeps the same URL. Editors can write together and leave comments on selected text. Images they upload count toward the note owner's storage.
- **Publish to your page.** Sign in, pick a username in **Settings → Public page**, then choose **Share → Publish**. Readers can visit `/u/username` or subscribe to `/u/username/rss`. Edits and branch changes stay in the draft until you select **Update published version**. Unpublishing removes the public copy and keeps the draft.
- **Keep a copy.** Choose **Share → Export** to download Markdown, PDF, Word, or an image.

<details>
<summary><strong>Finding notes, working offline, and quick capture on macOS</strong></summary>

Organize notes in folders, star favorites, or press <kbd>⌘ K</kbd> / <kbd>Ctrl K</kbd> to search.

- **Recently accessed** lists the last 100 distinct notes you opened with this account on this device. Clearing the list keeps your notes. **Recently modified** sorts by edit time.
- **Shared by me** groups links and invitations by note. Select **Manage access** to change link permissions or revoke access. **Published** shows live titles and publication dates. Select **Manage publication** to open, update, or unpublish the public copy. Both views are available in the web app, including mobile browsers.
- **Trash** lets you restore or permanently delete notes. Moving a published note to Trash takes it offline immediately. Restoring it, including with **Undo**, leaves it unpublished. Existing collaboration links work again after restoration. Permanent deletion removes links and invitations.

If you go offline, keep editing an open personal note. Lutra caches edits in IndexedDB and syncs them when you reconnect. Notes opened through share links or **Shared with me** skip this cache.

On macOS, press <kbd>⌘ ⌥ N</kbd> in any app to open Quick Note. The Tauri app stores notes in local SQLite and exports Markdown by folder to `~/Documents/Kern/`. Use the web editor for branch history, live collaboration, and comments.

</details>

## Self-hosting

Run **one Lutra server per data directory** behind an HTTPS reverse proxy with WebSocket support. The server keeps active editing sessions in memory.

[Deployment guide](docs/deployment.md) · [Bare Node.js](docs/deployment.md#3-bare-nodejs) · [Backups and restore](docs/deployment.md#4-backups) · [Upgrades](docs/deployment.md#5-upgrades)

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

The React client uses [BlockNote](src/components/editor.tsx) for editing and [Yjs over WebSocket](src/lib/yjs-provider.ts) for live updates. [Fastify](src/server/app.ts) serves the API, public pages, and RSS. [Better Auth](src/server/auth-service.ts) manages accounts and sessions.

<details>
<summary><strong>Development commands and native builds</strong></summary>

| Command | Purpose |
| --- | --- |
| `npm run dev:hot` | Run Vite on port `5174` with the API already running. |
| `npm run dev:server` | Run the API alone on port `8787`. |
| `npm run typecheck` | Check TypeScript without emitting files. |
| `node --import tsx --test tests/*.test.mjs` | Check sync, sharing, version history, and publication with temporary databases. |
| `npm run build` | Build the web client and Node.js server. |
| `npm run start` | Serve the built app. Set `NODE_ENV=production` for production. |
| `npm run backup` | Back up the Node.js server's data directory. |
| `npm run tauri:dev` / `npm run tauri:build` | Run or package the macOS app with the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/). |

For [desktop and mobile builds](docs/deployment.md#6-desktop--mobile-apps), set `VITE_CLOUD_URL` to the API origin and `VITE_WEB_URL` to the browser-facing site. The latter defaults to `VITE_CLOUD_URL`.

</details>

## Acknowledgements

Lutra was originally based on [Notty](https://github.com/Dhravya/notty), an MIT-licensed notes app by [Dhravya](https://github.com/Dhravya). Thank you, Dhravya, for giving us a foundation to build on.

## License

[MIT](LICENSE)
