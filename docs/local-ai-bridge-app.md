# Kern Bridge for macOS

Kern Bridge is a small macOS tray app around the existing local AI bridge. It keeps the HTTP bridge on `127.0.0.1:3520` and starts it when the app launches. The app is experimental, and the AI assistant it serves is [hidden by default](local-ai-bridge.md).

## Development

Install the Tauri CLI, then run:

```bash
cargo tauri dev
```

The app bundles `bridge/lutra-bridge.mjs` as a resource. Development builds use the repository copy.

Run `cargo test` in `src-tauri` for the unit tests, and `cargo tauri build` to package the app.

## Requirements

- Node.js, plus Codex or Claude Code, installed and available in your login shell. Apps opened from Finder get a minimal `PATH`, so the app asks your login shell for the full one.

## Connecting a site

Open the AI assistant in Lutra and choose **用应用连接** (Connect with the app). The page opens `lutra://connect?site=<origin>`, and the app asks you to confirm before it allows that site. Any web page can open such a link, so check the address and allow only sites you trust. The app accepts HTTPS sites and `localhost`.

Allowed sites are stored in `~/.lutra-bridge/sites.json`. To revoke one, remove it from that file. The change applies immediately.

## Behavior

1. The app starts the bridge when it opens and stops it when it quits. If the app crashes, the bridge exits too.
2. **打开 Lutra** opens the most recently connected site, or `https://www.lutra.stream/welcome` if there is none. Development builds fall back to `http://localhost:5174`.
3. **登录时启动** controls whether the app starts at login.
4. Startup errors are written to `~/.lutra-bridge/log.txt`.

## Using it with the terminal command

The app and the [terminal setup](local-ai-bridge.md) share the site list, and only one of them runs the bridge:

- If the terminal setup is already installed, the app replaces its login item with **登录时启动** when it starts. Development builds leave the login item alone.
- If the app is running, the terminal command only allows the site and does not install a login item.

The app does not replace the Bridge protocol or store provider credentials. Codex and Claude Code keep their own local login state.
