# SVN task workflow

Users ask for changes in chat. The agent runs the installed runtime below; do not
ask users to learn these commands. These helpers use the local SVN client and do
not contact the repository server, commit, update, switch, or migrate history.
If SVN is missing, explain the missing client and use the host's approved tool
installation process. Never report native operations as ready until the probe passes.

## Inspect and protect the task

1. Read `node .ai/scripts/kit.mjs scm inspect`. Review text/property/tree conflicts,
   pending additions/deletions, mixed revisions, switched paths and existing edits.
2. Before changing files, create a scoped checkpoint:
   `node .ai/scripts/kit.mjs scm checkpoint --path src/example.js --path src/other.js`.
   Save its ID in task context. It includes existing local content, binary bytes,
   permissions, properties and SVN base/schedule bindings. Select at most 100 files
   and 32 MiB total. Select files, not folders; preserve directory structure.
3. Work through host permissions. Run relevant project checks and inspect native
   status/diff again. SVN receipts do not certify tests or independent review.

## Resolve a conflict

Read the working file and SVN's base/local/incoming artifacts. Merge according to
the requested behavior and preserve unrelated user edits. Never choose a side
blindly. Review the complete result and calculate its SHA-256, then run:
`node .ai/scripts/kit.mjs scm resolve --path src/example.js --expected-sha256 HASH`.
The helper backs up the candidate and native artifacts, refuses leftover markers,
checks the reviewed hash, and invokes `svn resolve --accept working` for one file.
Run project checks and review the diff afterward. Binary, tree and property
conflicts require a reviewed native resolution; this helper does not guess them.

## Restore or recover

Use `scm restore-plan --checkpoint ID` to get changed paths and the exact current
state token. Review the intended recovery with the user's task authorization, then
run `scm restore --checkpoint ID --expected TOKEN`. The helper creates an undo
checkpoint before writing and verifies restored content/properties. It never runs
recursive revert, copies `.svn` databases, or changes pending adds/deletes/moves.
A changed base revision, schedule, move or switched path requires fresh inspection;
recovery does not undo a repository update or commit.

After an interrupted restore, run `scm recover`. Completed files are checked before
continuing. If any concurrent or partial write differs from the recorded states,
stop and preserve it; the journal and both checkpoints remain available for review.
If the authorized recovery decision is to keep the current work, run
`scm cancel-restore`. It archives the interrupted journal, preserves files and both
checkpoints, and permits a new task checkpoint. Do not delete backups to bypass a conflict. The helper automatically reclaims a lock only when its recorded process is proven
dead on the same machine. Unknown or foreign lock owners remain blocked for review. Undo a completed restore by
previewing/restoring the returned undo checkpoint, subject to the same checks.

Checkpoints and conflict backups contain project contents. Keep `.ai-agent-kit/`
unversioned and machine-local; never add it to SVN. The helper refuses a versioned
runtime directory. Do not promise Git-backed task verification for SVN.
