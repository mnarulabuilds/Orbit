<p align="center">
  <img src="build/icon.png" alt="Orbit" width="128" height="128" />
</p>

# Orbit

A fast, private, minimal web browser built with Electron and TypeScript.

## Features

- **Tabs**: drag to reorder, pin, duplicate, middle-click to close, reopen closed tabs, and restore your tabs on the next launch.
- **Smart address bar**: type an address (`example.com`, `localhost:3000`, `192.168.1.1`) or a search, with suggestions from your bookmarks and history.
- **Bookmarks, history, downloads and settings** in one sidebar.
- **Find in page**, **zoom**, a **right-click menu** for pages and links, and friendly **error pages**.
- **Private windows** that keep no history and forget cookies and site data when closed.
- **Per-site permission prompts** for camera, microphone, location, notifications and more, with remembered choices you can reset in Settings.
- A choice of **search engine**: Google, DuckDuckGo, Bing or Brave Search.

## Keyboard shortcuts

| Action                          | macOS          | Windows / Linux                  |
| ------------------------------- | -------------- | -------------------------------- |
| New tab / window                | ⌘T / ⌘N        | Ctrl+T / Ctrl+N                  |
| New private window              | ⇧⌘N            | Ctrl+Shift+N                     |
| Close tab / reopen closed tab   | ⌘W / ⇧⌘T       | Ctrl+W / Ctrl+Shift+T            |
| Next / previous tab             | ⌃Tab / ⌃⇧Tab   | Ctrl+Tab / Ctrl+Shift+Tab        |
| Go to tab 1–8 / last tab        | ⌘1–⌘8 / ⌘9     | Ctrl+1–Ctrl+8 / Ctrl+9           |
| Focus address bar               | ⌘L             | Ctrl+L, Alt+D, F6                |
| Back / forward                  | ⌘[ / ⌘]        | Alt+← / Alt+→                    |
| Reload / force reload           | ⌘R / ⇧⌘R       | Ctrl+R or F5 / Ctrl+Shift+R      |
| Find / next / previous          | ⌘F / ⌘G / ⇧⌘G  | Ctrl+F / Ctrl+G or F3 / Shift+F3 |
| Zoom in / out / reset           | ⌘= / ⌘- / ⌘0   | Ctrl+= / Ctrl+- / Ctrl+0         |
| Bookmark this page              | ⌘D             | Ctrl+D                           |
| Bookmarks / history / downloads | ⇧⌘O / ⌘Y / ⇧⌘J | Ctrl+Shift+O / Ctrl+H / Ctrl+J   |
| Settings                        | ⌘,             | Ctrl+,                           |
| Developer tools                 | ⌥⌘I or F12     | Ctrl+Shift+I or F12              |

## Development

```bash
npm install        # install dependencies
npm run dev        # run Orbit with hot reload
npm start          # preview the production build
npm run lint       # ESLint + Prettier
npm run typecheck  # TypeScript, main and renderer
npm test           # unit tests
npm run test:coverage  # unit tests with coverage (80% minimum)
npm run test:e2e   # build, then drive the real app with Playwright
```

On Linux without a display, run end-to-end tests with `xvfb-run -a npm run test:e2e`.

`npm run dev` is the local loop. `npm start` (`electron-vite preview`) launches the already-built app.

### How the code is organized

```
src/
  main/            Electron main process
    app.ts           startup, windows, IPC handlers and their permission checks
    orbit-window.ts  one browser window: tabs, sidebar, suggestions, find, zoom
    shortcuts.ts     every keyboard shortcut, used by the menus and key handling
    menus.ts         app, toolbar, tab and page context menus
    permissions.ts   per-site permission prompts
    downloads.ts     download saving and tracking
    services/        bookmarks, history, settings and session, stored as JSON
  preload/         the narrow API Orbit's own pages use (never given to websites)
  renderer/        Orbit's UI pages: toolbar, sidebar, suggestions popup, error page
  shared/          types, IPC channel map, address parsing and validation
e2e/               Playwright tests against the built app
```

All IPC channels and their payload types are listed in `src/shared/ipc.ts`. The main process checks which Orbit page sent each message and validates every payload.

## Building installers

```bash
npm run build:mac
npm run build:win
npm run build:linux
```

`npm run build:unpack` produces an unpacked app directory for local inspection.

Builds are not code-signed yet, so macOS Gatekeeper and Windows SmartScreen will warn when the app is first opened.

### Signing and notarization checklist

1. Obtain a Developer ID Application certificate (macOS) and/or a Windows Authenticode certificate.
2. Export the certificate and set `CSC_LINK` and `CSC_KEY_PASSWORD` in the release environment. Do not commit the certificate or password.
3. For macOS notarization, set `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, and `APPLE_TEAM_ID`.
4. In `electron-builder.yml`, set `mac.notarize` to `true` once those secrets exist.
5. Confirm hardened runtime entitlements in `build/entitlements.mac.plist`.
6. Build on the target OS, then verify Gatekeeper (`spctl --assess --verbose`) or SmartScreen on a clean machine.
7. Keep unsigned artifacts labeled as development builds until the checklist is complete.

## App icon

The icon's sources are the SVGs in `build/icon-source/`. There is a full-size version for each platform and a simplified one for 16–48 px. The toolbar logo is `src/renderer/assets/orbit-logo.svg`. After editing a source, regenerate the PNG, ICNS and ICO files (needs `rsvg-convert` and Pillow):

```bash
python3 scripts/generate-icons.py
```

## Security

See [SECURITY.md](./SECURITY.md) for Orbit's trust boundaries, defaults and known limitations.

## License

[MIT](LICENSE)
