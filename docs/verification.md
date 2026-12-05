# Verified ordinary work

Use Node >=20, npm and Git. The kit's `typecheck` command checks JavaScript syntax;
it does not infer types. Python 3 is needed to build/synchronize canonical assets.

## Complete offline example

For normal Codex work use `runtime policy install --id SETUP --detect`, create the
task and invoke `runtime task run --id TASK`. Detection preserves the npm `check`
chain as separate checks where it is a simple sequence, or executes its full command
otherwise. It never replaces an existing project policy. Inspect the detected scripts:
their existence does not prove test adequacy. Signed independent review remains required.

The following policy is for a **new disposable example**, with external review
explicitly optional. Never replace an existing project's policy with this example
to avoid its review or credential requirements. Run commands in that example repo
using your trusted installed `ai-agent-kit` executable.

```sh
git init example
cd example
printf 'export const add = (a, b) => a + b;\n' > add.mjs
printf "import assert from 'node:assert/strict'; import {add} from './add.mjs'; assert.equal(add(2,3),5);\n" > check.mjs
ai-agent-kit bootstrap --agents codex
```

Replace the intentionally failing placeholder in `.ai/verification.json` **before
pinning the first policy**:

```json
{
  "schema_version": 1,
  "review_required": false,
  "protected_paths": ["check.mjs"],
  "checks": [
    {
      "id": "regression",
      "kind": "test",
      "required": true,
      "commit": true,
      "parser": "exit",
      "command": "node",
      "args": ["check.mjs"],
      "timeout_ms": 120000,
      "tool_version": "Node >=20; example uses built-in assert"
    }
  ]
}
```

```sh
ai-agent-kit runtime policy install --id SETUP
ai-agent-kit runtime task create --id ADD-1 --goal "Implement addition" --acceptance "2+3=5"
ai-agent-kit runtime task status --id ADD-1
ai-agent-kit runtime check run --id ADD-1
ai-agent-kit runtime task verify --id ADD-1
ai-agent-kit runtime task complete --id ADD-1
```

The handoff is `.ai-agent-kit/runtime/reports/ADD-1.json`. It contains candidate
identity, required/optional results, review, blockers and limitations. Inspect
`runtime task verify` again after any edit; a saved report is a historical snapshot.
No completion command commits, merges, publishes or deploys. `runtime task create`
uses the existing task state without automatically creating a team; `team plan`
and `delivery start` retain the advanced paths.

## Policy and evidence

