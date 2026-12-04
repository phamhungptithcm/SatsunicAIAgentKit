---
name: mendix-development
description: Investigate and change Mendix models through the project's configured Mendix bridge. Use for Mendix microflows, nanoflows, domain models, pages, and model-linked actions when the kit's Mendix integration is installed.
---

Use the current agent conversation and its permissions. First call the Mendix
project status tool to confirm the bound app, version, capabilities, and revision.
Read the relevant model elements and their callers before choosing a fix. Inspect
only the needed modules; do not dump the entire model into the conversation.

The project may use a different Mendix version from the latest Studio Pro. Use
features supported by this project's detected version. Do not convert the app.

For a change, read [safe changes](references/safe-changes.md). Use a preview and
its revision-bound receipt before applying. If writes are unavailable, explain
the exact missing validator, compatibility evidence, or editor state; do not
bypass the bridge by editing SQLite/BSON or running mxcli against the live files.

Read [verification](references/verification.md) before reporting a fix. Report
what changed, which behavior was checked, and any untested part in clear English.
A copied configuration or passing syntax check does not prove a working fix.

Respect the detected source-control system. Never initialize Git over an SVN,
Mercurial, Perforce, TFVC or other working copy, or migrate it during setup.
Mendix 9 may use SVN or Git; Mendix 10+ requires Git for versioned Studio Pro apps.
Non-Git model inspection uses content hashes; do not invoke Git-backed task
verification or bypass unavailable model writes.
