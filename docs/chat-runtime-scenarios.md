# Embedded chat runtime: scenario matrix and adversarial review

Validated on 2026-12-02 against baseline `e93a60c513670047ece6a6cabfabf32ce7ad7e00`.
The user stays in their chosen coding agent. Commands below are source-checkout harness/operator
interfaces, not steps the kit asks the end user to perform.

## Acceptance contract

SessionStart registers `(canonical workspace, host, session ID)` in the existing
Git control store. Internal `work` routing binds the task from `CODEX_THREAD_ID`
or the Claude session environment. Stop resolves its own event's session ID.
There is no repository-wide latest-task fallback and no need to export task IDs
into the already-running parent host.

The active conversation uses **native host permissions**, existing implementation
and command-policy hooks, session ownership, recovery checks and completion
verification. It does not silently acquire an advanced governed capability.
Explicit legacy workers with `AI_AGENT_KIT_TASK_ID` retain the existing capability
gateway and supervisor-token verification. Session IDs identify conversations;
they are not credentials. The installed verifier and Git control store still
need host protection from candidate writes.

Ending a chat turn is distinct from completing an engineering task. A missing
review or dependency must end the turn with a visible blocked result; repeatedly
asking the model to continue cannot produce the missing authority.

## Executable scenarios

All IDs correspond to named cases in `test/chat-session.test.mjs`. S01 and S02
run once for each host. The December 4 hardening adds the F05/F06 follow-up case, giving 24 tests.

| ID | User/reviewer scenario | Observable acceptance |
| --- | --- | --- |
| S01 | Ask what the kit can do | No task, worker, checks or retry budget consumed |
| S02 | Finish an ordinary fix; Stop fires twice | Real checks, one completion receipt, no duplicate verification turn |
| S03 | Two conversations use one workspace | No task theft; second writer blocked; read-only help continues |
| S04 | Resume, compact or fork a conversation | Resume retains binding; fork does not inherit another chat's task |
| S05 | Missing session, forged task environment or malformed identity | Reject mismatch; never guess latest task |
| S06 | Same session string in two repositories; wrong event cwd | Workspace isolation; wrong-root event rejected |
| S07 | Interrupt, then resume | Preserve task and retry history; no verification while interrupted |
| S08 | Change code after a successful Stop | Invalidate old evidence; execute fresh checks |
| S09 | Checks pass but independent review is absent | No completion receipt; no additional model or check loop |
| S10 | Check fails, then host repeats Stop unchanged | At most one repair continuation; changed patch can be verified again |
| S11 | Unbound read-only shell versus unbound source edit | Unchanged help can finish; mutation cannot claim verified completion |
| S12 | Finish one task and start another in the same chat | New task allowed; old task ownership is retained |
| S13 | Claude publishes its shell environment | Safe session ID; preserve earlier variables; missing binding rejected |
| S14 | Malformed, array or oversized hook stdin | Reject bounded input; no state mutation |
| S15 | Run installed hook scripts as subprocesses | Parse host stdin; preserve native approvals; no invalid Codex output field |
| S16 | Remove runtime dependency | Visible terminal blocked result, no endless Stop continuation |
| S17 | Agent invokes the internal work router | Bind automatically without modifying parent environment or spawning worker |
| S18 | Explicit legacy worker launch | Bind configured task and preserve existing supervisor path |
| S19 | SessionEnd after a completed task | Completed status survives; next task can start on resume |
| S20 | Unbound second chat attempts Write while first owns workspace | Deny Write; permit Read through native host permissions |
| S21 | Protected checks change; operator signs migration | Reject writer, stale and replayed signatures; accept exact independent fixture approval |

Existing suites additionally cover persistent budget exhaustion, three failed
patches requiring RCA, supervisor locking, timeouts, corrupted receipts, source
drift, independent review assurance and candidate-bound CI. The source-maintained
`scripts/harness/matrix.json` maps this new suite so CI cannot silently omit it.

The bootstrap suite and packed-install smoke also execute the installed
SessionStart, permission gateway and Stop scripts for both hosts from a fresh
repository without `package.json` or `node_modules`. This covers the external
package layout used by `npx`, plus idempotent bootstrap and update planning.

## Native host protocol qualification

[Recorded native-host results](assets/benchmarks/native-chat-2026-12-02.json) retain each scenario and observed Stop outcome.

`scripts/reference/chat-hosts.mjs` launches the installed CLI binary with a fresh
configuration and loopback HTTP provider. Provider replies are scripted; the
host itself discovers and executes the installed SessionStart and Stop scripts.
The current fixture enables the complete default hook configuration, including the command and implementation guards. The historical recorded results above used the three bridge hooks only. Both hosts support `--mode guards`: Claude sends Write/Bash, Codex sends apply_patch/exec_command requests and requires the native host to return each guard-specific rejection before passing.
Each successful text-only scenario requires an observed `chat.stop` audit event for every
scripted response; guard scenarios require one Stop after two tool rejections; a skipped Stop hook cannot pass merely because no checks ran.
For engineering scenarios the fixture controller binds a task to the session
actually reported by the host. S17 separately verifies the production router's
binding. This distinction avoids claiming a scripted provider behaved like a
real coding model.

