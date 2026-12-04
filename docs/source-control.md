# Source-control support

Install AI Agent Kit in your existing Git or SVN working copy. You do not need to migrate
repositories, initialize Git, or pass a source-control flag. The same bootstrap,
update, npm install and npm update paths install guidance and preserve local edits.
`--mendix` is an independent optional extension.

| Working copy | Installation and update | Agent workflow |
| --- | --- | --- |
| Git, including linked worktrees | Existing Git path | Governed runtime, subject to host activation and verification setup |
| SVN | Detected from the local `.svn` directory | Native status/diff, reviewed text conflicts, scoped checkpoints and recovery through the active host |

Only Git and SVN are supported. Other source-control systems and folders without
Git or SVN are rejected before installation writes files. Existing unsupported
installations are left untouched; the kit does not migrate their history or settings.

Detection is local. It does not authenticate to a server, check out files, change
branches, commit, or migrate history. SVN installation does not require its CLI.
The nearest supported working copy wins over an unrelated parent repository.
Mixed Git/SVN metadata and known unsupported nested checkouts fail with a clear
error. Updates launched from a subdirectory locate the working-copy root.

## What guidance mode provides

The kit installs relevant host instructions, skills, rules, an offline-resolvable
runtime, ownership records and backups. Normal updates preserve custom settings
and use the same conflict handling and rollback as Git installations. Source and
VCS metadata stay untouched. Existing user hooks remain in place.

The kit does not activate its Git-dependent session, approval or Stop hooks in
this mode. Agents use native host permissions, inspect the code, run the project's
checks, review changes with the user's existing tools, and report actual results
in chat. The installer reports the detected provider and `runtimeMode: guidance`.

Git-backed protected receipts, governed task memory, managed commits and automatic
verified handoffs are **not implemented for SVN**. Installation
support must not be presented as feature parity with Git. No synthetic Git
commit or native revision is used to make a check appear verified.

Keep `.ai-agent-kit/` local using your source-control ignore/submission controls;
it contains runtime bindings, reports and backups. Core installation does not
rewrite arbitrary VCS ignore policies or create a `.gitignore` in non-Git projects.
The optional Mendix extension can merge an SVN exclusion when its CLI is available.

## Verification scope

The scenario suite uses local working-copy marker fixtures and a runner that
rejects Git or SVN invocations. It exercises full installation,
update, npm lifecycle entry points, custom settings, rollback and root selection.
These are installer tests, not live server, credential or native-client qualification.
Git regression suites separately exercise real local Git repositories. Negative
scenarios check unsupported systems, folders without source control, nested
checkouts and updates to unsupported installations.

## Native SVN operations in the agent

Ask your agent to inspect changes, checkpoint task files, resolve a text conflict,
or restore a checkpoint. Installed instructions route these requests through the
kit runtime; users do not need additional kit commands. Setup reports whether the
SVN client and working-copy identity are ready. Installation can still complete
without SVN, but native operations remain unavailable until the client is present.

| Operation | Behavior |
| --- | --- |
| Read changes | Native XML status, per-file revisions, text/property diff and text/property/tree conflict inventory |
| Resolve text conflict | Check reviewed content hash, reject remaining markers, preserve base/local/incoming artifacts, then accept the reviewed working content |
| Checkpoint | Save selected files including existing local edits, binary bytes, permissions, properties and base/schedule bindings |
| Restore | Preview exact current/desired hashes and changed properties, require the current-state token, create an undo checkpoint, restore and read back |
| Recover | Resume an interrupted restore at verified content/property boundaries; preserve unexpected edits and retain both checkpoints |

Checkpoints cover 1–100 explicitly selected files, with a 32 MiB aggregate content/property
budget. They do not copy or restore `.svn` databases, rewrite history, undo commits
or updates, or reschedule adds/deletes/moves. Files marked `svn:needs-lock` require a locally held native lock for restoration.
A changed base, schedule, switched
path or external working copy requires fresh native review. New/untracked files,
pending additions, missing files and pending deletions can be checkpointed while
their scheduling remains unchanged. Properties on scheduled-deleted nodes are
left to SVN; the kit does not rewrite them.

Tree, property and binary conflicts are detected and preserved for a deliberate
native resolution. The kit never guesses a side. An interrupted individual write
or a concurrent edit that differs from the recorded states stops recovery for
review. A lock from a proven dead process on the same machine is recovered automatically.
An unknown or foreign owner remains blocked for review. Backups and journals remain available; no automatic cleanup destroys them.
If recovery is intentionally cancelled to keep current work, the agent can archive
the pending journal without changing project files or deleting checkpoints; no
manual deletion of kit state is required.
Local checkpoint hashes detect corruption; they are not signed completion evidence.
Git-backed task/session verification and Mendix model-write qualification are unchanged.

## Native scenario qualification

Run `npm run quality:svn` in the kit development checkout with `svn` and `svnadmin`
available. It fails if either tool is missing; it does not count skipped native
scenarios as a pass. A dedicated CI job installs the tools and runs the same suite.
The suite creates a local SVN repository and independent working copies, including
real text/property/tree conflicts, mixed revisions, switched and nested copies,
rollback/undo, interrupted recovery, stale previews, tampering, missing clients,
and the installed agent entrypoint. This is local SVN qualification, not evidence
of remote authentication, enterprise servers, or every desktop host/platform.

SVN behavior reference: [Subversion conflict resolution](https://svnbook.red-bean.com/en/1.8/svn.tour.cycle.html).
