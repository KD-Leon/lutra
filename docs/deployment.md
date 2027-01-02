# Production deployment

The web app delivers private Chinese and English guides when the notes list loads. Serve `/tutorial/lutra.png` and keep older WebP files available. Expose `X-Lutra-Tutorials` through cross-origin proxies. Both guides are recorded in one transaction. Workspaces with a recognized single guide receive the missing edition. Deleted or unrecognized guides are left alone.

Lutra is a single-process Node.js server (Fastify) with SQLite per user and local
disk (or S3-compatible) media storage. Put it behind an HTTPS reverse proxy;
passkeys and `__Secure-` session cookies
require HTTPS.

New uploads and Markdown imports store images as `/api/media/<id>/file`.
After an API hostname change, rebuild the web client with the new `VITE_API_URL`.
The editor also resolves older private image URLs from `api.notes.tanumo.com`
and `api.lutra.stream` against the configured API without rewriting notes.

> Run exactly one server process per data directory. Realtime state (WebSocket
> hub, live Yjs documents) lives in memory, and
> every user has their own SQLite file.

## 1. Environment

Create `.env` next to `package.json` (or pass the same variables to Docker).
Production startup refuses to run without the three required values:

| Variable | Required | Description |
|----------|----------|-------------|
| `BETTER_AUTH_SECRET` | yes | Random secret, 32+ characters. Generate with `openssl rand -base64 48`. |
| `BETTER_AUTH_URL` | yes | Public HTTPS origin of the API server, e.g. `https://api.notes.example.com`. Must match the browser origin that serves `/api/auth/*`. |
| `SUPPORT_EMAIL` | yes | Contact address shown on `/privacy`. |
| `PUBLIC_URL` | no | Public frontend origin used for RSS / public pages / share links, e.g. `https://notes.example.com`. Defaults to `BETTER_AUTH_URL`. |
| `PASSKEY_RP_ID` | no | WebAuthn relying party ID. Defaults to the `PUBLIC_URL` hostname (the browser page origin running the passkey ceremony). |
| `TRUSTED_ORIGINS` | no | Extra comma-separated origins for CORS / auth (the frontend and API origins are allowed automatically). |
| `DATA_DIR` | no | Data directory. Default `./data` (Docker: `/data`). |
| `HOST` / `PORT` | no | Bind address. Default `127.0.0.1:8787`. Docker sets `0.0.0.0:8787`. |
| `TRUST_PROXY` | no | `loopback` (default), `true`, `false`, or a comma-separated address/CIDR list for `proxy-addr`. Set `true` or the proxy subnet when the reverse proxy runs in another container. |
| `MAX_USER_STORAGE_MB` | no | Per-user media upload quota. Default `512`. |
| `ANON_CLEANUP_DAYS` | no | Delete temporary accounts (notes + media) with no active session whose account record is older than this many days. Default `14`; `0` disables. |
| `LOG_LEVEL` | no | Pino log level. Default `info`. |
| `GOOGLE_*`, `GITHUB_*` | no | OAuth providers. |
| `RESEND_API_KEY` | for email registration and recovery | Server-only Resend API key with sending access. |
| `AUTH_EMAIL_FROM` | for email registration and recovery | Sender on a verified Resend domain, e.g. `Lutra <login@example.org>`. |
| `S3_*` | no | S3-compatible media storage. Defaults to local disk under `DATA_DIR/uploads`. |
| `VITE_API_URL` | no | Build-time API origin baked into the **web** bundle. Leave empty for same-origin deployments; set it when the web UI and API use different hostnames. |
| `VITE_WEB_URL` | no | Optional browser sign-in callback origin. Defaults to the current site. |

Rate limits are in-process: `/api/*` 1200 req/min per IP, auth endpoints
60/min, share resolution 60/min, share creation 60/min, media upload
60/10min. `GET /api/health` is exempt.

