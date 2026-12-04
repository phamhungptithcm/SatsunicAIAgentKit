# Install-to-use bug hunt

Date: 2026-12-04. Unpublished candidate on the v2.1.0 baseline.

This campaign exercises the journey instead of assuming that passing component
tests means a user can finish a task. It found seven additional issues and fixed
them. The final native journeys perform task binding through actual host tool
calls; the controller no longer binds the task for this mode.

## Findings and fixes

| ID | What the user would experience | Fix and evidence |
| --- | --- | --- |
| J01 | A fresh install registers optional MCP commands that are not installed; opening the host can produce startup errors. | Omit absent integrations. Reinstall discovers newly available tools and retires only unchanged, previously owned defaults. Preserve custom servers. J01/J08/J09 tests. |
| J02 | First npm installation runs postinstall before the lockfile exists, so known test scripts become an unconfigured placeholder. | Detect a proposed pipeline during bootstrap without requiring the not-yet-written lockfile. Do not pin or approve it; strict operator detection still requires a lock. J02 and real packed npm lifecycle assertions. |
| J03 | Ordinary quoted Codex tables trigger a merge conflict and force manual config editing. | Parse quoted key paths, preserve values and comments, and merge into the existing table without duplicates. J03. Multiline TOML still returns a specific conflict instead of guessing. |
| J04 | Broken settings produce a bare JSON exception without telling the user which file to repair. | Name the exact host configuration file, roll back installation changes and retain the original. J04. |
| J06 | An invalid task command tells the user to reinstall a healthy runtime. | Separate module-load recovery from operation errors. An unsupported command no longer suggests cache repair. J06. |
| J07 | Damaged installation metadata causes an opaque parse failure, including during npm reinstallation. | Stop before writes, name installation.json and explain backup restoration. Preserve the damaged file for recovery. J07. |
| J10 | Codex's default workspace sandbox rejects task creation with EPERM on .git control state. Previous externally-bound fixtures missed this. | Trusted PreToolUse handles bounded task intake; the sandboxed CLI only reads its exact short-lived result. Git control state stays protected, and native permissions are not auto-approved. Native Codex journey and bridge negative tests. |

J05 verifies that one reinstall repairs a missing launcher while preserving a
customized skill. The bridge cannot start a worker, change policy, approve an
edit, sign a review or access a different target. Its result is matched to the
canonical repository, session and exact argument list, expires after 30 seconds,
and is read from protected Git metadata. Invalid, stale, cross-session and
symlinked results are rejected. It is a task-intake result, not a completion or
authorization receipt. Advanced governance commands keep their existing operator
boundary.

## Scenario matrix

| Stage | Executed scenario | Result |
| --- | --- | --- |
| Install | Fresh repo; optional tools absent; default hooks; preserved existing settings | PASS |
| npm lifecycle | Initial install before lockfile; all seven progress steps; DONE; detected project test command | PASS |
| Config | Quoted TOML table; disabled hooks; custom MCP wrapper; malformed JSON | PASS with preservation or actionable rollback |
| Repair | Missing launcher; customized skill; stale owned MCP registration | PASS |
| Errors | Invalid command; damaged installation metadata; shell injection; wrong/expired/symlinked bridge result | PASS, correct rejection |
| Claude | Installed kit → native Bash task intake → native Read → native Write → Stop | PASS: 4 scripted responses, 1 verification, 1 completion |
| Codex | Installed kit → sandboxed task intake → native read → native apply_patch → Stop | PASS: 4 scripted responses, 1 verification, 1 completion |
| Existing workflows | Bootstrap, routing, session ownership, review constraints and package smoke | PASS |

[Native results](assets/benchmarks/install-to-use-native-2026-12-04.json) and
[validation record](assets/benchmarks/install-to-use-validation-2026-12-04.json)
record the scope and outcomes.

The initial eight journey tests reproduced six failures; the two preservation
cases passed. All ten final journey tests pass. The full package check passed
474 tests, evaluations, adapter conformance, evidence integrity, supply-chain,
build and packed installation. After adding the Codex bridge, 34 focused
journey/session tests and 80 bootstrap/routing tests passed; the final ten-case
journey suite and lint/syntax/build were rerun after the last parser refinement.
Counts overlap and must not be added together.

## User effort and evidence limits

For the exercised path, users install once, open/trust the host and describe the
task. The agent handles internal task IDs and control commands. The fixes remove
unnecessary MCP setup, pipeline re-entry, ordinary quoted-table edits and false
reinstallation advice. No production measurement of total user effort is claimed.

Native tests run Codex CLI 0.155.0 and Claude Code 2.1.81 on macOS against a local
scripted provider. A fixture operator supplies the approved edit scope and pins a
small test policy with no independent review requirement; those fixture choices
are not changes to production defaults. Claude's fixture explicitly permits its
three test tools; Codex retains workspace-write sandboxing and normal hook trust.
There is no controller-side task binding in journey mode and no paid model call.
These are protocol and behavior checks, not natural-language model evaluation,
Windows/Linux/Desktop qualification or cost evidence.

Legitimate setup remains explicit: install/sign into the host, accept its trust,
and establish real project checks and the required reviewer. npm can hide
successful lifecycle output; --foreground-scripts exposes the seven steps.
Corrupt metadata needs a known-good backup; unsupported multiline TOML needs a
reviewed merge. The installer does not pretend those cases succeeded.

The native run also emits host notices about skill-description budgeting and
Codex clamping its SessionEnd timeout. Neither prevented these journeys or required
a recovery step. The harness records them as host notices, not application crashes.

The campaign also corrected three fixture errors: matching text output as JSON,
attempting Claude Write before Read, and treating a trailing newline as a failed
text edit. Those are harness fixes, excluded from the seven product findings.