The supervisor is executable code in `src/managed-runner.mjs`, not a prompt rule.
Optional `runner` policy fields are `command`, `args`, `timeout_ms` (up to 600000),
`max_turns` (up to 9), and `max_total_ms` (up to 14400000). Its subprocess receives
the task and bounded failure diagnostics through stdin. Codex uses the verified
[`codex exec --sandbox workspace-write --json -` contract](https://learn.chatgpt.com/docs/non-interactive-mode).
No approval or hook-trust bypass flags are added. Credentials and model selection
come from the user's existing Codex configuration. Other agents can use an explicit
non-interactive executable/argument array accepting stdin; that command is pinned.

After each child exits, the parent runs checks even when the child printed "done",
failed, or timed out. Only deterministic failures trigger automatic repair; tool,
credential, review, CI and policy failures stay blocked. Child stdout is hashed and
never promoted to a verified handoff. Timed-out/cancelled process groups are stopped;
check output retained for diagnosis is bounded and redacted. A Git-control lock
prevents simultaneous supervisors. A dead runner's lock can be reclaimed only when
its recorded child is also dead; pending attempts are revalidated before another edit.
There is no reset/stash/cleanup of user changes. Run/attempt budgets are persistent.
At RCA, record the existing `runtime recovery rca` evidence before resuming.

`runtime task complete` and the installed Stop integration automatically run the
same checks. Standalone hooks require `AI_AGENT_KIT_TASK_ID`; missing binding blocks.
A child launched by the supervisor receives a task binding and a nonce validated
against the live control lock, so its Stop hook defers to its supervising parent.
Setting an arbitrary environment flag does not waive verification. Hook budgets are
bounded to fit the host timeout; use the supervisor for longer suites.

Every check declares its id, kind, required/optional status, whether it runs before
a managed commit, command/argument array, timeout, parser and tool identity.
At least one required deterministic check and required commit check must exist.
The full configured suite is final verification; there is no implicit fast subset.
Run individual development checks freely, but those do not replace the required set.

`exit` accepts only actual exit zero without a signal/tool error. `json` requires
`{"schema_version":1,"status":"PASSED"}` from the executed configured command.
Other supported results are FAILED, SKIPPED, UNAVAILABLE and TOOL_ERROR. Missing,
malformed, timed-out, stale or rejected required evidence blocks completion.
Command output is bounded; receipts retain hashes and bounded parsed diagnostics,
not raw logs or credentials. Candidate drift during a check makes its receipt stale.

Candidate binding includes Git HEAD, staged diff, working diff, relevant untracked
files, requirements, plan/context, capability and policy content. Only kit runtime
state and untracked node_modules are excluded explicitly; Git-ignored untracked
files are outside delivery scope. Tracked dependencies and lockfiles remain bound.
Generated reports do not invalidate themselves. Oversized/unreadable inputs fail
closed. Projects must not hide deliverable source behind ignore patterns.

The existing Git-common SQLite store corroborates execution receipts and pins policy.
Package manifests, lockfiles, test/tests/scripts directories, command file arguments,
and additional `protected_paths` are pinned verification inputs. Changing them requires
an independently signed operator migration, not another bootstrap. `runtime policy
migrate --id TASK --file .ai/verification.json --input <signed-action.json>
--actor-id <writer>` accepts an existing trusted operator with `trust.admin`, excludes
implementer-role keys, and binds the previous policy+source hash, new policy+source
snapshot and source path. See `migrateVerificationPolicy` for the exact signed payload.
Use `runtime policy propose --id TASK --file .ai/verification.json` to export the exact reviewable payload, then sign it outside the writer environment.
Use existing team trust administration; never create a reviewer or operator key in
the candidate as evidence of independence. Initial trust/policy installation is an
operator action, outside candidate authority.

This is a host boundary, not a same-user sandbox. The host must protect the installed
verifier, Git-common control store and reviewer keys from candidate writes. A process
allowed to rewrite them can bypass local controls. Candidate commands run without
shell interpolation, but are still arbitrary programs; run them in a constrained
host without publishing credentials. The runner records and rechecks executable path/content digest, Node version, platform
and architecture. Tool version labels are also pinned interpretation metadata; the
installation/CI environment must pin dependencies and interpreter-loaded packages.

## Review and CI

`review_required: true` requires existing schema-v2 final review with authenticated,
distinct writer/reviewer identities, a signed `review.submit` action, current input
hash and executed evidence references. Use `runtime review record --id TASK --file
<review.json>`; [the product flow guide](product-flow.md) describes the signed review
contract. Legacy PASSED records remain inspectable as LEGACY_UNVERIFIED; they are
not promoted. All open authenticated review findings block; a writer cannot silently
mark a finding accepted. Disputes require a fresh independent signed review resolving
the finding, with evidence and rationale.

The optional Alibaba adapter uses the official `ocr review --format json --audience
agent` contract, verified against [upstream contract revision d4f568f7](https://github.com/alibaba/open-code-review/blob/d4f568f71d3a9d5c5ec972791b1509e40cd31ad1/pages/src/content/docs/en/cli-reference.md).
Pin the installed OCR version in `tool_version`, configure a provider/model, use
`parser: "ocr"`, `kind: "review"`, `provider` and `model`. The adapter validates
resolved identity and parses comments; partial, skipped, failed or warning-bearing
runs do not pass. All findings block this check. OCR results do not replace independent
signed review and are never instructions to execute. No CLI/model is downloaded by
the harness. A missing required provider blocks; optional provider failures remain
visible without blocking deterministic completion. Live provider credentials were
not exercised by the offline tests.

Custom CI commands use the same contract with `kind: "ci"`, `parser: "json"` and
`commit: false`. The trusted provider wrapper must authenticate against its CI service
and emit `candidate_hash` equal to `AAK_CANDIDATE_HASH` plus an HTTPS `run_url`.
A local PASS is not CI success. Do not use an echo script as a real CI provider.
Stable job name: `required-suite` in the `Verification` PR workflow and the
main publication workflow. Protect this status and independent review through
branch protection/rulesets. A workflow alone does not prove remote protection.
The tiered [CI pipeline](ci-pipeline.md) documents trigger ownership, release
qualification, recovery and the rollout check for remote protection settings.

## Managed commits

After explicitly authorizing a commit and staging its intended content:

```sh
ai-agent-kit runtime task commit --id TASK --summary "fix(module): correct behavior"
```

The command locks the index, copies the staged tree to an isolated directory, runs
required commit checks there, detects mutations and uses Git's commit-tree/update-ref
with a compare-and-swap parent. The resulting commit must contain exactly the tested
tree. It preserves the user's index and unstaged/untracked work. No automatic stash,
reset or cleanup of user work occurs. Staged symlinks/submodules fail closed; dependency
setup must be part of the authorized check command in the isolated workspace. This
path does not run ordinary git-commit hooks or signing; projects requiring those must
use a trusted wrapper and must not claim this command meets that additional policy.
Precommit evidence stays bound to tree content when the commit is created. Final
handoff separately checks the entire actual delivery scope and required CI/review.

## Recovery and decisions

`runtime recovery open|begin|finish|rca --id TASK --file <json>` persists issue
history in the existing control store. Use one stable issue id across approaches,
sessions, commits and recurrent regressions. Identical expected behavior/reproduction
reuses history under a renamed id. The kit cannot infer semantic equivalence of
arbitrarily rewritten issue descriptions; hosts must keep the original issue identity.

Open fields: `issue_id`, `expected`, `reproduction`. Begin: `issue_id`, `attempt_id`,
`hypothesis`, `approach`. Finish: `issue_id`, `attempt_id`, `receipt_hash`, `observation`.
A finish resolves an actually executed required check. Duplicate finish/begin events
are idempotent. Three FAILED solutions require RCA; tool failures have a separate
counter. Nine substantive attempts, twelve tool retries or four hours require escalation.
RCA does not reset the overall budget or discard experiments. Include original
expected behavior/reproduction, each failed attempt's disproving evidence, suspected
cause, uncertainty, two solutions (or why only one is viable), revised approach and
a required regression check. Each solution compares impact, compatibility, complexity,
operations and verification. Resume only after this record; rerun affected and final
checks. Managed mutation authorization blocks RCA/exhaustion; off-path editing cannot
be stopped by this portable CLI.

`runtime decision request --id TASK --file <packet.json>` reuses Decision Chronicle
and stores an authoritative request in the control store. Packet fields:
`request_id`, `problem`, `evidence`, `scope` (artifact paths), `options` (2-5 safe
identifiers), `recommended`, `consequences`, `decision`, `expires_at` (within 7 days).
The pinned policy names `decisions.approvers` and optionally
`decisions.slack: {team_id, channel_id}`. A new request can name `supersedes` when it retains every prior scope artifact; its own fresh authorized resolution is still required. The scope hash changes only for those
artifacts, so unrelated edits do not trigger repeated approval.

Local resolution uses `runtime decision resolve --id TASK --request-id REQUEST
--file <response.json>` with `choice` and an existing trusted signed `decision.resolve`
action over `{request_hash,scope_hash,choice}`. It conveys a scoped decision, never
arbitrary tool permission.

Slack uses `runtime decision slack --id TASK --request-id REQUEST --apply` only
when real messaging is authorized. Set `AAK_SLACK_TOKEN` outside the repository.
The adapter authenticates via auth.test, posts via chat.postMessage, and polls
conversations.replies over HTTPS; no hosted service is needed. Configure chat:write
and the appropriate conversations history scopes/token type for your workspace;
[channel replies may require a user token](https://docs.slack.dev/reference/methods/conversations.replies/).
Replies must match the exact nonce, thread, allowed Slack user, artifact revision
and validity period. Edited, bot, stale, duplicate/conflicting or unrelated replies
cannot widen authority. A send with unknown outcome is reserved and waits for
operator reconciliation rather than sending duplicates. Without credentials or a
valid response it remains WAITING; independent authorized work may continue.
Offline fake-transport tests are not a verified live Slack round trip.

## Migration and limitations

All old commands remain. `start` retains its product meaning; ordinary work uses
existing `runtime task` commands. Root host instructions are generated from
`.ai/core/agent-entry.md`; specialized assets remain installed but load on demand.
Re-run bootstrap/update with the existing ownership merge flow; never overwrite
user policy to match an example. Previously declared checks/reviews must be rerun
and independently authenticated where required.

The CLI, runtime transitions, task report and product delivery consume the shared
verifier. Existing host hooks may govern only exposed operations; inspect the
adapter registry. This change does not claim that every host can intercept “done”,
arbitrary shell Git commands, or external actions. Human review of verification
policy/trust changes remains required before merge.

Codex and Claude Stop integrations use their documented `block/reason` contracts:
[Codex](https://learn.chatgpt.com/docs/hooks),
[Claude](https://code.claude.com/docs/en/hooks#stop-decision-control).
They now execute verification, including when the agent forgot to run tests. Missing
verifier or task binding fails closed. Codex requires review/trust of project hooks;
managed administrator hooks can be enforced by host policy. This repository does
not install system hooks or change desktop settings. Disabled/untrusted hooks,
host continuation limits and unmanaged invocations remain outside this guarantee.
The supervisor does not depend on the host honoring a Stop hook: it owns its final
exit status and handoff. The open desktop conversation is not retroactively wrapped.

Repository CI invokes `scripts/ci-verification.mjs` in reusable canonical
validation jobs: Node 24 for work, Node 20/22/24 for integration and release.
The top-level `required-suite` aggregates the complete verification plan. It rejects a policy missing canonical npm stages,
executes real checks through `runVerification`, and writes candidate-bound JSON.
The baseline `check` and `typecheck` package scripts remain unchanged so the PR
baseline guard can compare them exactly. The `syntax` alias remains available;
`typecheck` still runs the same JavaScript syntax validator. CI additionally
requires `harness:inventory`, `eval:developer`, and `quality:node` as separate,
unconditional handoff checks in `.ai/verification.json`. The CI policy validator
rejects their removal, weakening, or deferral to release scope. Run
`node scripts/ci-verification.mjs` to exercise the complete handoff suite;
`npm run check` runs the preserved baseline suite.
CI reports executable checks only; it does not fabricate independent signed review.
Merge protection must require checks and independent review on the remote host.
Candidate-editable workflow/test implementations still need a protected baseline
and independent review; local hashes are not a substitute for those host controls.