Set both email variables and restart the API to enable email registration and recovery.
Set `PUBLIC_URL` to the web app origin and serve the client shell at `/reset-password`.
The recovery link carries a single-use token in its fragment. The client clears the fragment on load.
The link expires after 15 minutes. Up to three requests per address are accepted every 15 minutes.
Only verified, non-placeholder addresses receive recovery mail. The request response does not disclose account existence or confirm delivery.
A successful reset revokes all sessions. Changing a password in Settings requires the current password and signs out other devices.
Resend receives the recipient address and one-time code. Codes expire in five minutes,
allow three attempts and are replaced on resend. Missing configuration returns HTTP 503.
Registration requires the code and a password of 8–128 characters. Subsequent sign-ins use email and password only and do not require mail delivery.
The previous email-code login endpoint is disabled. Users with verified email addresses can request a password reset or sign in with an existing linked provider or passkey.
Google and GitHub can be configured independently. Guests can write without signing in.
Google sign-in uses the Google display name and profile photo as defaults. Later sign-ins fill empty fields while preserving existing names, avatars and public page addresses.
Before upgrading, users who rely on an LT password must add a passkey in Settings → Account.
The upgrade disables legacy LT login and recovery while preserving existing accounts and notes.

Deploy both builds together. Sync pending edits before upgrading. Browser
caches now use the account ID. Old unscoped IndexedDB entries are left intact
and are not loaded into another account.

## 2. Docker Compose (recommended)

```bash
cp .env.example .env
# fill BETTER_AUTH_SECRET, BETTER_AUTH_URL, PUBLIC_URL, SUPPORT_EMAIL
# split-origin example: VITE_API_URL=https://api.notes.example.com
docker compose up -d --build
docker compose logs -f kern
curl -fsS http://127.0.0.1:8787/api/health
```

The container exposes port 8787 on host loopback only. Put Caddy or Nginx in
front for TLS. The same process can serve both the frontend and API hostnames.

### Caddy (split origin: notes.example.com + api.notes.example.com)

Set these in `.env`:

```dotenv
BETTER_AUTH_URL=https://api.notes.example.com
PUBLIC_URL=https://notes.example.com
VITE_API_URL=https://api.notes.example.com
```

Then route both hostnames to the container:

```caddyfile
notes.example.com, api.notes.example.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:8787
}
```

`notes.example.com` serves the web app, public pages and
`/shared/*`; `api.notes.example.com` serves `/api/*` (REST, auth, WebSocket,
media). Session cookies are host-only on the API origin; keep both hostnames on
the same registrable domain so `SameSite=Lax` cookies are sent with API calls.
OAuth redirect URIs must point at the API origin:
`https://api.notes.example.com/api/auth/callback/google` and
`https://api.notes.example.com/api/auth/callback/github`.

For a single-origin deployment, leave `PUBLIC_URL` and `VITE_API_URL` empty and
use one site block in Caddy. Caddy proxies WebSockets and sets
`X-Forwarded-Proto` automatically.

### Nginx

```nginx
server {
    listen 443 ssl http2;
    server_name notes.example.com;

    ssl_certificate     /etc/letsencrypt/live/notes.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/notes.example.com/privkey.pem;

    client_max_body_size 60m;

    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 3600s;
    }
}
```

If the proxy is in another container, set `TRUST_PROXY=true` (or the proxy's
subnet) in `.env` and leave host port publishing to that network.

## 3. Bare Node.js

Requires Node 22+ with build tools for `better-sqlite3` (`python3`, `make`,
`g++`) when no prebuilt binary is available.

```bash
npm ci
npm run build
cp .env.example .env   # edit required values
npm run start
```

Example systemd unit (`/etc/systemd/system/kern.service`):

```ini
[Unit]
Description=Lutra notes server
After=network.target

[Service]
WorkingDirectory=/opt/kern
EnvironmentFile=/opt/kern/.env
Environment=NODE_ENV=production
ExecStart=/usr/bin/node dist/server/node.js
Restart=on-failure
User=kern

[Install]
WantedBy=multi-user.target
```

