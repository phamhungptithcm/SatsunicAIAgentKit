# Required Workflow

## Ordinary repository work (default)

For bounded fixes and improvements, use the task runtime described in
`.ai/core/agent-entry.md`: inspect, implement within existing authorization, run
pinned checks, obtain required independent review, then verify and complete.
A BRD, Product Genesis workspace, team hierarchy and a new approval for each edit
are not prerequisites. Load the detailed phases below only to the extent needed
by impact and project policy. Escalate material ambiguity, broad design changes,
public contracts, migrations, security/permission changes and exhausted recovery.
The runtime enforces three failed substantive solutions per issue before RCA;
use `runtime recovery` to preserve evidence and resume a revised approach.

For product work, apply `.ai/core/product-delivery.md` throughout this workflow. Identify existing canonical business rules, specs, system design, acceptance records, release runbook and demo record at intake. Maintain their revision-bound traceability in one delivery index; do not create unused parallel documents.

### Keep effort proportional to the task

- For a bounded fix, record the outcome, affected behavior and verification in a
  short task note. Expand the impact plan when uncertainty or risk warrants it;
  line count alone does not measure risk. Existing required checks and independent
  review still apply to small changes.
- Keep one write owner. Use parallel agents only within existing authorization,
  for independent deliverables whose expected benefit exceeds coordination and
  review cost. Specialist guidance does not require a separate agent per skill.
- Retrieve relevant symbols, contracts and nearby tests first. Load additional
  skills or documents only to answer a concrete unresolved question. A context
  pack budget is an estimate, not a provider token or dollar limit; inspect
  exclusions and never omit mandatory context to meet it.
- Use focused checks during editing, then all checks required by pinned policy.
  Repeat checks when code, requirements, policy or relevant environment changes,
  or when failures require it. Do not weaken verification to save time.
- When only review, CI, authentication, tooling or permission is pending, resolve
  that prerequisite instead of launching another coding attempt. Keep the same
  task ID; never evade persistent recovery limits by creating a replacement task.
- On interruption, retain the scope, authorization, candidate identity, changed
  files, check receipts, failed approaches, blockers and next step. Revalidate
  drift on resume; do not restart onboarding or ask answered questions again.
- Report measured time, usage and review/rework separately. Unknown cost stays
  unknown. Optimize cost per accepted change, including failed attempts, rather
  than tokens per response. Do not claim savings from deterministic fixtures.

## Phase 0 - Detect Conversation Mode

Resolve the actual target and current intent through `work` before choosing a
workflow. Existing code, a new module, a starter, and a sufficiently defined empty
target use repository-aware engineering intake. Only an explicit product-discovery
request or an explicitly identified discovery resumption uses
`.ai/core/conversation-entry-gate.md` and `run-product-genesis`; no skill name is
required. A raw idea or an active Product Workspace alone does not select discovery.
Status/resume reuse the saved task decision. Ask one contextual question only when
unresolved alternatives materially change target or scope, and reuse its answer.

## Phase 1 - Analyze The Existing System; Do Not Edit Code

0. Run the Repository Intelligence Gate. If CodeGraph or CocoIndex is unavailable, continue in `DEGRADED` mode using bounded native repository evidence and record the limitation.
1. Restate the business outcome and exact problem to solve.
2. Query CodeGraph for structural location and impact when ready, then query CocoIndex for related code, requirements, specifications, tests, and documentation when ready. Use `rg --files`, `rg`, targeted reads, Git history, diagnostics, and tests for unavailable evidence.
3. Inspect only the most relevant code, functions, tests, configuration, documentation, specifications, diagrams, recent related changes, and linked work item sections returned by indexed evidence.
4. Trace the real current execution path end to end, including callers, downstream consumers, persistence, integrations, error paths, retries, and operational behavior.
5. Separate indexed facts, source-code verified facts, assumptions, unknowns, and hypotheses.
6. Identify the first incorrect state or precise capability gap.
7. Identify impacted modules, classes, functions, APIs, events, schemas, configuration, data, dependencies, jobs, users, operators, and environments.
8. Determine what existing behavior must remain unchanged.
9. Classify risk and identify regression-sensitive areas.
10. Detect language/version/framework/tooling and select matching `.ai/quality-profiles/` under `.ai/core/code-quality-intelligence.md`.
10a. When UI, UX, localization, accessibility text, or displayed-data meaning is in scope, inventory every changed user-facing string and applicable state, then apply the mandatory `write-product-content` skill with `.ai/quality-profiles/product-content.yaml`. Map `Purpose`, `Agency`, `Responsibility`, `Familiarity`, `Flexibility`, `Simplicity`, `Craft`, and `Delight`, identify target-platform conventions, and block rather than skip a required principle.
11. Propose the smallest safe change that addresses only the issue or approved requirement.
12. Identify tests, validation evidence, documentation, specification, diagram, runbook, ADR, API-contract, Jira, deployment, and rollback impacts.
12a. Resolve launch-critical business decisions and define independently observable AC IDs before coding. Link BR/SPEC/AC/design revisions to the plan and tasks. Record unresolved decisions as blockers; do not fill them with invented behavior.
13. Use Agent Department only when coordination is needed or explicitly requested. Ordinary work can remain solo; independent review obligations still apply.