| Host / version | Help | Passing checks | Failing checks | Review pending |
| --- | --- | --- | --- | --- |
| Codex CLI 0.155.0 | PASS: 1 response, 0 checks | PASS: 1 response, 1 verification, 1 completion | PASS: 2 responses, 1 verification, 0 completion | PASS: 1 response, 1 verification, 0 completion |
| Claude Code 2.1.81 | PASS: 1 response, 0 checks | PASS: 1 response, 1 verification, 1 completion | PASS: 2 responses, 1 verification, 0 completion | PASS: 1 response, 1 verification, 0 completion |

Codex fixture hooks were reviewed and trusted in the normal host UI. No hook-trust
or permission-bypass flag was used. Existing user configuration and credentials
were not changed. All provider responses came from loopback; no paid model calls.
These results qualify hook behavior on the listed binaries. They do not measure
real model quality, billed costs, desktop rendering or other host versions.

To reproduce from a source checkout, build the package and run the scenario suite. For native hosts use
`node scripts/reference/chat-hosts.mjs --host claude --mode help` and the other
documented modes (`pass`, `fail`, `review`, `guards`). For Codex, first use `--prepare`,
review its complete default fixture hooks in the isolated configuration's normal `/hooks`
UI, then supply the emitted directory with `--fixture`. Use a new fixture when
changing review policy; fixture keys must never become production trust keys.

## Bugs found and fixed

| Finding | Consequence | Fix / regression |
| --- | --- | --- |
| Stop relied only on parent process environment | Chat could create a task but its hook stayed unbound | Host-session registry and internal router binding; S01–S07, S17 |
| Unbound gateway returned explicit allow | Could override the host's normal permission handling | Return no permission decision for native-chat actions; S15 |
| Gateway emitted `continue: true` for Codex PreToolUse | Codex can reject this shape and continue the action | Remove unsupported field; S15 |
| Every blocked Stop asked the model to continue | Missing review/tooling could produce useless model turns | Terminal blocked output for prerequisites, bounded repair; S09–S10, native fail/review |
| Repeated successful Stop reran checks | Wasted check and retry budget | Reuse only candidate-current verified evidence; S02, S08 |
| SessionEnd overwrote COMPLETE with INTERRUPTED | Next task in the resumed chat could be rejected | Preserve completed status; S19 |
| Optional Codex env detection assumed Git existed | Broke route/clarification on fresh non-Git targets | Optional detection preserves existing discovery; full routing regressions |
| New hook absent from package manifest / old validator assumptions | Incomplete or rejected installed kit | Update canonical manifest and installed-hook validation |
| New test suite absent from coverage inventory | Harness could not account for added scenarios | Add explicit source-maintained matrix row |

This is an adversarial implementation review with executable negative cases. It
does not impersonate a separately authenticated reviewer or signer. S21 proves
the signed-migration mechanism using isolated fixture identities; it does not
approve the implementation checkout's protected-source migration.

## Historical December 2 evidence and rollout

| Verification | Result |
| --- | --- |
| Full package pipeline | PASS: lint, syntax, 455/455 tests, evaluations, adapter conformance, release-evidence integrity, supply-chain, build and packed-install smoke |
| Final chat scenario suite | 23/23 PASS, including final Stop audit instrumentation |
| Native bridge scenarios | 8/8 PASS; every scripted response has an observed Stop event |
| Developer routing evaluation | 7/7 PASS |
| Node reference workload | Baseline PASS and all 5 seeded regressions detected |
| Harness coverage inventory | 46 rows, 39 mapped test files |
| Configuration validation / patch whitespace | PASS |

Validation combines the full package pipeline with focused rechecks after the
final Stop audit instrumentation. No new model-quality or cost benchmark is
inferred from these checks.

Keep normal host setup/trust as a one-time step. Reload existing sessions after
upgrading the installed hooks. Old sessions without SessionStart must not be
silently assigned a task. Preserve the old policy snapshot, propose the exact
protected-source delta, obtain its independent signature, and migrate through
the existing verifier. Do not delete the store or bootstrap a replacement merely
to turn a blocked result green.

No commit, push, release or global host configuration change is performed by
these tests. Savings claims require repeated real-model trials measuring accepted
changes, including failures and review/rework; scripted usage counters are never
used as billing or productivity evidence.

Protocol references: [Codex hooks](https://learn.chatgpt.com/docs/hooks) and
[Claude hooks](https://code.claude.com/docs/en/hooks). The documented Stop semantics
are why a blocked engineering task can end its chat turn without issuing a
verified-completion receipt.

## December 4 hardening

[Hardening review and closure matrix](review-hardening.md) records the current
implementation and tests. [Full-default native results](assets/benchmarks/native-hardening-2026-12-04.json)
include actual command and edit guard rejections on both hosts. Codex uses a
minimal local model catalog to expose its normal freeform patch tool to the
scripted provider; no user model cache, login credentials or production trust is copied.

Codex cannot rewrite PreToolUse input without an explicit allow. Its adapter
therefore requests the bounded Git status command directly, preserving native
permissions; Claude can return updatedInput without an allow decision. Codex
prerequisite failures use systemMessage without unsupported continue/stopReason
fields. A stopped chat still has no verified completion when its task is blocked.

Follow-up: [install-to-use bug hunt and native tool-driven task binding](install-to-use-hunt.md).
