# Safe model changes

Confirm the same project and revision for inspection, preview, and application.
The file backend requires Studio Pro to be closed and no competing writer. If
editor state cannot be established, keep investigation read-only. A live Studio
Pro connection must prove the same project and supported tools; do not switch to
file writes after a failed live operation.

Prepare a small MDL script. Preserve existing access rules, transaction boundaries,
error handling, and local naming. Use the bridge to check and execute it on a copy.
Inspect the preview and semantic changes before applying the returned receipt.
The receipt is tied to the task/session, project revision, script, and toolchain.
A stale receipt needs a new preview, not a force flag.

Keep the user's uncommitted changes. Recovery must never overwrite later edits.
MPRv2 includes mprcontents; protecting only the .mpr file is insufficient. Java
and JavaScript actions, resources, and widgets can also belong to the change.

Do not import Marketplace packages, convert the model, migrate runtime data,
start public tunnels, or change deployment settings as part of an ordinary fix.
Those operations need their own user intent and verification.
