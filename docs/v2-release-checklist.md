# 2.0.0 candidate release checklist

Package publication and full harness assurance have distinct evidence. A version
number alone does not establish either. Final measured counts, candidate digest, archive SHA256,
commands and evidence paths belong in the ignored release-candidate report so
recording results does not change the candidate under test.

## Package publication

Merging to `main` runs the package checks, platform matrix and real reference
workloads once. A separate packaging job freezes and tests the exact tarball,
then the publish job downloads it, uploads a new npm version and verifies registry
bytes and a clean installed CLI. Only then does it create the version tag and
publish the GitHub release. Tag pushes do not trigger a second workflow.

Increment `package.json` and the root lockfile version when a new release is
intended. If the version already exists with different bytes, publication is
skipped without changing the old package or tag. A retry of the identical archive
continues registry readback and GitHub release finalization without uploading again.

The publish job uses [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/)
with GitHub Actions OIDC. It does not use `NPM_TOKEN`. Node 24 supplies a supported
npm CLI (Trusted Publishing requires npm 11.5.1 or newer and Node 22.14.0 or newer).
The publish job requests `id-token: write`; npm exchanges the short-lived GitHub
identity for permission to publish and generates provenance.

Configure the package's **Settings → Trusted Publisher** on npm once:

| Field | Value |
| --- | --- |
| Provider | GitHub Actions |
| Organization or user | `phamhungptithcm` |
| Repository | `SatsunicAIAgentKit` |
| Workflow filename | `npm-publish.yml` |
| Environment | Leave blank |
| Allowed actions, when offered | Allow `npm publish` |

The workflow runs on GitHub-hosted runners. `repository.url` must match the GitHub
source for provenance. After correcting the npm configuration, rerun only the
failed publish job to reuse the already tested archive. A green test suite cannot
grant registry permissions. After a successful OIDC publication, remove the
unused repository `NPM_TOKEN` secret and revoke the old npm token if no other
workflow uses it. Never put credentials in release notes or logs.

## Full harness assurance (separate from package distribution)

The executable matrix is documented in [harness-test-matrix.md](harness-test-matrix.md).
`release-readiness.mjs` remains an explicit full-assurance audit. Its signed review
and external environment requirements do not run inside package publication and
must not be described as passed merely because an npm version was uploaded.
Installed projects retain their configured verification and review requirements.

- Build generated assets from canonical sources; never hand-edit dist.
- Run `node scripts/ci-verification.mjs --tier handoff` on a clean isolated copy
  of the exact working candidate with a fresh control store. It executes the same
  pinned registry/parsers as supervised tasks. Do not replace an existing trusted
  policy merely to suppress a source/policy migration blocker.
- Run `node scripts/ci-verification.mjs --tier release` for release obligations.
  This executes live npm advisory lookups for the kit and React/security fixtures,
  sending dependency names and versions to the configured registry. Run it with
  that scoped authority. Missing required advisory lookup is blocking even if
  local static rules pass.
- Freeze with `node scripts/freeze-release-candidate.mjs`; retain manifest SHA256.
  Install the identical archive independently on declared Node runtimes, verify
  an actual failing/passing/regressed check through public CLI, and preserve user
  files. Report the actual OS separately from package adapter conformance.
- Test actual published 1.4.1/1.7.1 and preserved post-Prompt-1 installations with
  `node scripts/verify-upgrades.mjs HISTORICAL_PACKAGES POST_PROMPT1_SNAPSHOT`.
  Preserve custom configuration, task history, authority and stale-evidence rules.
- Keep local tests, real browser/database workloads, synthetic provider tests and
  authenticated external evidence clearly labeled in the final report.

## Required evidence not supplied by local green checks

- Independent repository-trusted signed review of the exact final candidate and
  requirements; writer and reviewer cannot be the same authority.
- Remote CI and protection configured for the candidate. The local workflow
  intentionally rejects changed baseline verification scripts pending independent
  policy review. Baseline package scripts are preserved; additional 2.0 checks
  remain mandatory as separate candidate-bound CI handoff stages. Changes to
  verification policy still need independent review.
- Supported Linux/Windows and live agent-host validation. Conformance fixtures
  and macOS Node runtime smoke do not establish these environments.
- Authorized live dependency advisory analysis and applicable native security
  scanners; no whole-product security certification from release metadata checks.
- Approved visual baseline and any mandatory longer soak; short reference
  workloads do not stand in for sustained deployment measurements.
- Explicit model/provider and budget for repeated post-Prompt-1/2.0 trials.
  Deterministic route tests cannot establish model quality, productivity or cost.
  The [real-model pilot](live-model-benchmark.md) now supplies eight final-cohort
  trials and preserves three diagnostic trials. Its two small library tasks do
  not establish general productivity gains or replace signed release evidence.
- Live Slack and GitHub/provider validations for claims depending on those
  services. Unit/fake-provider tests do not create a real PR or send a message.

Unresolved items block a full-harness assurance claim, not the package distribution
workflow described above. They remain visible limitations until real evidence is
available. Publication does not authorize arbitrary provider operations.

## Trust boundary

The managed supervisor executes checks after worker completion; final APIs and
supported Stop adapters reject missing/stale evidence. A host must enforce its
hook and protect the trusted runner/control store. A Markdown instruction alone
cannot stop an unrestricted external agent from announcing success. Repository
merge enforcement also requires the server's required-check policy; adding a
workflow file locally does not activate branch protection remotely.
