# October 10 — requested local app launch

User request: launch the app. Started the freshly built production web/server
from `C:/Users/madha/projects/review-workspace-next`, bound to loopback at
`http://127.0.0.1:3773`. Explicit `--base-dir` uses the persistent workspace-local
`.t3-review-app` directory; the real `~/.t3/userdata` was not opened.

Owned Node PID at launch: 39028. Private launch record, stdout/stderr pointers:
`%LOCALAPPDATA%/ReviewWorkspace/launch/current.json`. The record contains no
pairing token; stdout contains the private startup URL and must not be published.
Only terminate the recorded owned process after confirming its identity.

Verification: process alive and HTTP 200 with 19,493-byte HTML response. Opened
the private startup pairing URL in the user's default browser; Codex browser
panel opening returned queued. No visual UI inspection, provider turn, login,
or account-switch test was performed. No installed desktop build was launched.

Next: user adds a project and authenticates desired accounts in the app; perform
authorized live continuity/cost checks when requested. Implementation unchanged.

## Desktop follow-up

User clarified "is there no app?" after the browser launch. Rebuilt the actual
Electron desktop shell using scoped `vp pack` (exit 0), installed its pinned
Electron 44.4.5 runtime using the package's own installer, and ran the existing
browser-secret/preview-style build helpers (no source diff). Staged the current
web output in `apps/server/dist/client`, the desktop asset directory.

Stopped only captured browser-server PID 39028 after verifying its command
line against the recorded entry and `.t3-review-app` home. Launched desktop
directly with captured PID 35572, explicit `T3CODE_HOME` to that same home,
isolated Electron profile via child-only APPDATA under `.t3-review-app`, backend
port 3774, and automatic update disabled. No real T3 data was opened.

Verified a nonzero native window handle titled **T3 Code (Alpha)**, desktop logs
`backend ready` and `main window created`, and backend HTTP 200 with the same
19,493-byte HTML. stderr was empty at verification. Private owned-process and
log pointers are `%LOCALAPPDATA%/ReviewWorkspace/launch/desktop.json`.

This is the updated desktop app running from the local checkout; no installer
was built, no visual content inspection or provider turn/login was performed,
and no release/license gate was changed. Source implementation unchanged.
