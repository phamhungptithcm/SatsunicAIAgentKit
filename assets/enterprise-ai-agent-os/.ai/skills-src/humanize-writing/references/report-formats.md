# Report Formats

Choose the profile for the current message, not for the whole conversation.
The core output contract lists the minimum information; this reference supplies
presentation and optional detail. Use an explicit user format when supplied,
while retaining material facts. Use separate bold labels ending in a colon, followed by a blank line and
short bullets. The layouts below are the default visible report sections.
A direct answer or one-sentence progress update can stay brief; final bug-fix
and implementation reports retain the delivery sections even when concise.

## Shared rules

- Brief: answer in a paragraph or a few bullets when the full meaning fits.
- Standard: give the overview, useful detail, evidence, and necessary next step.
- Detailed: add navigable sections and link long evidence or appendices. Use this
  for broad scope, consequential decisions, or an explicit request for detail.
- Use one concrete point per bullet. Connect cause, change, and consequence;
  avoid fragments that only list filenames or tools. Keep labels separate instead
  of joining the whole report into one paragraph.
- Required unknowns must be stated, with their consequence. Optional information
  is included only if it changes understanding, a decision, or an action.
- A failed check or blocker remains near the opening. Do not bury it in an appendix.
- Content may be concise without a word quota. Do not pad a short update to fill
  a form or shorten a consequential report until it becomes misleading.
- Reuse current evidence. Editing prose alone does not require rerunning code
  checks; changes to code, requirements, policy, or relevant conditions do.

## answer

**Use for:** a question, explanation, or help without a task-completion claim.

**Layout:** Answer; Context when needed.

**Form:** direct answer, then the minimum context or example needed to use it.
**Optional:** a comparison, a caveat that materially changes the answer, a source.
**Omit:** task history, check summaries, and a plan unless they answer the question.

Example: “The setting applies to this repository. Other repositories keep their
own configuration.” Use this only when the inspected configuration supports it.

## plan

**Use for:** proposed work before implementation or a materially revised approach.

**Layout:** Objective; Scope; Proposed Changes; Affected Functions; Business Rules; Test Plan; Acceptance Criteria; Open Questions when material. Use future tense and planned locations.

**Form:** intended outcome and scope, numbered steps, then observable acceptance
checks and material unknowns. Use future tense for work not yet performed.
**Optional:** dependencies, alternatives, sequencing, rollout or rollback when
relevant, and estimates with their assumptions.
**Omit:** invented completion percentages, arbitrary schedules, and approval
requests for work already authorized.

Example shape: “Restore sign-in after session expiry. I'll inspect the failed
request, fix the confirmed cause, then test a valid session and an expired one.
The cause is not yet confirmed.” Scope and checks must come from the actual task.

## progress

**Use for:** an ongoing update or a user's status question.

**Layout:** Status; Completed; Next; Blockers when present. Keep it short and avoid repeating unchanged detail.

**Form:** current state, what meaningfully changed, and the next useful action.
State a blocker when present and continue authorized independent work.
**Optional:** a measured milestone or an estimate grounded in current evidence.
**Omit:** unchanged narration, tool-by-tool logs, and repeated promises.

Example: “The retry test now passes. I'm checking the timeout path next.”
This wording requires the retry test to have actually passed.

## investigation

**Use for:** debugging findings, root-cause analysis, or research findings.

**Layout:** Finding; RCA (Root Cause Analysis); Evidence; Affected Areas; Recommended Action. Label an unconfirmed cause as a hypothesis.

**Form:** the main finding with confidence, supporting evidence, affected scope,
and the recommended next step. Separate a confirmed cause from a hypothesis.
**Optional:** reproduction steps, excluded explanations, chronology, or impact
measurements when they help evaluate the conclusion.
**Omit:** a fix described as applied when only investigation was authorized.

## review

**Use for:** code, architecture, security, or product review.

**Layout:** Verdict; Findings; Impact; Recommendations; Review Coverage; Limitations when material. Group location, trigger, impact, and remedy under each finding.

