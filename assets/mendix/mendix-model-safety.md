# Mendix model safety

Applies only when the Mendix integration is installed and the task touches the
bound Mendix app. Confirm the app, exact model version, and revision before edits.
Use the configured bridge for model reads and guarded changes. Never write raw
SQLite/BSON or bypass unavailable write capabilities with direct mxcli execution.

Use one writer: the file backend requires Studio Pro closed; the live backend
requires a verified same-project connection. Preserve MPRv2 companion files and
local work. Reject stale previews and stop when ownership or editor state is
uncertain. Setup must not convert the app, alter data, or repin verification policy.

Validate the model and the requested behavior before a successful handoff. State
unrun tests and missing host activation explicitly. Ordinary updates without
--mendix preserve this integration; they do not provision more tools.

Respect the detected source-control system. Never initialize Git over an SVN,
Mercurial, Perforce, TFVC or other working copy, or migrate it during setup.
Mendix 9 may use SVN or Git; Mendix 10+ requires Git for versioned Studio Pro apps.
Non-Git model inspection uses content hashes; do not invoke Git-backed task
verification or bypass unavailable model writes.
