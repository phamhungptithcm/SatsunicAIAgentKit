# CI and automatic releases

The repository has one automatic workflow owner per event. Development branches
use pull requests; only `main` has an automatic push workflow. A merge commit is
a new candidate, so main is verified independently of its PR merge-ref.

| Event | Owner | Behavior |
| --- | --- | --- |
| Work-branch push, no PR | None | Run checks locally or dispatch verification explicitly |
| PR opened/updated/reopened into `dev` | `ci.yml` | Work tier; cancel obsolete runs for that PR |
| PR into `main` | `ci.yml` | Integration tier |
| PR base retargeted | No automatic run | Close/reopen the PR to verify its new target |
| Title/body edit, ready-for-review or label change | None | No workflow run or waiting runner |
| Push to `dev` | None | Its incoming PR already ran; the outgoing PR into main owns promotion checks |
| Merge queue | `ci.yml` | Integration checks on the queue candidate |
| Push to `main`, unchanged version | `npm-publish.yml` | Verify the new commit, never publish |
| Push to `main`, stable version increase | `npm-publish.yml` | Full qualification, then automatic publication |
| Version tag or GitHub release created | None | No second validation or publication workflow |
| Manual dispatch | `ci.yml` | Explicit verification only |
| Reusable workflow call | `verify.yml`, `svn.yml` | Called once; no independent event or concurrency trigger |

Create work branches from `dev`, open a draft PR early and merge approved work
back to `dev`. Promote through a PR into `main`. A release needs an increasing
stable `package.json` version, matching lockfile version, and its `CHANGELOG.md`
entry. This is version-driven automation, not automatic version calculation.
There is no required release branch or manual tag step.

## Verification tiers

- **Work:** one canonical Linux/Node 24 handoff run. Runtime changes also run
  packed installation and focused native recovery on macOS/Windows Node 24.
  Relevant reference/SVN workloads are selected conservatively.
- **Integration:** canonical Linux checks on Node 20/22/24, macOS/Windows Node 24
  packed smoke and focused recovery, release reference workloads, and native SVN.
- **Release:** retain all nine existing OS/Node full-suite combinations. Freeze a
  candidate once, verify reproducibility, and clean-install those exact bytes on
  Linux/macOS/Windows before publication. Archive installs use Node 24; full source
  suites and platform packed smoke retain Node 20/22/24 coverage.

Changes to CI, package/lock files, verification policy or publication code select
release coverage even in a work PR. Unknown paths and unavailable diff history
also select the full tier. Docs are shipped in this package, so docs-only work
still receives canonical verification. There is no workflow-level path filter. Title/body edits do not trigger a workflow. One source push to an open PR creates
one verification run. The `edited` event is deliberately excluded: GitHub cannot
filter that event to target-branch changes without also creating runs for prose
edits. After retargeting a PR, close and reopen it to run the new target's checks.
Prefer a separate promotion PR from `dev` to `main` over retargeting a work PR.

Protect `work-suite` on `dev` and `required-suite` on `main`, with strict checks.
These distinct names prevent a lightweight dev result from satisfying main's
integration requirement after a retarget. Manual runs report `manual-suite` and
cannot substitute for a PR gate. Merge-queue checks use their target's gate name.

The immutable-baseline check preserves existing npm script definitions.
`ci-verification.mjs` still executes every canonical handoff obligation through
the actual verification engine. No baseline script or verification policy was
weakened. Linux canonical checks already include evidence, evals, build and packed
smoke, so the separate offline-evidence job and pack dry-run were removed.
Platform smoke performs its own prepack build; a redundant preceding build and
repeated full-suite recovery tests were removed. The regression catalog still
requires every test file to be mapped.

Packed smoke gives individual commands a three-minute limit and its nested
seven-scenario npm-update suite a separate fifteen-minute limit. The suite's
individual commands retain their own four-minute limits. This avoids terminating
healthy Windows runs at the aggregate three-minute mark. Failures report exit
status, signal, timeout/error code, elapsed time, stdout and stderr. Budgets remain
bounded by the surrounding canonical check or Actions job; no test is skipped or
retried into success. Platform jobs allow 25 minutes for development smoke and
60 minutes for release coverage, which also includes the full Windows suite.