**Form:** verdict, then findings in priority order. Each actionable finding needs
an evidence location, trigger or affected behavior, impact, and a concrete remedy.
Finish with scope and important limitations. State any fix already applied and
rechecked separately from findings that remain open.
**Optional:** a findings table for several items, alternative remedies, or risk
trade-offs needed for a decision.
**Omit:** generic praise and “no issues” beyond the inspected scope. If no finding
was identified, say so within that scope; do not invent findings to fill a table.

## verification

**Use for:** a test, validation, benchmark, or harness report.

**Layout:** Test Results; Positive Cases; Negative Cases; Regression Cases when relevant; Coverage; Business Rules; Gaps / Next Action when needed. Use the delivery evidence conventions below.

**Form:** overall result, candidate or scope, checks and environment, observed
results, and required checks that failed, were skipped, or were not run. A short
report can be a paragraph; a comparison of several checks works well as a table.
**Optional:** commands, durations, measured resource use, reproduction details,
or raw-log links when they support a claim or let someone repeat the check.
**Omit:** adding overlapping test counts, treating skipped checks as passes, or
claiming model quality from scripted-provider fixtures.

## delivery

**Use for:** final engineering handoff after a bug fix, implementation, refactor,
or other change, including partially blocked work. Help a human decide whether
the change satisfies the requirement and whether its risks are acceptable.
The report must make the reasoning and evidence inspectable; polished wording
and an agent's confidence are not proof.

**Form:** choose the bug-fix or implementation opening below, then include every
shared section in order. Render each label as bold text ending in a colon, with
short bullets underneath. Keep one or two meaningful bullets per section when
possible; add more when the evidence warrants it. Describe user-visible behavior
before internals. If work is incomplete, put that status and its blocker first.
For every material correctness or safety claim, connect the requirement to the
implementation location, observed result, supporting evidence, and remaining
limit. Reuse links or case IDs across sections rather than repeating the same
log. A reviewer should be able to challenge the conclusion and reproduce the
relevant check without searching through the conversation.

**Optional:** Regression Cases, Security / Performance, Compatibility, Migration,
Rollout / Rollback, and Risks / Follow-up when the change makes them relevant.
For UI changes include Accessibility and Responsive Behavior; for data changes
include Data Integrity; for integrations include Contract Compatibility when
material. State actual evidence or the untested boundary in these sections.
For runtime performance, leaks, or database load, use the performance and
resource evidence section below; generic test totals are insufficient.

**Omit:** invented RCA for feature work, pasted diffs that duplicate file links,
unsupported impact claims, empty optional sections, or success claims while
required checks or independent review remain pending. Preserve the complete
engineering record under `.ai/guides/report-evidence.md`.

### Bug-fix opening

**Summary:**

- State the observed outcome, the original symptom, and current completion status.

**RCA:**

- Explain Root Cause Analysis in plain language: trigger, faulty behavior, why it
  happened, and the reproduction or evidence that confirms the cause. If the
  cause is only suspected, say so; a passing test alone does not establish RCA.

### Implementation opening

**Summary:**

- Explain the capability delivered and its current completion status.

**Requirements:**

- Map the requested behavior and acceptance criteria to what was delivered.
  Identify anything only partly implemented or still unverified. For a refactor,
  state the intended improvement and behavior that must remain equivalent.

### Shared post-change sections

**Solution:**

- Explain what changed and why it addresses the cause or requirement. Describe
  the before/after behavior without retelling every editing step. Explain why
  this mechanism addresses the cause, which invariant it preserves, and the
  evidence supporting that reasoning. Mention alternatives only when the
  trade-off matters to the reviewer.

**Impact:**

- Explain who or what is affected, including observable behavior and material
  compatibility, data, security, or performance consequences. Distinguish
  confirmed effects from potential risks; avoid claiming universal safety.

**Functions:**

- Name changed functions, methods, or entry points; identify inspected callers,
  routes, jobs, or consumers and the downstream behavior affected. Use source
  links where possible. State the search scope and unknown consumers; do not
  imply all callers were checked without evidence. For guidance-only changes,
  name the agent or workflow consumers and say no executable function changed.

**Code:**

- Summarize the important implementation or configuration changes. Include a
  small excerpt only when it explains a decision better than prose and a link.
  Tie each important implementation decision to the behavior it guarantees
  within the inspected scope; link the exact diff or current source location.
  Do not paste the whole patch. For documentation-only work, say that explicitly.