## Phase 2 - Produce A Reviewable Change-Impact And Implementation Plan

Before editing protected existing-system files, produce a plan containing:

```text
Problem statement and business outcome
Current behavior and verified execution flow
Root cause or capability gap
In-scope behavior
Explicit out-of-scope behavior
Proposed solution
Alternative options considered and trade-offs
Exact files/modules/classes/functions expected to change
Change area boundary
Impact boundary
Files explicitly approved for change
Areas requiring developer review before touching
Reason no other area is changed
Change details for each file/function
Callers, consumers, contracts, data, and integrations affected
Existing behavior that must be preserved
Security, privacy, transaction, concurrency, and data-integrity impact
Performance and capacity impact
Backward-compatibility impact
Failure, timeout, retry, and rollback behavior
Test and regression strategy
Detected language/version/tooling and selected quality profiles
Documentation/specification/diagram updates
Deployment or migration steps
Known assumptions, unknowns, and risks
Approval decision requested
```

For material decisions outside existing authorization, stop after presenting the plan. Do not implement that change until explicit approval evidence exists. Reuse approval already granted for the same scope; routine authorized work continues without another approval prompt.

## Phase 3 - Implement Within Approved Scope

1. Confirm repository evidence is sufficient for the task risk before editing protected files. `DEGRADED` tooling status alone does not block approved work.
2. Preserve existing behavior unless explicitly changed.
3. Follow established repository patterns.
4. Avoid unrelated refactoring.
5. Stay within the approved plan and constraints.
6. Stop for a delta-impact plan and renewed approval if material scope or design changes emerge.
6a. When a workcell is in use, execute approved work through it. Claim assignments through the versioned shared context, publish structured evidence handoffs, keep one write owner, and preserve independent review ownership.
7. Use explicit error handling.
8. Protect authentication, authorization, sensitive data, and transaction integrity.
9. Add tests that demonstrate expected behavior when feasible.
10. Add or update operational telemetry where behavior is production-significant.
11. Keep changes reviewable and reversible.
12. For user-facing text or displayed data, keep wording bound to verified behavior and business meaning; cover applicable loading, empty, error, success, permission, stale, partial, and destructive states; do not defer product language until after implementation.

## Phase 4 - Complete With Evidence And Traceability

1. Run relevant build, unit, integration, static-analysis, and formatting checks.
2. Verify acceptance criteria.
3. Complete the quality gates in `.ai/core/quality-gates.md` with status and evidence.
4. Complete `.ai/templates/code-quality-review.md` using matching `.ai/quality-profiles/`.
5. Review security and data implications.
6. Review performance and concurrency implications.
7. Check compatibility and migration requirements.
8. Update authoritative documentation, specifications, and diagrams or provide a specific no-change rationale.
8a. Reconcile the delivery index with actual behavior and executed evidence. Invalidate affected acceptance, review, release and demo claims when their rule/spec/design baseline or candidate changes.
9. Query available indexes for changed-symbol impact and refresh CodeGraph/CocoIndex indexes when available. If unavailable, use native evidence and record the limitation.
10. Re-run the Repository Intelligence Gate and compare actual diff to approved scope; `DEGRADED` is acceptable when evidence remains sufficient.
10a. For any changed user-facing text or displayed-data semantics, complete `.ai/templates/product-content-review.md`, including all eight mandatory Human Interface principles and target-platform fit; a string-file review, generic Apple-like claim, or missing principle status cannot pass the Product Language Gate.
11. Prepare PR/MR evidence when requested or when a change is ready for review.
12. Prepare a Jira completion package when the task is tied to a work item.
13. Identify any reusable Memory candidates under `.ai/core/memory-policy.md`, or state `None`.
14. Describe deployment sequencing.
15. Describe rollback.
16. Report commands executed and actual results.
17. Run `final-implementation-review` against the completed diff. Review requirement match, security, code quality, bad paths, error handling, production readiness, and trade-offs; fix approved in-scope findings, re-run affected checks, and review the complete diff again. Repeat until a fresh review passes.
18. Record every review cycle and preserve findings and fixes. Do not emit a successful final response while the newest review is missing, stale, rejected, or blocked. Stop with a precise blocker only when further progress requires new scope, authority, or external evidence.
19. Clearly identify anything not executed or not verified.
20. When release or demo is in scope, use `.ai/templates/production-release.md` or `.ai/templates/product-demo.md` to complete missing content in the existing canonical record. Keep demo readiness, release readiness and live verification separate. Require target-environment readback, post-release sanity and agreed operational observation before claiming live verification.