The reusable gate requires every expected job result, including explicitly
planned skips, and rejects missing, failed, cancelled or unexpectedly skipped
jobs. PR/merge-queue runs expose the target-specific gate described above; main pushes
expose `required-suite`. Protect the matching check and require independent review
for workflow/policy changes;
CI success is executable evidence, not a replacement for independent review.

## Release authority and recovery

`npm-publish.yml` retains the existing npm OIDC workflow identity. PR and reusable
jobs have read-only permissions; only publication receives `id-token: write` and
`contents: write`. Third-party actions are pinned to reviewed SHAs. Verification
uses dependency-download caches; the artifact freeze and privileged publisher do
not consume PR-restored caches. Publication never installs source dependencies,
rebuilds, or invokes package lifecycle scripts.

The publisher downloads the exact artifact ID emitted by verification in the
same workflow run. The manifest binds package, version, commit and digest. Registry
readback verifies integrity, bytes and installed CLI before tag/release creation.
Tags that point elsewhere are conflicts, including tags attached to draft
releases; automation never moves them. Existing published releases must resolve
to the same source tag.

Publication is serialized with `queue: max` and `cancel-in-progress: false`.
GitHub's default queue permits only one pending job, so disabling cancellation
alone would still replace older pending requests. Ordering is not guaranteed:
the publisher also checks registry `latest` under the publication lock and will
not move it backwards. Release verification is not cancelled by a subsequent
main push. Obsolete verification-only main runs can be cancelled.

If publication or finalization fails, use **Re-run failed jobs** in the original
main run. Successful validation/package jobs and their original artifact are
reused; a new dispatch is not a recovery mechanism. Identical existing npm bytes
resume readback/finalization without another upload. Different bytes fail.
An already-published version detected before a fresh build stops with recovery
instructions. Expired artifacts require maintainer investigation; never rebuild
an archive and label it the original verified candidate.

Metadata readback retains its bounded retries. Transient tarball HTTP errors now
also retry (six attempts, ten seconds apart); integrity and installation failures
are never retried into success. Keep the original run and artifact for diagnosis.

## Local validation and rollout

Run with supported Node 24:

```sh
npm ci --no-audit --no-fund
node --test test/ci-workflow.test.mjs test/published-package.test.mjs
node scripts/supply-chain-check.mjs
node scripts/ci-verification.mjs
```

Run `actionlint` for workflow syntax and expression checks. actionlint 1.7.11 does
not recognize GitHub's documented `concurrency.queue` field. With that version,
use only the following narrowly scoped schema exception, together with the
contract tests that require exactly `queue: max` in the publication job:

```sh
actionlint -ignore 'unexpected key "queue" for "concurrency" section'
```

This exception does not suppress other YAML/expression errors. Remove it when
updating to a linter version that recognizes the field.

Rollout requires merging this change, creating `dev` from the intended integration
baseline, and verifying `dev` requires `work-suite` and `main` requires `required-suite`.
Replace old individually named required matrix jobs only after the new gate is
present and passing. Do not remove protection before the replacement gate exists.
Check the npm trusted publisher's repository/workflow identity; keep its filename
unchanged. These host changes are not performed by editing workflow files.

Validate a dev PR, main PR, merge queue, unchanged-version main push and the next
approved version release in GitHub. Test recovery by retaining the original run,
not by publishing a throwaway production version. Native Windows/Linux Actions,
remote protection and real OIDC publication require hosted evidence. Local
contract tests do not prove those surfaces. Record comparable p50/p95 wall time,
raw runner-minutes and failure rates before claiming a measured speedup.

References:
- [GitHub concurrency and pending queues](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)
- [Reusable workflows and concurrency](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations)
- [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/)
