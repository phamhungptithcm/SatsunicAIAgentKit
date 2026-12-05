# Reuse and configuration enforcement

Implementation candidate: `/private/tmp/ai-agent-kit-reuse-config-20261204`.
Source baseline: `32c4e980244d51a5636de595f9666fcffcfa85de`, plus inherited
language-detection work preserved at isolation. Validation did not publish a
package or deploy the kit.
The intentionally cleared workspace remains intact. Another checkout continued
changing during this work; its files were not overwritten.

## Outcome

New kit-generated verification policies require reuse/configuration evidence
before verified task completion. The agent prepares it and runs checks in its
existing chat workflow. The user does not need a separate new CLI workflow.

- Production changes require current source references, reuse decisions and
  affected-caller evidence, followed by authenticated independent review.
- New/touched exact duplicates require a fix or a pinned independent exception.
  Renamed Python structural clones and JS/TS lexical similarities require review;
  they are not proof that two functions have the same meaning.
- Changed configuration consumers require an inventory and executed scenarios for
  valid, missing, empty, malformed, boundary, precedence, isolation and redaction
  behavior. The runner compares observations with pinned expectations.
- Configuration results must match setting names and build/runtime phase.
  Unrelated green tests, fast-only runs and deferred release checks cannot cover
  the obligation. Missing evidence blocks verified completion.
- Independent code-quality review must reference the current quality record and
  configuration execution receipts. Replacing the record after review invalidates
  approval even though runtime evidence files are outside the code snapshot. The
  quality hash also includes the immutable baseline commit and detector findings;
  the existing policy validator already rejects mutable baseline references.

These requirements extend the existing policy, receipts, Pulse findings and
independent-review mechanisms. They do not create a second approval system.

## Changes and review findings

| Area | Change and impact |
| --- | --- |
| Verification selection | Include both sides of renames and dependency impact. Renaming production code into an excluded directory no longer hides its original path. |
| Source analysis | Bounded exact/same-file clones, Python AST candidates, JS/TS lexical candidates, configuration consumer/literal checks and explicit unsupported-parser coverage. |
| Staging | A different staged and working source cannot share passing evidence. |
| Exception validation | Invalid dates fail closed. Existing cross-file Pulse identities remain compatible; same-file findings are added. |
| Configuration runner | Executes the pinned probe, rejects missing/skipped/mismatched observations and withholds raw failure output that could contain credentials. |
| Python results | Require a real passing pytest summary; multiline summaries work, while empty/all-skipped/nonzero-exit runs fail. |
| Operator status | Resolve missing quality evidence before presenting independent review as the next step. |
| Skills and rules | Small additions to fix/implement skills and engineering rules point to one shared guide. Generated host assets are synchronized. |
| Handoff | Task reports show enforcement, source coverage, missing scenarios and the review record. Human and PR reports include reuse/configuration evidence. |

The harness found and corrected the rename gap, multiline pytest false failure,
invalid-date waiver handling, secret-bearing configuration diagnostics, premature
review status, and compatibility of existing Pulse fingerprints.

## Validation

Machine evidence and detailed scenario mappings are in
`docs/evidence/reuse-configuration-2026-12-04/`.

- Focused acceptance: 30 tests passed, zero skipped. A final source-order regression
  rerun passed four affected scenarios.
- Real Python/Playwright: eight configuration categories passed against isolated
  HTTP consumers; two Chromium cases passed. A deliberately incompatible shared
  helper failed the browser assertions and blocked completion. Missing Chromium
  failed. Cancellation closed the browser, stopped the local service, and exited
  the actual Playwright driver process.
- Native hosts: installed Codex 0.155.0 and Claude tested with a loopback scripted
  provider. Each fresh session bound its task, ran one verification turn and
  refused completion without quality evidence. No paid model calls were used.
- Policy migration: explicit legacy state, signed enabling proposal, rejected
  self-approval, and signed rollback to explicit legacy behavior passed.
- Package: cold install, installed quality assets/runtime, repeated setup and
  customization-preserving upgrades were exercised. The existing seven npm
  update/recovery scenarios are retained.
- Full suite: 637 passed, 24 skipped, zero failures. Final source-specific regressions were rerun separately.
- Native SVN follow-up: all 24 previously skipped scenarios passed in the strict
  Linux arm64 harness, plus parser and prerequisite checks: 26 passed, zero failed,
  zero skipped. Missing native tools correctly fail the strict harness. See
  [SVN qualification](evidence/reuse-configuration-2026-12-04/svn-qualification.md).
- Static validation: lint, syntax, canonical asset validation, both edited skill
  validators and harness inventory passed.

Native-host evidence proves dispatch/binding/Stop behavior for the tested host
versions. It does not evaluate model intelligence or promise that every sentence
in a host's chat is controlled by the kit. Signed reviewer identities in the
acceptance fixtures are test identities, not an independent audit of this patch.

## Cost and coverage

Two local source-scan observations, without caching:

| Synthetic project | First scan | Second scan |
| --- | ---: | ---: |
| 6 source files | 309 ms | 255 ms |
| 251 source files | 2,976 ms | 2,555 ms |

These measure source inspection only, not whole-task latency, model tokens or
financial savings. Existing execution receipts are reused only under the existing
candidate/tool/policy freshness rules. No claim of best cost or time savings is made.

The scan limits are 3,000 current-plus-baseline files, 128 KiB per source and 8 MiB
total, with bounded detector output. Exceeding a limit blocks analysis. Structural
support is Python AST and JS/TS lexical candidates; other languages and incomplete
caller coverage require explicit source review. Literal checks are conservative,
not whole-program data-flow analysis. Small or semantically equivalent duplicates
can still require human judgment.

Existing pinned policies are not silently modified: they remain
`LEGACY_UNENFORCED` until independently reviewed migration. Secret configuration
probes must emit safe observations, not secret values. The kit does not certify
that arbitrary application logs, generated bundles or remote deployments are
secret-free without corresponding project checks.

## Review and integration

The source candidate contains the implementation, tests, shared guide and generated
assets. The local `candidate.patch` is relative to the source HEAD and includes
inherited language-detection work; `changed-source.json` identifies changes since
isolation. The unpublished archive and redundant patch remain local; their
metadata is retained with the evidence.
Review overlap before integrating with the concurrently edited checkout. Do not
restore the intentionally removed application or blindly apply a cumulative patch
on top of the other chat's newer changes.

## MR #119 integration

Integrated onto `hunpeolabs/npm-update-20261204` at baseline
`450a85133bbbd2fe187a06030e9e712f3b2b2619`. The newer canonical repository
metadata and existing fixture fixes are preserved. Only the generated SBOM
conflicted; rebuilding regenerated it from the combined package metadata.

- Reuse/configuration, verification and update-journey regressions: **73 passed,
  zero failed, zero skipped** ([log](evidence/reuse-configuration-2026-12-04/mr119-integration.log)).
- Package/provenance regressions: **9 passed, zero failed, zero skipped**
  ([log](evidence/reuse-configuration-2026-12-04/mr119-package.log)).
- Build, lint, syntax validation and whitespace checks passed.
- Runtime source, installed assets, and the native SVN harness are unchanged from
  the validated implementation. Earlier archive hashes identify the original
  candidate; they do not describe a new archive built from this integration.
- Remote CI for the integrated commit is separate from the prior MR baseline CI.
