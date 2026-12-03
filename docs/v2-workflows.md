# Developer workflow and reference example

The default user experience is natural-language work inside the active agent.
See [Working in your agent conversation](efficient-workflow.md). Commands below
are internal agent/operator interfaces, not steps users must type. Active-host
work does not require starting a second supervised worker.

## One task entry, explicit scope

`work --id TASK --goal "request" --acceptance "observable behavior"` resolves target
state independently of intent. Use `--target`, `--subsystem`, `--repository-url`,
`--workspace`, `--scope existing|new_module|new_project`, `--intent` or `--workflow`
when the request already supplies that choice. `.ai/config/workflow-routing.json`
can provide project defaults. Explicit CLI/user corrections take precedence.

A repository URL or issue must resolve to a matching supplied local workspace;
otherwise resolution stays unknown with an actionable blocker. The router never
clones, chooses a different repository, or infers implementation from `.git`, a
manifest, dependencies or kit-installed content alone. It reads bounded meaningful
source, documentation, assets, migrations/tests and configuration. Partial unreadable
inspection stays visible; absence of tests is not absence of implementation.

`work --route-only --goal "..." --target /repo` previews without creating task state.
Ambiguity returns nonzero in noninteractive execution. Answer once with
`--answer '{"target":"/repo","scope":"existing"}'`; the existing task retains
it through failed checks, commits and resume. `--correction "Actually refactor the
serializer without changing its API"` updates the effective request and invalidates
old evidence. A new module preserves surrounding contracts. Explicit new-project
scope inside a nonempty workspace never authorizes deleting existing files.

## Worked fix

1. Install the candidate as described in the README. Inspect `doctor --format json`.
2. Configure actual tests in the consumer repo; `runtime policy install --id SETUP
   --detect` pins them. Missing Maven/npm test evidence does not yield a guessed pass.
3. `work --id ACCOUNT-1 --goal "Return the documented not-found response for missing
   accounts" --acceptance "Missing account is 404; existing account behavior unchanged"`.
   Existing source selects `existing_project_developer`, with zero repository-type
   questions. Use the active host, or `work --id ACCOUNT-1 --run` for a configured worker.
4. Add a failing contract regression, make the scoped fix, run selected fast checks
   during development, then run required handoff checks. The supervisor runs checks
   after the worker exits even if the worker merely prints DONE. Real diagnostics feed
   the next bounded repair turn. Three changed failed fixes stop at RCA.
5. `status --id ACCOUNT-1 --watch` shows actual running checks and waiting review.
   Supply an independently authenticated review through the existing review API;
   resume to complete without unnecessarily launching another writer.
6. Prepare coherent delivery units with their acceptance/dependencies and verification
   plan. `units prepare` creates a clean isolated worktree. Transfer only the authorized
   unit changes, then verify that unit against its declared base. Remote `push,draft-pr`
   requires the scoped operator authorization described in the status/delivery guide.
   No remote authorization yields local artifacts and exact next action, not a claimed PR.

Status and resume reuse the saved route. An investigate/review task cannot silently
use a generic writable worker: the supervisor requires a read-only Codex sandbox or
returns an actionable blocker. The active host must honor its own permissions.

## Specialist composition

These bundles reuse existing skills and quality profiles. They are not five mandatory
agents and do not grant authority. Keep one write owner per unit; independent review
still follows policy. Load only the bundle relevant to the changed surface.

| Bundle | Reused guidance | Required task-appropriate output/evidence |
| --- | --- | --- |
| UX/UI | design-taste-website, animation-design-engineering, write-product-content | Existing brand/components, primary flow, hierarchy/states/responsiveness; rendered inspection, keyboard and applicable accessibility evidence when implemented |
| Frontend | implement-feature, test-strategy, UI quality profiles | Actual framework/contracts; loading/empty/error/permission states; semantic types/build, behavior, keyboard/focus and applicable screenshots/baselines |
| Backend | implement-feature, security-review, observability-review | Validation/authorization/domain invariants; transactions/idempotency/concurrency/errors; unit/integration/contract and relevant resource evidence |
| Database | database-change, performance-investigation | Actual dialect/data/invariants; indexes/plans/locks/query counts; compatible migrations and recovery justified by reversibility |
| Solution architecture | design-scalable-systems, architecture-review, change-impact-plan | Impact/boundaries, meaningful options and capacity/security/operations assumptions; compact decision and migration path when warranted |

Core triggers/inputs/outputs/tools/bounded steps/regression examples are canonical in
`.ai/config/core-capabilities.json`. `skills route` also recognizes UI, motion and
database language directly. Figma/image providers remain optional capabilities;
a generated image never substitutes for browser-rendered evidence.

## Measurement boundaries

`scripts/eval-developer.mjs <post-prompt1-snapshot>` compares deterministic routing on
seven equivalent existing-source cases, with 30 timing repetitions per case. It reports
returned clarification requirements, not actual human interruptions. It is not a model
quality trial. Live trials need an explicit model/provider and spend budget; unknown
cost, outcome quality, rework and review duration remain null. `metrics` derives cohort
facts from runtime events, including blocked, cancelled and unavailable tasks.
