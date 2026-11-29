# How the harness works

AI Agent Kit separates guidance for the coding agent from the code that verifies
its work. This diagram describes the **2.0 managed task workflow**, after a user
has configured a worker and verification policy. Installation reports readiness;
it does not start this loop.

[![AI Agent Kit harness workflow](assets/readme/harness-workflow.png)](assets/readme/harness-workflow.svg)

## Guidance and execution

| Part | Responsibility | Source |
| --- | --- | --- |
| Skills | Task-specific methods, examples, and specialist guidance used by the host/worker | [Canonical skills](../assets/enterprise-ai-agent-os/.ai/skills-src/) |
| Rules | Repository instructions, conventions, scope, and permission constraints for the agent | [Canonical rules](../assets/enterprise-ai-agent-os/.ai/rules/) |
| Router | Resolve the actual target; assess project state independently from task intent; preserve an explicit user choice | [Workflow routing](v2-workflows.md) |
| Worker | Perform the scoped work through the configured agent host; investigate/review tasks remain read-only | [Managed runner](../src/managed-runner.mjs) |
| Pipeline | Execute pinned verification commands, parse real results, and bind receipts to the current candidate and requirements | [Verification engine](../src/verification.mjs) · [Kit policy](../.ai/verification.json) |
| Final gate | Require current checks, independent signed review by default, and any required CI/decision evidence | [Review contract](verification.md#review-and-ci) |
| Task state | Retain target, decisions, requirements, attempts, and evidence for status and resume | [Runtime](../src/governed-runtime.mjs) · [Recovery](../src/recovery.mjs) |

Skills and Markdown rules are guidance. Executable verification policy declares
the commands the supervisor must actually run. A prompt instruction or the
worker printing “done” is not an executed check result.

## Follow a task from start to finish

1. **Request and target.** The user supplies a goal, acceptance criteria, and any
   explicit path or scope. The router inspects bounded evidence in the relevant
   repository or package. A manifest or kit-installed files alone do not establish
   an existing application.
2. **Workflow choice.** Existing engineering work stays in the existing project.
   New modules retain surrounding contracts. Defined empty-target work can proceed
   without product discovery. Explicit discovery, status, and resume keep their
   own routes; discovery and status do not authorize a coding worker.
3. **Clarification when needed.** Material target/scope ambiguity requires one
   contextual answer. Noninteractive execution reports an actionable blocker.
   The saved answer survives commits, failed checks, and resumed sessions. A user
   correction or material new evidence can require reconsideration.
4. **Work and verification.** The configured worker receives the task and bounded
   diagnostics. After its turn, the supervisor runs required checks itself. It
   records candidate-bound results; a worker failure cannot be erased by green
   checks. Read-only violations, cancellation, or changed requirements block the
   ordinary completion path.
5. **Repair or pause.** Only deterministic check failures trigger another automatic
   coding turn, within saved time and turn limits. Missing tools, credentials,
   permissions, policy authority, review, or required CI evidence stay blocked.
   Three substantive changed fixes that leave the same issue failing require RCA;
   this is not a promise of three attempts for every task. Other limits can stop
   execution earlier. [Recovery behavior](../src/recovery.mjs) requires recorded
   analysis and a next approach before resuming.
6. **Review and handoff.** Current checks plus the configured independent review
   and decision evidence allow completion. The report describes the exact verified
   candidate. Later relevant edits invalidate its approval for the new candidate.
   Commit, push, draft PR, merge, and publication have separate authorization
   requirements. The diagram ends at a verified handoff.

Status/resume uses the same task state. If the verified code has not changed, a
missing review can be supplied and the task resumed without launching an
unnecessary writer turn.

## Where enforcement stops

The host must activate supported hooks and protect the installed verifier,
Git control store, and reviewer credentials from the writing agent. An unrestricted
same-user process can undermine a local control store. Unmanaged chats and shell
commands are outside the supervisor's control.

[CI](../.github/workflows/verification.yml) uses the verification engine too.
Server-side merge protection must independently require the appropriate checks.
A workflow file does not configure remote protection by itself. See the
[verification guide](verification.md) and [harness matrix](harness-test-matrix.md)
for prerequisites, evidence requirements, and current coverage.

## Diagram source and design

The editable source is [self-contained HTML](assets/readme/harness-workflow.html),
with [SVG](assets/readme/harness-workflow.svg) and
[PNG](assets/readme/harness-workflow.png) exports for GitHub and npm. It follows the supplied reference's quiet grayscale style, with thin connectors,
natural-language labels, system fonts, a 1120 × 960 canvas, and nine steps or
inputs. The main path runs top to bottom; skills/rules and recovery sit beside it.
The HTML keeps the full canvas in a local horizontal scroller on narrow screens.
The README image links to the full-size SVG.

The supplied example's request, workflow selection, implementation, checks,
repair loop, and human decision are retained. Skills, rules, executable checks,
and persisted state are made explicit. Automatic draft-PR output is replaced by
verified handoff because creating a remote PR requires separate authorization.
RCA is a required pause before resume, not an unconditional automatic restart.