**Changed Locations:**

- Link each meaningful file or grouped set of files and explain its purpose.
  Link a complete inventory if long. In a plan use “Planned Locations”; after
  editing, list actual changes rather than proposals.

**Business Rules:**

- Identify the relevant rule or acceptance criterion, how it is implemented or
  preserved, and the scenario or evidence that checks it. Do not invent policy.
  If there is no business-domain rule, say so and identify the relevant technical
  contract instead. Keep unverified rules visible.

**Test Results:**

- Give the overall result, what ran against which scope or environment, and
  observed counts when available. Report required checks that failed, were not
  run, or were blocked, with the reason. Link detailed logs where useful.
  Distinguish automated tests, manual checks, and static inspection. Identify
  the tested candidate using available revision/snapshot evidence, including
  relevant uncommitted changes; HEAD alone does not identify a dirty candidate.
  Provide the focused command or reproduction steps and prerequisites when
  needed to independently repeat a consequential check. Do not expose secrets.
  For a bug fix, cite the regression reproduction before and after when observed;
  if the pre-fix failure was not run, say so instead of implying red-to-green proof.
  Describe the assertion that tests the requirement, not merely the test name.
  Test success is supporting evidence within its scope, not universal proof.

**Positive Cases:**

- For each relevant valid flow: scenario → expected behavior → observed result
  and evidence. Report PASSED only when executed and confirmed. Otherwise use
  NOT_RUN, BLOCKED, or NOT_APPLICABLE with a specific reason.

**Negative Cases:**

- Cover relevant invalid input, missing permission, missing data, dependency
  failure, or other rejected flow using the same scenario → expected → observed
  format. A test that correctly rejects invalid input is PASSED; an unexpected
  acceptance is FAILED. Add boundary and recovery cases where the change warrants
  them. Do not create irrelevant test work merely to fill this section.

**Coverage:**

- State which requirements, branches, callers, and environments the evidence
  covers, and what remains untested. Separate scenario coverage from instrumented
  line/branch coverage. Include percentages only from an actual coverage report,
  with metric and scope; otherwise state “Code coverage not measured.” Do not
  infer coverage from the number of passing tests or equate it with correctness.

**Review Focus:**

- Point to the highest-risk assumptions, critical branch or diff, and missing
  evidence that deserve human attention. State the concrete question to check
  and the relevant evidence location. If no specific concern was identified,
  state the inspected scope rather than inventing a risk.
- Distinguish implemented, locally verified, independently reviewed, and deployed
  status. Do not imply approval or completed review from an agent's own report.
  Request a decision only when the workflow actually requires one; do not add
  a new approval step to already authorized work.

**Risks / Follow-up:**

- Include when material: unresolved defects, missing evidence, required review,
  deployment or migration work, and the next action with a real owner when known.
  Do not bury a delivery blocker here; also state it near the opening.

### Reviewer evidence example

Illustration only; the values below are not project results. Replace them with
observed evidence or mark them unverified:

**Business Rules:**

- An expired session must not authorize a write. The expiry guard runs before
  the write path (source link); the test asserts both rejection and zero writes.

**Negative Cases:**

- Expired session → request rejected and no write → observed result, test ID,
  and log link. A rejection status alone does not demonstrate zero writes.

**Positive Cases:**

- Valid session → permitted operation completes → observed result and evidence.
  This checks that the fix preserves the intended flow.

**Review Focus:**

- Check whether every write entry point reaches the guard. Link inspected
  callers and identify any path or integration that was not checked.

### Evidence wording

- Example shape only: “Expired session → reject the request → PASSED (test link).”
  Replace the scenario and status with actual evidence; examples are not results.
- Use PASSED, FAILED, NOT_RUN, BLOCKED, or NOT_APPLICABLE consistently. A skipped
  required check remains visible with its reason and is never counted as passed.
- Mandatory labels remain even for a small change. Use one honest bullet when a
  section is not applicable. Optional sections can be omitted. If the user asks
  for a shorter format, preserve material facts, failures, and unknowns in it.

## blocked

