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

## Evidence and completion

Run the Repository Intelligence Gate when available. Query CodeGraph for structure
and CocoIndex for concepts; inspect current source and tests. Missing indexes mean
DEGRADED retrieval, not missing task authority. After changes, refresh CodeGraph/CocoIndex indexes
when available. Record the native evidence used when they are unavailable.

Before implementation, identify protected test/script/policy changes and required
reviewer authority. Adding a regression test can require signed policy migration:
prepare the exact proposal early; never delete the baseline or self-sign it.
A read-only task remains read-only even when its subject contains bug/fix keywords.

Small tasks need the affected behavior, scope and relevant checks. For material
architecture, security, data, API or deployment changes, load
`.ai/guides/required-workflow-detail.md` for the impact plan and recovery procedure.
For product/release work also load `.ai/guides/product-delivery-detail.md`.
Both detail guides retain the same authorization and independent review rules.

Use the applicable quality profiles; check success, failure and recovery behavior.
Changed UI text/data semantics requires the Product Language Gate and its eight
Human Interface principles. Keep canonical docs and acceptance evidence current.
Complete final-implementation-review on the current candidate, fix authorized
findings and rerun affected checks. Missing, stale or rejected required review
blocks a success claim. Before sharing a plan, update, report, or final response,
apply the writing review in `.ai/core/output-contract.md`. Report the actual result
and next action in the chat.
