# Security model

This document describes the security boundaries and defaults in the current
Orbit browser prototype. It is not a security certification or penetration-test
report.

## Protected assets

- The user's browsing history and saved bookmarks.
- The Orbit UI and its privileged browser controls.
- Files and operating-system capabilities that may be exposed by browser
  permissions or future integrations.

## Trust boundaries

- Web pages loaded in browser tabs are untrusted.
- The main window and sidebars are Orbit-owned UI and receive a narrow preload
  API.
- The Electron main process owns tabs, browser permissions, and persistence.
- Local application files and the operating system are trusted dependencies.

## Current safeguards

- Browser content and Orbit UI views use sandboxed renderers, context
  isolation, and disabled Node integration.
- Remote browser tabs do not receive Orbit's preload API.
- UI pages have a Content Security Policy; popups and non-HTTP(S) navigation
  are denied.
- Browser permissions are denied by default.
- Bookmark and history IPC handlers verify the caller is an authorized Orbit
  UI view; payloads are validated before use.
- Production dependency audits and coverage thresholds run in CI.

## Known limitations

- Browser permissions are denied globally; there is not yet a per-site
  permission prompt or settings UI.
- History and bookmarks are stored as local JSON files and are not encrypted
  by Orbit.
- Development and packaging dependencies currently have moderate npm audit
  advisories. CI reports the full tree and fails on high or critical findings;
  review moderate advisories before changing build-tool versions.
- These controls do not protect against a compromised operating system,
  malicious dependencies, social engineering, or vulnerabilities in the
  Chromium/Electron runtime.

Report security concerns privately to the project maintainer rather than
posting exploit details in a public issue.