The process handles `SIGINT`/`SIGTERM` gracefully: it closes WebSockets,
flushes pending Yjs saves, and closes SQLite handles.

## 4. Backups

Data lives in `DATA_DIR`:

- `auth.db` — users, sessions, passkeys, shares, profiles
- `users/<userId>.db` — each user's notes, folders, public copies, version metadata and comment snapshots
- `uploads/` — media files and version snapshots (unless S3 is configured)

Deploy the web client and server together so the editor can confirm saves before sharing or publishing. On first opening each database, the server copies the currently visible text, title and folder of each published note into its public version. Older versions have no comment snapshots. Existing uploads stay in their original storage accounts.

Settings → Data & backups exports Markdown and uploaded images as a ZIP. Export stops if an open editor cannot flush or an uploaded image cannot be included. Import creates new documents. Accounts, sharing permissions, history and trash require a server backup.

Use the bundled script (SQLite backup API + uploads copy):

```bash
npm run backup                       # writes backups/<timestamp>/
npm run backup -- /path/to/backup    # or a specific target directory
```

The script only needs Node and production dependencies. In Docker, mount a
backup directory and run it inside the container, e.g.:

```bash
docker compose run --rm -v "$PWD/backups:/backups" kern \
  node scripts/backup.mjs /backups/$(date +%F)
```

Cron example for bare Node:

```cron
0 3 * * * cd /opt/kern && DATA_DIR=/var/lib/kern npm run backup -- /var/backups/kern/$(date +\%F)
```

Restore into an empty staging directory with `auth.db`, `users/` and `uploads/` from the same backup.
Run `PRAGMA integrity_check` on each SQLite database and verify representative notes and attachments.
Stop the service before switching `DATA_DIR` to the restored directory. Retain the previous directory for rollback.
Media on S3 requires a separate backup.

When `S3_BUCKET` is set, `npm run backup` also uploads the SQLite backup files
(and any local `uploads/` files) to S3 under
`S3_BACKUP_PREFIX/<timestamp>/` (default prefix `backups`). It uses a temporary
local directory unless an explicit target directory is passed.

Cron example for S3 media + S3 database backups (bare Node):

```cron
0 3 * * * cd /opt/kern && DATA_DIR=/var/lib/kern npm run backup
```

## 5. Upgrades

```bash
git pull
docker compose up -d --build
```

or on bare Node: `npm ci && npm run build && systemctl restart kern`. SQLite
schema migrations run automatically on boot.

## 6. Web builds

For web builds, pass the API origin to Docker/Vite:
`VITE_API_URL=https://api.notes.example.com npm run build` (or
`docker build --build-arg VITE_API_URL=...`).

## 7. Security notes

- Uploads accept only PNG/JPEG/GIF/WebP/AVIF/HEIC/HEIF, MP4/WebM/MOV and PDF.
  SVG/HTML are rejected. Media responses carry `nosniff` and a sandbox CSP.
- Session cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` when
  `BETTER_AUTH_URL` is HTTPS. In a split deployment they are scoped to the API
  hostname; the web client sends `credentials: "include"` and CORS allows only
  the configured frontend origin.
- Security headers (CSP, `X-Content-Type-Options`, `X-Frame-Options`,
  `Referrer-Policy`, HSTS on HTTPS) are set for every response. `connect-src`
  allows `'self'`, the configured API origin, `https:`, loopback HTTP
  (`http://127.0.0.1:*`, `http://localhost:*`, for the local AI Bridge) and
  `ws:`/`wss:` so user-configured OpenAI-compatible endpoints work from the
  browser; plain HTTP to non-loopback hosts stays blocked.
- CORS allows only the configured origins.
- Account deletion removes SQLite files, media objects, and version snapshots.
- Expired anonymous accounts are removed by the maintenance job (see
  `ANON_CLEANUP_DAYS`).
