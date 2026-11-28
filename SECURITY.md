# Security model

This document describes the security boundaries and defaults in Orbit. It is
not a security certification or penetration-test report.

## Protected assets

- The user's browsing history, bookmarks, open-tab session and site
  permission decisions.
- Orbit's own UI and its privileged browser controls.
- Files and operating-system capabilities that browser permissions can expose
  (camera, microphone, location, notifications, clipboard).

## Trust boundaries

- Web pages loaded in tabs are untrusted.
- Orbit's own pages (toolbar, sidebar, suggestions popup) are trusted UI and
  receive a narrow preload API. The error page shown inside tabs gets no API.
- The Electron main process owns tabs, permissions, downloads and storage.
- Local application files and the operating system are trusted dependencies.

## Current safeguards

- Every renderer is sandboxed and context-isolated, with Node integration off.
- Web pages in tabs never receive Orbit's preload API, and `<webview>` is
  refused everywhere.
- Each IPC message is accepted only from the Orbit page allowed to send it.
  For example, only the toolbar can navigate and only the sidebar can read
  history. Payloads are validated before use, and data read from disk is
  validated too.
- Tabs may only navigate or redirect to `http:` and `https:` addresses. Popups
  become ordinary tabs. Orbit UI pages cannot navigate at all.
- Orbit pages use a restrictive Content Security Policy.
- Permissions:
  - Low-risk ones that need a user gesture anyway (fullscreen, writing to the
    clipboard, pointer lock) are allowed.
  - Sensitive ones (camera, microphone, location, notifications, reading the
    clipboard, MIDI and a few others) prompt per site. Decisions are remembered
    only if the user chooses to and can be reset in Settings.
  - Everything else is denied.
- Private windows use an in-memory session. They record no history, their
  permission decisions are not saved, and their storage is cleared when the
  window closes.
- Downloads are saved to the Downloads folder under a unique name, so existing
  files are never overwritten.
- Certificate errors stop the page from loading. There is no bypass.
- Data files are written atomically, so a crash cannot leave a half-written
  file. A corrupt file is set aside and replaced instead of breaking Orbit.
- CI runs dependency audits, coverage thresholds and end-to-end tests on
  macOS, Windows and Linux. Dependabot keeps Electron, and so Chromium security
  fixes, up to date.

## Known limitations

- History, bookmarks and settings are stored as local JSON files and are not
  encrypted by Orbit.
- Builds are not code-signed or notarized yet.
- There are no Safe Browsing or malware checks for sites or downloads.
- Screen sharing (`getDisplayMedia`) is not supported.
- These controls do not protect against a compromised operating system,
  malicious dependencies, social engineering, or vulnerabilities in the
  Chromium/Electron runtime.

Report security concerns privately to the project maintainer rather than
posting exploit details in a public issue.