**Use for:** work that cannot proceed or cannot be claimed complete.

**Layout:** Status; Blocker; Impact; Next Action; Owner. Do not invent an owner if none is assigned.

**Form:** what is complete, the exact obstacle, its practical impact, and the
next action with its responsible actor. Ask only for information or authority
that is actually missing. State useful work that can continue when relevant.
**Optional:** safe alternatives and the consequence of postponing the action.
**Omit:** “please check the setup” without specifics, repeated repair attempts
without new evidence, or unnecessary reinstall instructions.

Example: “The fix passes local tests, but required review is pending. The assigned
reviewer needs to review the current diff before the task can be marked complete.”
Use the actual reviewer or role; never invent an owner.

## decision

**Use for:** a material choice requiring user or operator judgment.

**Layout:** Decision; Options; Trade-offs; Recommendation; Assumptions; Required Input when needed.

**Form:** the decision and why it matters, viable options with consequences,
and a recommendation with assumptions. Use a compact comparison table when useful.
**Optional:** cost estimates with sources, reversibility, or a real deadline.
**Omit:** false urgency, a recommendation disguised as an approval, and asking
again for a decision already made unless the scope materially changed.

## setup

**Use for:** installation, upgrade, repair, or configuration results.

**Layout:** Status; Completed Steps; Configuration Changes; Checks; Remaining Steps; Report. Separate installation success from host activation.

**Form:** status, actions completed, relevant configuration preserved or changed,
remaining setup and exact next action, and the saved report location when one
exists. Distinguish files installed, local probes passed, and host activation.
**Optional:** detected versions, backup paths, skipped optional tools, and recovery
instructions when relevant.
**Omit:** “fully active” based only on copied files or a local probe. A partial or
failed installation must not be presented as DONE without its limitation.

## release

**Use for:** release notes or an engineering release announcement.

**Layout:** Version; Purpose; Changes; User Benefit; Compatibility / Upgrade; Validation; Publication Status; Known Issues when present.

**Form:** version, intended use, user-visible changes and benefits, material
compatibility or upgrade instructions, and evidence of what was published.
**Optional:** issue links, migration details, known limitations, or measured
comparisons with their scope. For marketing prose, also use the requested-rewrite
mode to match the channel; retain publication truth and supported claims.
**Omit:** “released” for a draft tag, unpublished package, or merely prepared
notes; broad time or cost savings from a small fixture; feature lists with no
connection to the user's work.

## Performance and resource evidence

Use these sections within a delivery or verification report when the change
claims an improvement or affects a relevant resource lifecycle. Keep the common
RCA/requirements, impact, test scenarios, coverage, and review focus.

**Workload:**

- Identify baseline and candidate, hardware/runtime/database versions, dataset
  size, request mix, offered load, achieved throughput, concurrency, warm-up,
  measurement duration, repeat runs, cache state, and instrumentation. Compare
  equivalent conditions; explain any differences that limit attribution.
- Define acceptance budgets from project requirements before evaluating results.
  Do not invent universal latency, heap-growth, or query-count limits. Missing
  budgets or insufficient samples limit the conclusion; do not manufacture PASS.

**Measurements:**

- Use a table with Metric (unit), Baseline, Candidate, Delta, Acceptance Budget,
  Result, and Evidence. Show absolute values and changes; label estimates and
  unavailable measurements. Calculate percentage change only against a meaningful
  nonzero baseline. Include sample count and run-to-run variation where relevant.
- Performance: request latency p50/p95/p99 (ms), achieved throughput (operations/s),
  errors/timeouts (count and rate), CPU usage with its measurement definition,
  memory (MiB), and relevant queue or event-loop delay (ms). Tail percentiles need
  adequate samples. Lower latency with more failures or less achieved work is
  not an unqualified improvement.
- Connection lifecycle: pool capacity, active/idle/pending counts, acquisition
  latency p95/p99 (ms), acquisition timeouts, unreleased checkouts after settled
  work, and time to return to the expected baseline. Retained idle pooled
  connections are not themselves leaks. Account for background work and reuse.
