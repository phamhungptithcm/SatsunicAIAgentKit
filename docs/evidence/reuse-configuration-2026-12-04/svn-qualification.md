# Native SVN qualification — 2026-12-04

The strict harness executed every previously skipped native SVN scenario against real local repositories and working copies.

- Result: **26 passed, 0 failed, 0 skipped** (11.99 seconds, excluding dependency installation).
- Coverage: the 24 previously skipped scenarios, one parser test, and one strict prerequisite assertion.
- Environment: Linux arm64 Docker; Node 22.22.2; SVN and svnadmin 1.14.2; dependencies installed using `npm ci` from the candidate lockfile.
- Candidate: `/private/tmp/ai-agent-kit-reuse-config-20261204`; host checkout mounted read-only and copied into disposable container storage.
- Prerequisite negative case: invoking the strict harness on the host without SVN exited 1 with an explicit required-tool message.
- Initial attempt: 25 passed, 1 failed, 0 skipped because the container could not resolve `better-sqlite3`. Installing the lockfile dependencies in the disposable container resolved that setup failure; no code or assertions were changed.

The earlier broad-suite result remains 637 passed and 24 skipped. This separate qualification closes those 24 execution gaps; it does not rewrite the earlier log or claim a single all-platform run. These tests exercise local SVN behavior, not remote server authentication, Windows/macOS native execution, or absence of every possible defect.

## Evidence

- [Successful strict run](svn-qualified.log)
- [Missing-tool rejection](svn-missing-tools.log)
- [Initial dependency failure](svn-initial-missing-dependency.log)
- [Machine-readable results and source hashes](svn-qualification.json)

## Previously skipped scenarios

| # | Scenario | Result |
| --- | --- | --- |
| 1 | SVN native status and diff include text, property, add/delete and special filenames | PASSED |
| 2 | SVN restore preserves preexisting edits, binary bytes, properties and permissions; undo works | PASSED |
| 3 | SVN checkpoint handles new, added, missing and scheduled deleted files without changing schedules | PASSED |
| 4 | SVN stale restore previews preserve concurrent changes | PASSED |
| 5 | SVN interrupted multi-file restore resumes and remains idempotent | PASSED |
| 6 | SVN interrupted restore refuses concurrent edits and retains both checkpoints | PASSED |
| 7 | SVN restore rejects changed base revisions and changed schedules | PASSED |
| 8 | SVN real text conflict is detected, reviewed, backed up and resolved without losing merged text | PASSED |
| 9 | SVN resolve rejects stale content and tree/property conflicts | PASSED |
| 10 | SVN paths, symlinks, hardlinks, metadata, oversized files and tampered backups fail safely | PASSED |
| 11 | SVN versioned runtime, storage symlinks and overlapping operations are rejected | PASSED |
| 12 | SVN agent runtime dispatch reaches native operations with no user CLI setup | PASSED |
| 13 | SVN real tree conflicts remain unresolved until native review | PASSED |
| 14 | SVN checkpoints reject nested working copies and switched files | PASSED |
| 15 | SVN checkpoints bind repository identity and detect hash corruption | PASSED |
| 16 | SVN native command failure preserves reviewed conflict content and artifacts | PASSED |
| 17 | SVN missing client and malformed native output fail without touching source | PASSED |
| 18 | SVN mixed revisions are reported per file and unchanged task files can still restore | PASSED |
| 19 | SVN install-to-use activates the installed chat runtime and reports native readiness | PASSED |
| 20 | SVN resumes after content/property mutation before journal cursor persistence | PASSED |
| 21 | SVN automatically reclaims a dead local process lock and preserves active/foreign locks | PASSED |
| 22 | SVN executable properties and permission changes restore together | PASSED |
| 23 | SVN needs-lock files cannot be restored by bypassing the native lock | PASSED |
| 24 | SVN recovery can keep current work and retire a blocked journal without deleting backups | PASSED |
