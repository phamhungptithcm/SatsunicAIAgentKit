# Output formats and review coverage

Each message has a purpose, a minimum set of facts, and a suitable level of
presentation. The agent chooses the profile internally; users describe the work
normally. Required information is checked before wording is polished, then
checked again after editing. English remains the default unless another language
is explicitly requested.

## Purpose: help a human review the change

The report should let a reviewer assess correctness, understand risk, and inspect
or reproduce the evidence. For each material claim, connect:

- Requirement or business rule: what must be true.
- Implementation: where and why the change enforces it.
- Evidence: the scenario, assertion, observed result, and linked test or artifact.
- Limits: what was not checked and what the result does not establish.
- Review focus: the critical assumption or code path a human should inspect.

File inventories, passing test totals, and confident wording do not establish
correctness. Identify the tested candidate and environment; a commit ID alone
cannot identify uncommitted changes. Preserve distinctions between implemented,
locally verified, independently reviewed, and deployed. Include a focused command
or reproduction path when needed to repeat a consequential check.

For example, rejecting an expired session does not by itself prove that no data
was written. A useful report explains whether the test also asserts zero writes,
whether valid sessions still work, and which callers of the guard were inspected.
This is an illustrative review question, not a claim about this repository.

## Format selection

Choose by the message being sent, not the overall task. A request for a status
update during a bug fix uses `progress`; the final handoff uses `delivery`.
An explicit user format takes precedence, with required facts mapped into it.
When a blocker prevents completion, make that blocker visible at the opening.

| Profile | Required information, in reading order |
| --- | --- |
| answer | Direct answer; context needed to understand or use it |
| plan | Intended outcome and scope; proposed steps; acceptance checks; material unknowns |
| progress | Current state; meaningful change since the last update; next action; blocker if present |
| investigation | Finding and confidence; evidence; affected scope; recommended next step |
| review | Verdict; prioritized findings with location, impact, and remedy; reviewed scope and limitations |
| verification | Result; what ran and where; observed outcomes; failed, skipped, or unrun required checks |
| delivery | Outcome; correctness claims and evidence; impact; review focus; unresolved risks; next action |
| blocked | Current state; exact obstacle and impact; next action and who can take it |
| decision | Decision needed; viable options and consequences; recommendation and assumptions |
| setup | Status; actions completed; preserved or changed configuration; remaining setup; report location |
| release | Version and purpose; changes and user benefit; compatibility or upgrade action; publication evidence |

The [canonical format reference](../assets/enterprise-ai-agent-os/.ai/skills-src/humanize-writing/references/report-formats.md)
specifies the form, optional information, omissions, and examples for each type.
Reports use separate bold labels with short bullets. Direct answers and brief
progress updates can stay compact. Post-change reports use the sections below.

## Post-change reports

Use this order for a bug fix or implementation. Each label has its own short
bullet list; do not collapse the report into one paragraph.

| Section | What it must explain |
| --- | --- |
| Summary | Outcome and completion status |
| RCA (bug fix) | Trigger, confirmed cause, and supporting evidence; label hypotheses |
| Requirements (implementation) | Requested behavior and acceptance criteria delivered or still unmet |
| Solution | What changed and why; before/after behavior |
| Impact | Affected users, behavior, compatibility, and material consequences |
| Functions | Changed symbols, inspected callers and consumers, downstream impact, and search limits |
| Code | Key implementation or configuration decisions; a small excerpt only if useful |
| Changed Locations | Actual file links and purpose; use Planned Locations before implementation |
| Business Rules | Relevant rules or technical contracts and their validation evidence |
| Test Results | Overall result, executed checks, environment, and failed or unrun requirements |
| Positive Cases | Valid scenario, expected behavior, observed result, and evidence |
| Negative Cases | Invalid or failure scenario, expected handling, observed result, and evidence |
| Coverage | Tested requirements and environments, gaps, and measured code coverage if available |
| Review Focus | Critical assumptions or paths to inspect, evidence links, and actual review status |
| Risks / Follow-up | Material unresolved work, required review, next action, and known owner |

RCA and Requirements are alternatives based on the task. Retain the other core
sections even for a small change, using one factual bullet when sufficient.
If no business-domain rule applies, identify the technical contract. If code
coverage was not measured, state that; passing test counts are not a percentage.
Use PASSED, FAILED, NOT_RUN, BLOCKED, or NOT_APPLICABLE with a reason and evidence.
A negative test passes when the invalid operation is rejected as expected.

