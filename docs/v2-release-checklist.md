# 2.0.0 candidate release checklist

This is an unpublished local candidate. Version 2.0.0 does not mean the release
criteria have passed. Final measured counts, candidate digest, archive SHA256,
commands and evidence paths belong in the ignored release-candidate report so
recording results does not change the candidate under test.

The executable matrix is documented in [harness-test-matrix.md](harness-test-matrix.md).
`release-readiness.mjs` now enforces these obligations before publication; local
handoff success alone cannot reach the publish step. Use
[next-release-prompt.md](next-release-prompt.md) to continue the remaining work.

## Executable local validation

- Before creating a release tag, run `node scripts/release-readiness.mjs --preflight`.
  This read-only check identifies missing required matrix configuration without
  creating tasks, changing trust or running the full suite. `CONFIGURED` is not
  approval: current receipts, independent review and archive checks still apply.
  Tag and publishing-dispatch workflows run it before the platform matrix, so
  known configuration gaps fail in minutes rather than after a full CI run.
  PR and ordinary main validation continue even when release configuration is
  incomplete. A manual npm publish does not satisfy missing release evidence.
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

All mandatory unresolved items remain blockers. No tag, npm publication, merge,
deployment or real provider operation is authorized by this checklist. Local
completion, release verification and external action authority are separate.

## Trust boundary

The managed supervisor executes checks after worker completion; final APIs and
supported Stop adapters reject missing/stale evidence. A host must enforce its
hook and protect the trusted runner/control store. A Markdown instruction alone
cannot stop an unrestricted external agent from announcing success. Repository
merge enforcement also requires the server's required-check policy; adding a
workflow file locally does not activate branch protection remotely.