- Memory lifecycle: RSS, live/retained heap, external/native allocation where
  supported (MiB), retained growth over repeated settled cycles (MiB/cycle or
  MiB/min), object/listener/handle counts, and relevant GC time. Compare heap
  snapshots or allocation profiles to identify retainers; RSS growth alone does
  not establish a leak. A short run cannot prove absence of slow leaks.
- Excess database access: queries per business operation, repeated normalized
  statements, query count as dataset/page size grows, total DB time per operation
  (ms), rows examined/returned when available, and execution-plan evidence.
  Report SQL executions separately from client round trips or batched calls.
- Database contention: lock wait duration (ms), blocked transactions, blocker
  identity, transaction duration, deadlocks, serialization retries, pool wait,
  and throughput under concurrent load. Query volume and contention are distinct:
  high query counts may waste work without blocking, while few long transactions
  may cause severe contention. Cumulative counters need interval deltas.

**Scenarios:**

- Performance: representative valid load, peak/burst, overload rejection, and
  recovery after load drops; check business correctness alongside speed.
- Connections: repeated acquire/use/release plus exception, timeout, cancellation,
  rollback, and dependency failure; verify ownership returns to baseline after
  work settles and the pool still serves subsequent requests.
- Memory: repeated create/use/dispose cycles, warm-up and bounded caches, failed
  or cancelled operations, and a justified soak window; inspect retention rather
  than relying only on a final memory reading.
- Database access: one item versus representative larger collections, valid
  results and authorization, retry bounds, and cache invalidation if changed.
- Contention: concurrent conflicting and nonconflicting work, long transactions,
  failure/rollback and recovery; verify data integrity as well as wait metrics.
- Use actual target-engine integration evidence for DB behavior when required;
  mock query counters alone cannot establish real lock or pool behavior.

**Evidence / Review Focus:**

- Link the focused test command, raw measurements, traces, heap comparisons, query
  plans, or database samples. Explain what each establishes and what remains
  untested. State “no retained growth observed under this workload and duration”
  when supported, rather than “no memory leaks.” Use the same bounded reasoning
  for connections and contention. A chart illustrates measurements; it is not
  additional proof. Keep credentials and sensitive query data out of artifacts.

**Completion Gate:**

- Require relevant risk checks in the project's pinned verification policy, using
  executable assertions and pre-established budgets. Runtime-tier checks can be
  triggered by configured affected paths or sql, pool, async, cache, allocation,
  and hot-path risks. Missing risk classification widens configured obligations;
  heuristic risk matching is not complete semantic analysis.
- A selected required check must have current candidate-bound passing evidence.
  Missing, stale, failed, or unavailable evidence prevents verified completion.
  A configured independent review remains separately required. Agent prose or
  a quality-profile checklist cannot substitute for either.
- New detected/starter policies enable resource gates. An applicable profile
  without a required resource-parser check blocks verified completion, even if
  ordinary tests pass. The agent must prepare project-specific probes; automatic
  setup does not invent measurements. Existing pinned policies remain explicitly
  LEGACY_UNENFORCED until reviewed migration. Follow `.ai/guides/resource-checks.md`.
- Use relevant runtime checks at handoff; reserve costly long soak tests for the
  release gate only when project policy permits that boundary. Deferred release
  tests do not establish release readiness. Do not weaken pinned obligations or
  thresholds to turn a failing candidate green. Guidance alone does not install
  or activate a new runtime gate, or prevent arbitrary chat completion claims.

Reference methods: [k6 metrics and thresholds](https://grafana.com/docs/k6/latest/using-k6/thresholds/),
[Node.js heap comparisons](https://nodejs.org/learn/diagnostics/memory/using-heap-snapshot),
[PostgreSQL query statistics](https://www.postgresql.org/docs/current/pgstatstatements.html),
and [PostgreSQL activity and waits](https://www.postgresql.org/docs/current/monitoring-stats.html).
Use the target runtime and database version's equivalent facilities.

## Final editorial check

For the chosen profile, check that every required fact is present or explicitly
unknown, conditional details are included when material, and optional sections
serve the reader. Then review flow, natural wording, and claim fidelity with
`agent-output-review.md`. If a later edit changes a claim or removes a field,
repeat those checks. Do not print a self-issued review certificate.