Add Regression Cases, Security / Performance, Compatibility, Migration,
Rollout / Rollback, Accessibility, Responsive Behavior, Data Integrity, or
Contract Compatibility only when relevant. Required checks stay visible even
when blocked. Documentation-only work names workflow consumers rather than
inventing changed functions or business policy.

## When to add more information

Include optional detail if it changes a decision, explains an important impact,
supports a claim, or enables the next action. Otherwise omit it. Put long logs,
file lists, methodology, and detailed measurements in linked evidence. Do not
move a material failure or blocker out of the main message.

Use a brief paragraph for a small answer, a short structured explanation for an
ordinary task, and a detailed report for broad scope or consequential decisions.
Do not impose word quotas or empty headings. Preserve the complete engineering
record required by the [evidence guide](../assets/enterprise-ai-agent-os/.ai/guides/report-evidence.md),
even when the chat summary is short.

## What the kit can enforce today

| Layer | Current control | What it proves |
| --- | --- | --- |
| Configuration | Validator checks profile definitions, required format fields, and detailed evidence sections | The installed contract is structurally complete |
| Task context | Compiler requires the output contract, writing skill, and review rubric; missing or over-budget required context blocks the pack | Required guidance is present in compiled context |
| Session start or resume | Codex and Claude SessionStart output reminds the agent to select a profile and review each message | The supported hook delivers the reminder |
| Agent editing | Agent checks required facts, coherence, tone, and evidence before delivery | A required workflow instruction; not independently proven for each message |
| Engineering completion | Existing Stop verification checks candidate-bound engineering evidence | Engineering status, not prose quality |

The current adapters do not place every progress update, plan, or final response
behind a text-review gateway. A hook reminder or a boolean saying “reviewed” is
not proof that a specific message was reviewed. This change does not introduce
extra Stop loops, model calls, CLI steps, or approval requests for writing.

A strict delivery guarantee would require a host-controlled path that intercepts
every outgoing draft, validates its required information, binds review to that
exact draft, and prevents alternate paths from sending unreviewed text. Edits
would invalidate the prior review. That host capability is not implemented here;
even such a gate would enforce review participation rather than guarantee that
all readers judge the wording natural.

## Extending a format

1. Add or revise its required facts in `.ai/core/output-contract.md`.
2. Add one matching profile section in the canonical `report-formats.md` with
   **Form**, **Optional**, and **Omit** fields. Add an example if it resolves a
   real ambiguity; do not create a decorative template.
3. Preserve the common evidence requirements and the user's explicit format.
4. Run configuration validation, regenerate host assets, and check installed
   copies plus task context. New profiles need a test case for missing required
   information and an editorial case showing the expected quality.

These validators check the format definitions. They do not validate the semantics
of arbitrary user-facing prose. A schema-complete catalog must not be described
as a guarantee that every response follows it.

## Verification scope

The focused checks exercise installed SessionStart scripts for both hosts on
fresh start and resume, task-binding preservation, mandatory context delivery,
format-definition failures, and preservation of the engineering evidence list.
They are local executable and configuration checks, not live-model readability
scores. The [validation record](assets/benchmarks/output-formats-validation-2026-12-04.json)
records the executed results. Changes remain local and unpublished.

Structured report follow-up: [validation record](assets/benchmarks/structured-output-validation-2026-12-04.json).

Human review follow-up: [validation record](assets/benchmarks/human-review-output-validation-2026-12-04.json).

## Performance, leaks, and database review

The canonical reference now defines workload, baseline/candidate measurements,
positive and failure/recovery scenarios, evidence limits, and completion-gate
requirements for performance, connection lifecycle, memory retention, excessive
querying, and database contention. Each metric reports its unit, baseline,
candidate, delta, acceptance budget, result, and evidence source.

These are distinct diagnoses: excessive DB calls need queries-per-operation and
scaling evidence; contention needs wait/blocker/transaction evidence. High RSS
alone does not prove a memory leak, and idle reusable pooled connections do not
prove a connection leak. Reports must explain the observed mechanism.

New detected/starter policies now enforce applicable resource profiles. Missing
resource checks block verified completion even when ordinary tests pass. The
runner evaluates numeric budgets, workload minimums and scenario observations
against pinned contracts. Existing pinned policies remain explicitly
`LEGACY_UNENFORCED` until reviewed migration; no trusted policy is silently changed.

The implementation, research, additional checks, and evidence limits are described
in [required resource checks](resource-pipeline-research.md). The earlier
[guidance-only validation](assets/benchmarks/resource-report-validation-2026-12-04.json)
remains historical evidence and does not describe the current enforcement layer.
