# Review hardening and installation experience

Date: 2026-12-04. Baseline: v2.1.0 (`aaad463`). These changes are an unpublished
candidate; they do not alter the published tag or claim production approval.

The installer now completes seven visible stages, checks the installed runtime,
preserves existing host settings and skill edits, and prints DONE with a saved
report. Daily use remains inside the agent conversation. Both Codex and Claude
README installation commands remain unchanged.

## Installation contract

1. Check Node, Git and the target repository.
2. Merge the selected host configuration and preserve existing settings.
3. Install skills, rules and a version-bound internal runtime entrypoint.
4. Check optional search tools; use native search when unavailable.
5. Execute local runtime and guard probes, including offline resolution.
6. Validate file preservation and report verification readiness.
7. Save the report, then print DONE, counts, backups and concrete next steps.

[Actual installation output](assets/benchmarks/installation-progress-2026-12-04.txt)
shows a fresh fixture with optional indexes unavailable. The installation finishes;
verification setup and host connection remain explicitly separate. Reports include
created/updated/preserved files, preserved customizations, selected hosts, probe
results, detected project checks and remaining actions. A failed transaction
reports its step and rolls back installation file changes.

A project `npm install` runs activation through postinstall. Add
`--foreground-scripts` to see npm lifecycle progress live; npm controls whether
successful lifecycle stdout is shown. A report is saved even when npm hides it.
Scripts disabled by npm cannot activate the kit; the documented bootstrap command
is the recovery path. Reinstallation repairs the selected adapters rather than
silently skipping activation.

The kit installs its own resources and detects supported test/build commands.
It does not install global host applications, sign into accounts, accept host
trust, invent an independent reviewer, or approve its own verification policy.
Each of those remaining steps has an action in the report. Complex TOML that
cannot be merged safely produces an explicit conflict and rollback.

## Finding closure matrix

| Finding | Implemented change | Regression evidence |
| --- | --- | --- |
| F01: guards auto-approve native permissions | Successful guards return no permission decision. Codex uses supported output fields. | Node/Python parity; installed-script tests; native edit/command denials |
| F02: relative path scope escape | Resolve canonical parents, reject traversal, external and dangling symlinks, foreign-platform paths; check every patch/move target. | In-scope positive case and traversal/symlink/move negative cases |
| F03: review interpreted as implementation | Keep read-only constraints separate from topic keywords and enforce them in routing and action authorization. | EN/VI review/explain/negation cases; write rejected |
| F04: mandatory context silently omitted | Any missing mandatory core, skill or task fact blocks the pack. | Required skill/fact budget boundary cases |
| F05: status reruns successful verification | Reuse candidate/requirements/policy-current evidence even after a tool reactivates the session. | Interleaved Stop/status/tool; source edit still rechecks |
| F06: concurrent reader locked out | Permit named read tools and an exact bounded Git status grammar; keep arbitrary shell as a writer. | Second-chat status passes; shell expansion/redirection/mutation denied |
| F07: optional index failure blocks authorized work | Allow sufficient DEGRADED evidence and distinguish doctor degradation from missing authority. | Approval and installed-doctor cases with indexes absent |
| F08: correction retains stale skill | Recompute intent, constraints and skill on correction without resetting task history. | Fix → review → fix; routing and action permissions agree |
| F09: existing host config blocks install | Structured JSON/TOML merge preserves user values, permissions, MCP and unrelated hooks. | Existing Claude/Codex config and repeated-install checks |
| F10: reinstall overwrites edited skills | Use ownership hashes and canonical baselines; preserve edits or report conflict. | Edited generated skill survives two reinstalls |
| F11: default hooks require an unchecked Python alias | Codex/Claude hooks use a Node launcher; setup executes local probes. | Empty-PATH guard test, installed preflight, packed installs and native host guards |
| F12: post-npx commands resolve the wrong package | Internal entrypoint binds to the installed runtime; preserves nonzero exit codes and gives recovery on missing runtime. | Offline version lookup; blocked-command exit; external package layout with spaces |

F06 deliberately supports a small safe shell grammar, not arbitrary shell or all
MCP tools. Codex requests the bounded command explicitly because rewriting input
requires allow; Claude can supply updatedInput without granting permission.
F01 native negative controls prove guard dispatch, while no-allow assertions
prove the kit's output contract; they are not a recording of every interactive
native permission prompt.

## Design improvements

| Review item | Delivered | Evidence boundary |
| --- | --- | --- |
| D01: late protected-policy surprises | Intake exposes protected roots, changed paths and migration action before implementation. Existing signed migration stays intact. | Regression additions still require exact independent approval; no production policy was re-signed |
| D02: heavy or conflicting skill process | Short fix/feature workflows, detailed references on demand, delegation only when authorized and useful. | Canonical skills validated and host copies regenerated; not a human usability study |
| D03: mandatory context overhead | Move long procedural detail into conditional guides, retain authority/quality/evidence invariants. | 9,238 → 5,656 estimated units (38.8% lower); character estimator, not billed tokens |
| D04: incomplete default-hook harness | Load full defaults; real Write/apply_patch and destructive shell calls must receive specific guard denials. | Native macOS CLI protocol evidence; controller binds the task, scripted provider replies |
| D05: unsupported cost claims | Three-arm outcome aggregator for bare host / v2.1.0 / candidate includes failed/blocked attempts, setup, review and rework; missing usage remains unknown. | Measurement tooling and tests delivered; no fabricated real-model productivity or cost result |

[Context measurements](assets/benchmarks/hardening-context-2026-12-04.json) and
[native host results](assets/benchmarks/native-hardening-2026-12-04.json) retain the
scope of each observation. The existing README chart still measures duplicate
verifier calls only.

## Verification

- Full Node suite: **465/465 pass**, zero failures or skips on the final rerun.
- Final installed-chat suite: **24/24 pass**, including host-compatible missing-runtime output.
- Routing/intent/memory evaluations, adapter conformance, capability coverage,
  policy/system-design/team evaluations, evidence integrity and supply-chain checks pass.
- Lint, syntax validation, build and clean packed npm installation smoke pass.
- Native Codex CLI 0.155.0 and Claude Code 2.1.81: full-default guards and bounded
  failed verification pass. Claude review-pending and Codex help/pass cases also pass.
- Native tests use a loopback scripted provider, without paid model calls. They
  do not qualify other OS versions, desktop behavior, real model quality or billing.

[Verification record](assets/benchmarks/hardening-validation-2026-12-04.json) summarizes the final checks.
The source-maintained harness inventory includes the new hardening suite (40 mapped test files). There
are no release, push, account or production permission changes in this candidate.

Protocol references: [Codex hooks](https://developers.openai.com/docs/hooks),
[Claude PreToolUse](https://code.claude.com/docs/en/hooks#pretooluse-decision-control),
[npm lifecycle output](https://docs.npmjs.com/cli/v11/using-npm/scripts/).

Follow-up: [install-to-use bug hunt and native tool-driven task binding](install-to-use-hunt.md).

Follow-up: [writing review for plans, updates, reports, and final responses](writing-review.md).
