# Kern Bridge for macOS

Kern Bridge is a small macOS tray app around the existing local AI bridge. It keeps the HTTP bridge on `127.0.0.1:3520`, starts it when the app launches, and registers a `lutra://` deep link for starting the app from Kern.

## Development

Install the Tauri CLI, then run:

```bash
cargo tauri dev
```

The app bundles `bridge/lutra-bridge.mjs` as a resource. In development it falls back to the repository copy.

## User flow

1. Install the DMG once.
2. Kern Bridge starts from the macOS login item after the user enables autostart.
3. Kern checks `http://127.0.0.1:3520/v1/agents` and reconnects automatically.
4. Clicking `lutra://start` opens or focuses the Bridge app.

The app does not replace the Bridge protocol or store provider credentials. Codex and Claude Code keep their own local login state.
