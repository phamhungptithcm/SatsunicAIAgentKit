# Verification simplification execution record

Baseline: SatsunicAIAgentKit `c2d4a2ca18ca9a00c5fe7963527a2309e9e15dc8`, separate checkout; original fresh checkout untouched. Node ES modules, npm lockfile, node:test, existing SQLite control store. No application framework introduced.

| Action | Scope | Reason |
| --- | --- | --- |
| Keep | governed tasks, delivery receipts, signed review, trust store, ownership-aware bootstrap | Existing public contracts and useful enforcement |
| Merge | completion decisions and candidate bindings | Generic transition accepted legacy declared review while product flow required authenticated review |
| Remove | duplicated README capability rows and long default entry text | Canonical manifest and linked guidance already exist |
| Make optional | product discovery, team planning, external review and Slack setup | Ordinary fixes need executable checks without product discovery |
| Add | pinned verification policy, executed checks, staged commit verification, persistent issue/RCA, authenticated decisions | Missing executable obligations |

Sequence: baseline and regression reproduction; consolidate verifier and trust boundary; recovery and transport adapters; concise entry and public workflow; behavioral tests, build and packed smoke; full baseline suite and honest remaining gates.

Trust boundary: host/operator protects the installed verifier and Git common control directory from candidate writes. Repository JSON hashes alone are not proof. The kit cannot enforce isolation against arbitrary same-user processes or an agent allowed to rewrite its trusted installation/control directory. CI must use a protected baseline and no publishing credentials for candidate execution. Changes to trust obligations require independent review; local tests cannot approve this change.

Evidence logs are outside the candidate in `/private/tmp/aak-*.log`. See final results below as validation progresses.

## Implementation and validation record

Implemented the shared completion decision in `src/verification.mjs`, using existing
delivery evidence, signed identities and the Git-common control store. CLI completion,
runtime review/release transitions, product delivery, reports and the Claude Stop
integration now consult that decision. Managed commits test an isolated staged tree.
Persistent issue records enforce three substantive failed fixes, RCA and bounded
tool/no-change retries. Signed local decisions and authenticated Slack transport share
the existing decision history. Bootstrap seeds user-owned policy without replacing it.

The legacy-PASSED regression was reproduced before the fix (missing expected exception
in `/private/tmp/aak-legacy-regression.log`). It now blocks enforced completion while
remaining inspectable. Other concrete fixes cover fabricated receipts, caller-supplied
parsers, weakened staged tests, check-script changes without operator migration,
workspace/thread/replay checks, and unchanged failures incorrectly counted as fixes.

Baseline `npm run check` reached packed installation, then failed on sandbox DNS
(`registry.npmjs.org`); no baseline application test failure was observed. Subsequent
network-authorized runs exercised package installation. The latest focused suite passed
22/22 tests; the preceding full run passed 324/324 tests and all evaluations,
conformance, release evidence, supply-chain checks and build, then exposed the repeat
bootstrap policy conflict. That ownership bug is corrected in this candidate. The final
full-suite result and exact candidate are recorded outside source in
`.ai-agent-kit/runtime/verification-handoff.json`, with log hashes, to avoid making the
report change the candidate it describes.

Reproduce measurements with `node scripts/measure-default.mjs`. Comparable scaffold
inventory: 975 to 977 files (advanced capabilities retained). Root instruction UTF-8
bytes: AGENTS 11,304 to 3,301; CLAUDE 8,879 to 3,301; GEMINI 1,362 to 3,335;
CONVENTIONS 1,591 to 3,301. These are per-entry bytes, not tokens or a claim that all
adapters became smaller. Bootstrap remains one command; explicit policy pinning,
execution and verified handoff add real obligations. Product discovery and team
planning are optional on the ordinary CLI path.

Compatibility: public advanced commands remain; legacy declared review no longer
satisfies authenticated completion. Configure/pin real project checks and rerun them.
Existing protected policies/check implementations change only through signed operator
migration. See `docs/verification.md` for the tested workflow and migration contract.

Review performed during implementation covered requirements, failure paths, error
handling, compatibility, trust boundaries and package behavior. This is writer review,
not independent authenticated approval. Merge readiness remains blocked on a trusted
independent reviewer of this exact patch. No trusted reviewer configuration exists in
this checkout; fixture signing keys are test data only. Remote CI for this uncommitted
candidate, live Alibaba OpenCodeReview and a live Slack round trip are unrun. Read-only
GitHub inspection found strict required checks `Validate on Node.js 20` and
`Validate on Node.js 24`, admin enforcement enabled, zero required approving reviews,
and no repository rulesets. The added `required-suite` job is not yet required by
branch protection. Raw responses are `/private/tmp/aak-remote-protection.json` and
`/private/tmp/aak-remote-rulesets.json`; no remote setting was changed. No real external
messages, commits, pushes, publishing or deployment were performed. Optional provider
contracts were checked against official documentation; their tests use offline fixtures.
The installed host and protected CI baseline must enforce verifier/store isolation;
arbitrary same-user processes and unmanaged commands remain outside local enforcement.

## Follow-up: automatic pipeline ownership

The first implementation gated managed completion but still depended on the agent
invoking verification. The follow-up moves execution to `runtime task run`: a
parent process launches the pinned agent and owns the automatic check/repair loop,
exit status and handoff. Plain agent output is never a success receipt. Actual
check failures feed the next bounded turn; three changed failing patches require
the existing RCA checkpoint. Process failure, timeout, missing tools, required
review/CI, decisions and policy drift stay blocked. Recovery records and total
turn/time budgets survive restarts; locks prevent simultaneous writers.

`runtime task complete` and Codex/Claude Stop now execute checks themselves. Missing
task binding blocks. A supervised child's hook can defer only with the nonce bound
to its live parent/child control lock; the parent still verifies after exit. Changed
requirements during execution block handoff. Project hook trust remains a host
setup requirement; this work does not install a system hook or wrap an already-open
desktop chat. Official Codex hooks and non-interactive contracts were fetched and
checked against the installed CLI help; no model or approval bypass is hard-coded.

The actual repository pipeline is `.ai/verification.json`; npm projects can install
their detected real commands with `runtime policy install --id SETUP --detect`.
Existing policy is preserved. `scripts/ci-verification.mjs` uses the same executor
and rejects deletion of canonical package stages. Existing Node 20/24 CI jobs and
the added job invoke it. Their YAML is local until published; remote protection has
not been changed. CI check success does not impersonate independent signed review.

New subprocess/CLI tests exercise a worker that claims completion without testing,
automatic retry with real diagnostics, RCA/resume, persisted budgets, timeout and
nonzero exit, check/requirements tampering, required independent review, concurrency,
missing binding, forged supervisor token, npm detection, and CI stage deletion.
The first full follow-up run passed 333/334 tests; the failure was a secret-scanner
false positive on an environment-variable expression in the hook. The expression
was rewritten without weakening that scanner, and configuration validation passed.
Final source/CI/packed results supersede that intermediate run in the ignored
handoff report. Offline worker processes test runner enforcement; no live model,
Slack message, provider review, remote push or production deployment is claimed.
