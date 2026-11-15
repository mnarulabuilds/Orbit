# orbit

A minimal Electron application with TypeScript

## Recommended IDE Setup

- [VSCode](https://code.visualstudio.com/) + [ESLint](https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint) + [Prettier](https://marketplace.visualstudio.com/items?itemName=esbenp.prettier-vscode)

## Project Setup

### Install

```bash
$ npm install
```

### Development

```bash
$ npm run dev
```

### Tests

```bash
$ npm test
$ npm run test:coverage
```

Coverage reports are written to `coverage/`. The project-wide coverage target is
above 80% for statements, branches, functions, and lines, enforced by the test
command.

### Security defaults

Orbit's browser views use sandboxed, context-isolated preloads without Node
integration. Web content does not receive Orbit's privileged preload API.
Browser permissions are denied by default, and app UI pages use a restrictive
Content Security Policy. IPC operations for bookmarks and history are limited
to their respective Orbit UI views.
See [SECURITY.md](./SECURITY.md) for the trust boundaries and known limitations.

### Build

```bash
# For windows
$ npm run build:win

# For macOS
$ npm run build:mac

# For Linux
$ npm run build:linux
```
