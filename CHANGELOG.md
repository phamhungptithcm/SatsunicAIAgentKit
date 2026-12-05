# Changelog

All notable changes to this project will be documented in this file.

## 2.2.0 - 2026-12-05

- Add opt-in Mendix setup for Codex and Claude Code: project/version detection, mxcli/MCP configuration, model inspection, search and impact analysis. Production model writes remain disabled pending qualification.
- Load detailed procedures on demand, preserve mandatory skills and task facts within context budgets, and update routing safely when the user changes scope.
- Upgrade in place with preserved custom settings, reviewed conflict recovery, npm range/dependency handling, visible setup progress and activation checks.
- Add SVN working-copy installation, native change inspection, reviewed text-conflict resolution, scoped file/property checkpoints and interrupted-restore recovery.
- Detect project checks for Python, Rust, Gradle, CMake, Dart/Flutter, Swift packages and Mendix alongside npm/Maven.
- Require applicable performance/resource, code reuse and configuration evidence under new policies; preserve reviewed migration for existing pinned policies.
- Improve plans, progress and final reports with task-specific formats, writing guidance and visible evidence limits.
- Fix native permission handling, read-only routing, path/symlink guards, repeated verification, sandboxed task intake, runtime resolution and host configuration merges.
- Fix first-install detection, staged/renamed-source verification gaps, Python result parsing and sensitive configuration diagnostics.
- See [release notes](docs/releases/v2.2.0-smoother-upgrades.md) for the complete product changes, installation commands and support boundaries.

## 2.1.0

- Connect Codex and Claude conversations to repository-scoped engineering tasks and completion evidence.
- Preserve resume, fork, interruption and single-writer ownership without losing prior task history.
- Reuse current passing evidence; reverify source changes and bound failed Stop continuations.
- Keep help-only chats lightweight and preserve native host approval decisions.
- Bind installed hooks to the bootstrap runtime so both npx commands work without a project dependency.
- Add 23 adversarial chat tests, eight native scripted-provider scenarios and a reproducible check-reuse benchmark.
- Refresh the README banner, badges, workflow, task memory and efficiency chart; retain both installation commands.
- See [release notes](docs/releases/v2.1.0-embedded-agent-workflow.md) for purpose, evidence and upgrade requirements.

## 2.0.0 - 2026-11-30

- Make repository-aware engineering the default entry; product discovery is explicit.
- Preserve Prompt-1 authoritative checks, independent review, staged verification and bounded recovery.
- Add task status/watch, executable check tiers, scoped work units and recoverable installation lifecycle.
- Keep provider simulations, local reference runs, remote CI and authenticated review distinct.
- `typecheck` remains a deprecated alias; `syntax` names the kit's JavaScript syntax validation honestly.
- See `docs/v2-migration.md` and the generated release evidence for supported scope and outstanding gates.

## 1.7.1 - 2026-10-02

- Initialize the clean-install Git repository before package postinstall.
- Retry temporary registry metadata unavailability within a bounded ten-minute wait; permanent errors and integrity mismatches still fail closed.
- Add regression coverage for command ordering, delayed visibility, retry exhaustion and permanent failures.

## 1.7.0 - 2026-10-02

- Add candidate-bound delivery contracts, signed independent review and release/sanity evidence.
- Add 21 production harness controls for documentation, planning, stack, code/API, performance/memory, security and operations.
- Add eight-step progress view and safe read-only flow inventory.
- Preserve Product Genesis under `product`; introduce execution evidence under `delivery`.
- Harden release archive/readback integrity and document truthful host and production evidence limits.
- See [full release notes](docs/releases/v1.7.0-evidence-bound-delivery.md).

## v1.6.1 — 2026-08-21 — Product Genesis Auto Entry

- Added a Conversation Entry Gate before Repository Intelligence so users can
  describe a raw product idea naturally without naming Product Genesis, v1.6,
  or a stage skill.
- Added local deterministic `intent detect` and `intent eval` CLI surfaces with
  Vietnamese/English semantic signal groups, explainable reason codes,
  explicit ambiguity, and privacy-minimized routing output that neither repeats
  the raw request nor adds it to routing evidence. Existing task and Product
  Workspace records keep their separately governed goal or idea fields.
- Added bounded `product discover` workspace inspection. A single active
  product can resume through `product resume` and `product next`; multiple,
  conflicting, missing, or corrupt workspaces fail closed instead of being
  selected silently.
- Integrated Product Genesis auto-entry into governed task creation while
  preserving existing-system routing, named-human exact-hash approvals, and
  separate authority for code, GitHub writes, commits, deployment, and release.
- Added 50 multilingual product-intent cases, expanded canonical skill routing
  to 53 cases, adapter instruction conformance, workspace-integrity tests, and a
  local warm in-process routing benchmark.
- Auto-entry is deterministic only where the kit owns the runtime or a supported
  host entry hook. Instruction-only hosts remain advisory and are described as
  such rather than being presented as enforced.

## Unreleased — v1.6.0 Product Genesis

- Added a governed idea-to-production Product Genesis workflow for users who
  begin without a codebase, BRD, product specification, or architecture.
- Added a Product Genesis orchestrator plus sixteen routed stage skills, including hypothesis/experiment validation,
  business viability, product trust/data assurance, capacity-bounded iterations,
  production readiness, live operation, and retirement/data deletion.
- Added a sealed local Product Workspace runtime and CLI with immutable artifact
  heads, bounded decision questions, classified context, hash-chained events,
  stale-approval detection, cross-artifact analysis, and resume/next actions.
- Added append-only idea, research, BRD, business-rule, specification, design,
  approval, traceability, backlog, GitHub-plan, convergence, and change schemas
  with named-human exact-hash approval gates.
- Added `LEAN`, `STANDARD`, and `HIGH_ASSURANCE` design depth, preview-first
  duplicate-protected GitHub issue synchronization with repository-trusted
  Ed25519 member authorization, one-use nonces, reconciliation-gated retries, and requirement-to-code/test/evidence
  convergence checks before release review.
- Added Product Genesis rules and quality profiles for evidence, privacy,
  business analysis, requirements engineering, delivery, and release truth.
- Added immutable evidence receipts bound to repository identity, full Git commit,
  forge hostname and path, regular-file SHA-256, authorized provider verification, expiry, trust level,
  environment attestation, and fail-closed drift detection.
- Added Alpha and investment gates; business case, unit economics, pricing/GTM,
  accessibility, market privacy/legal, threat/security, migrations and retained
  data; Sprint-style execution; CI/CD, infrastructure, observability, incident,
  load, restore/rollback, analytics, support, and retirement dossiers.
- Added immutable limited/production release candidates, portable Markdown
  dossier export, adversarial evidence tests, and dossier latency benchmarking.
- Added an exact-commit external-skill provenance lock. Mixed-license catalogs
  remain reference-only; adapted sources require an allowed license, source
  hash, manual review, and quarantine without executing upstream code.
- Added fail-closed capability coverage validation across all canonical skills,
  dispatch modes, routes, source provenance, manifest entries, and required
  Product Genesis artifacts.
- The clean release candidate is stacked on v1.5.0 and preserves v1.4.1 Pulse,
  Team Control Plane, and released Product Language capabilities. Merge, tag,
  GitHub Release, npm publication, deployment, and production activation remain
  separately authorized and unperformed.

## Unreleased — v1.5.0 Repository Team Control Plane

- Added authenticated member, agent, host, and service identities with bounded
  roles, capabilities, expiry, issuer/subject binding, and evidence digests.
- Replaced split registry/queue JSON writes with one Git-common-dir SQLite
  authority using WAL, full synchronous durability, foreign keys, immediate
  transactions, strict schema checks, bounded migration backups, and recovery
  health evidence.
- Added repository-trusted Ed25519 delegation, revocation, short-lived signed
  action envelopes, and durable nonce replay rejection. Legacy HMAC identities
  remain explicitly degraded and cannot satisfy release-grade CLI admission.
- Added cross-task claims, optimistic revisions, heartbeats, monotonic fencing
  tokens, result freezing, and evidence-gated takeover. Expiry alone no longer
  permits a conflicting writer to take ownership.
- Added exact-parent and isolated-worktree admission for writers plus plan-first
  provisioning and owned cleanup controls.
- Added immutable change packages verified against real Git commits, ancestry,
  paths, and binary diff digests; exact-input independent review, authenticated
  CODEOWNERS approvals, protected-surface evidence, atomic Integration Owner
  admission, dependency ordering, and rollback references.
- Added authenticated replay-protected host attestations, ledger-derived
  privacy-safe metrics/SLOs, and a four-mode benchmark requiring unique signed
  runtime receipts across at least 30 comparable task cases.
- Added v1.5 CLI surfaces, canonical schemas, guard/workflow/operator guidance,
  migration documentation, adversarial tests, and regenerated distribution
  artifacts on the v1.4.1-based release candidate.
- The local registry does not claim cross-host distributed consensus; synthetic
  tests do not prove real-world productivity or world-class quality.

## 1.4.1 - 2026-08-20

- Replaced aggregate-only cycle and boundary comparison with stable finding
  fingerprints and explicit `new`, `unchanged`, `updated`, and `fixed` states.
- Added truthful supported, unsupported, policy-excluded, external, unresolved,
  ambiguous, and parse-failed coverage semantics; unsupported source can no
  longer appear as complete analysis.
- Split analysis and policy digests, moved baseline compatibility from package
  version to analyzer semantic versions, and added explicit v1 migration
  previews without silent cross-version comparison.
- Added evidence-tiered adapters, comment-aware JavaScript/TypeScript parsing,
  tsconfig/workspace resolution, Python AST evidence, and optional bounded Go
  and Cargo resolver provenance.
- Added a typed, component-aware file graph, layer and public-API findings, cycle witnesses,
  base/head diff, changed edges, affected components, and dependency paths.
- Added non-authoritative content-addressed caching, one end-to-end deadline,
  bounded artifact writing, and digest-addressed graph and inventory shards.
- Added forbidden, required, transitive, layer, public-API, and no-new-finding
  policy rules with approved evidence-tier requirements.
- Added exact integrity-bound expiring waivers that fail closed when invalid,
  expired, future-dated, or tampered; CI cannot create baselines or waivers.
- Added `pulse doctor`, `pulse policy validate`, `pulse diff`, baseline inspect
  and migration preview, richer explain output, SARIF export, and hash-chained
  local trend history.
- Added a seven-language golden dependency graph, mutation gates for finding
  identity and coverage honesty, cache and waiver adversarial tests, artifact
  bounds, and measured precision/recall output through `npm run eval:pulse`.
- Added the separately approved Product Language Gate and natural UI/UX writing
  skill, including mandatory workflow, routing, adapter, quality-profile, and
  final-review integration.

## 1.4.0 - 2026-08-19
- Added a clean-room, first-party Architecture Pulse contract with canonical
  hashing, stable reason codes, explicit evidence states, metric/extractor
  versioning, and mandatory coverage and confidence.
- Added a Git-aware, local-only scanner with repository containment, symlink
  and hard-link refusal, generated/vendor filtering, deterministic ordering,
  and bounded file, byte, and execution budgets.
- Added conservative dependency extraction for JavaScript/TypeScript, Python,
  Go, Rust, Java/Kotlin, and C#, with explicit manifest-only cross-language
  bridges and visible unresolved/unsupported evidence.
- Added evidence-backed dependency graphs, strongly connected components,
  condensation depth across all roots, module cohesion, boundary integrity,
  hotspot concentration, fan-in/fan-out, and bounded blast-radius signals.
- Added repository-bound, tamper-evident baselines and explicit regression
  policy for cycles, boundaries, depth, cohesion, hotspots, blast radius,
  coverage, and confidence. The aggregate Pulse index remains diagnostic only.
- Added `pulse scan`, `pulse baseline create|verify`, `pulse check`, and
  `pulse explain` CLI workflows with stable JSON, concise text, task binding,
  distinct exit codes, and contained artifact writes.
- Integrated digest-valid, task-bound Pulse evidence into final task reports
  and optional Change Passport assurance without changing approval authority.
- Added deterministic, polyglot, adversarial filesystem, stale/tampered/foreign
  baseline, policy, CLI, task-report, Passport, and packed-package coverage.
- Added canonical configuration/result/baseline/comparison schemas and complete
  workflow, trust, adoption, limitation, and clean-room documentation.
- Added clean-room documentation and release guidance confirming that v1.4.0
  contains no Sentrux code, dependency, service, telemetry, or compatibility
  layer.

## 1.3.0 - 2026-08-15

- Added canonical `memory-entry-v3`, transactional local SQLite storage,
  reviewed subagent candidate promotion, and scoped retrieval receipts.
- Added signed repository-bound interchange, verified remote adapter
  boundaries, migration and recovery controls, adversarial coverage, and
  release-assurance documentation.

## 1.2.0 - 2026-08-14

- Added a local-first Plugin Trust Center with versioned manifests, previewable
  lifecycle changes, provenance and compatibility checks, least-privilege
  invocation, tamper quarantine, and hash-chained receipts.
- Added privacy-safe run traces shaped for OpenTelemetry GenAI conventions and
  a reproducible Agent Reliability Benchmark with explicit denominators,
  failures, unknown costs, limitations, and bounded claims.
- Added reproducible traceability cases and release-proof contracts suitable
  for product demos without presenting synthetic evidence as production proof.
- Added six auto-routed workflows for decision/run tracing, safe recovery,
  governed plugin authoring and trust review, reliability benchmarking, and
  agent-runtime investigation, with English and Vietnamese routing fixtures.
- Added dedicated runtime, plugin-development, and agent-evaluation quality
  profiles plus fail-closed trace-completeness, plugin-activation, and
  resume-safety gates.
- Added preview-first `plugin init` scaffolding, explicit trace/plugin adapter
  capability states, and CI verification for canonical release evidence.
- Hardened plugin trust so self-signed keys require repository enrollment,
  invocation authority requires signed single-use capabilities, untracked
  worktree drift blocks resume, and unverified plugins make Trust Center health
  fail closed.
- Added an append-only, hash-chained Decision Chronicle with explicit approval,
  rejection, supersession, revocation, invalidation, and repository provenance.
- Added portable Run Envelopes, stale-state detection, non-destructive recovery
  previews, redacted `.aakrun` exports, local trace output, and `ai-agent-kit
  why` intent lookup.
- Added TraceLab scenarios for failure paths, parent drift, plugin escape,
  incomplete evidence, interrupted agents, and conflicting findings.

## 1.2.0 - 2026-08-14

- Added a local-first Plugin Trust Center with versioned manifests, previewable
  lifecycle changes, provenance and compatibility checks, least-privilege
  invocation, tamper quarantine, and hash-chained receipts.
- Added privacy-safe run traces shaped for OpenTelemetry GenAI conventions and
  a reproducible Agent Reliability Benchmark with explicit denominators,
  failures, unknown costs, limitations, and bounded claims.
- Added reproducible traceability cases and release-proof contracts suitable
  for product demos without presenting synthetic evidence as production proof.
- Added six auto-routed workflows for decision/run tracing, safe recovery,
  governed plugin authoring and trust review, reliability benchmarking, and
  agent-runtime investigation, with English and Vietnamese routing fixtures.
- Added dedicated runtime, plugin-development, and agent-evaluation quality
  profiles plus fail-closed trace-completeness, plugin-activation, and
  resume-safety gates.
- Added preview-first `plugin init` scaffolding, explicit trace/plugin adapter
  capability states, and CI verification for canonical release evidence.
- Hardened plugin trust so self-signed keys require repository enrollment,
  invocation authority requires signed single-use capabilities, untracked
  worktree drift blocks resume, and unverified plugins make Trust Center health
  fail closed.
- Added an append-only, hash-chained Decision Chronicle with explicit approval,
  rejection, supersession, revocation, invalidation, and repository provenance.
- Added portable Run Envelopes, stale-state detection, non-destructive recovery
  previews, redacted `.aakrun` exports, local trace output, and `ai-agent-kit
  why` intent lookup.
- Added TraceLab scenarios for failure paths, parent drift, plugin escape,
  incomplete evidence, interrupted agents, and conflicting findings.

## 1.0.1 - 2026-08-13

- Published the redesigned npm README that presents AI Agent Kit as the
  performance and assurance harness around AI coding agents, with a clearer
  workflow, context model, capability map, honest adapter boundaries, and
  installation paths.
- Updated the npm package description to match the new product positioning.

## 1.0.0 - 2026-08-13

- Added governed, client-neutral skill routing with a versioned single source,
  weighted literal rules, explainable match evidence, fail-closed abstention,
  path and symlink coherence checks, and regression fixtures for accuracy,
  coverage, false-positive rate, and per-route recall.
- Added a versioned SEO/GEO evidence contract with schema validation, a worked
  example, a measurement plan, and stricter claim, indexing, structured-data,
  localization, accessibility, performance, and security review boundaries.
- Unified Agent Proof Replay, final task reports, Change Passports, and release
  readiness so missing acceptance evidence, required gates, clean Git state,
  compiled context, or healthy orchestration cannot fail open.
- Bound canonical skill routing and context-pack hashes into task and team
  dispatch contracts, and added recoverable hash-bound team ingest
  transactions across handoff, state, analytics, and journal updates.
- Made runtime, evaluation, proof, and routing CLI failures return non-zero;
  required verified host capabilities before native subagent execution; and
  kept cancellation pending until the host confirms it.
- Hardened source and package hygiene plus packed-package tests so local
  approval notes, repository indexes, generated databases, npm logs, and Python
  bytecode cannot enter commits or the published tarball.
- Added an evidence-backed additive AI change-assurance deep review and staged
  discovery plan covering repository intelligence, approval, execution,
  verification, and release-proof integration gaps.

## 0.9.1 - 2026-08-09

- Upgraded Agent Department from plan-only orchestration to a host-bridged,
  dependency-aware execution loop with dispatch, heartbeat, structured result
  ingestion, cancellation, bounded retries, and explicit orphaned-writer
  handling.
- Added content-minimized hash-chained team journals, optimistic team-contract
  writes, idempotent result retries, state/journal reconciliation, and
  fail-closed recovery for stale or unsafe work.
- Added an offline `team demo` that exercises the real planner, approval gate,
  shared context, assurance rejection, fix loop, and fresh independent review
  while clearly identifying simulated host behavior.
- Added `team watch` JSON, text, and standalone HTML timelines for reviewable
  execution proof without prompts, conversations, source content, secrets, or
  chain-of-thought.
- Added evidence-bound live Codex and Claude conformance attestations that keep
  declared adapter capability, deterministic contract tests, and observed host
  execution as separate evidence levels.
- Added a three-mode benchmark contract for single-agent, ungoverned
  multi-agent, and Agent Department runs with fixed task/commit/host/model
  bindings and explicit `INSUFFICIENT_EVIDENCE`, `PARTIAL`, and
  `SYNTHETIC_ONLY` outcomes.
- Expanded canonical policy, schemas, skills, generated adapter surfaces,
  documentation, tests, and value-first product copy for the Agent Department
  proof loop.

## 0.9.0 - 2026-08-09

- Added a versioned adapter SDK and canonical capability registry covering
  instructions, skills, roles, hooks, permissions, the governed action
  gateway, evidence, ownership, limitations, and required capabilities for all
  12 supported coding agents.
- Added adapter discovery, inspection, capability-matrix, and executable
  conformance commands with fail-closed validation for missing or unsafe
  adapter surfaces.
- Expanded the GitHub Copilot adapter with repository-wide and path-specific
  instructions, focused custom agents, native skill delivery, and a scoped
  pre-tool approval hook that does not block read-only inspection or tests.
- Added explicit Agent Skills, MCP 2026-07-28, and optional A2A 0.3.0
  compatibility contracts, namespaced extensions, and executable standards
  conformance. A2A remains disabled and unnecessary for single-agent work.
- Added regression coverage for registry integrity, missing surfaces, Copilot
  bootstrap assets, hook decisions, standards versions, and portable skill
  conformance while preserving existing Claude and Codex behavior.

## 0.8.0 - 2026-08-04

- Added signed, versioned organization, team, repository, and task policy
  overlays with explicit precedence, compatibility gates, locked-rule conflict
  detection, provenance, and effective-policy diffs.
- Added privacy-preserving local outcome analytics with versioned metric
  definitions, explicit denominators and missing-data handling, before/after
  comparison, and evidence thresholds for product claims.
- Added approved-memory lifecycle 2.0 with expiry, review dates, revocation,
  supersession, source-commit reachability, deterministic retrieval,
  provenance, and health reporting.
- Added Agent Proof Replay: a redacted offline HTML replay, machine-readable
  proof, PR card, trust badge, and opt-in OpenTelemetry-compatible export.
- Added a zero-config governed demo and policy developer commands for key
  generation, bundle initialization, signing, verification, and effective diff.
- Added read-only policy simulation that returns the same allow, ask, or deny
  decision contract without recording a receipt or executing an action.
- Added Failure Lab manifests with preview-first, shell-free failure-path
  execution, bounded non-secret injection, redacted output hashes, and
  tamper-evident reports.
- Added repository-trusted Ed25519 Change Passports that bind READY Agent Proof,
  Git state, review and evidence integrity, and optional passing Failure Lab
  reports to an independently verifiable signature.
- Added constraint-driven system design with automatic intent triggering,
  normalized scale/latency/reliability/security/cost contracts, deterministic
  capacity and unit-cost arithmetic, official-source pricing rules, staged
  architecture options, and fail-closed evidence statuses.
- Added a composable system-design quality profile, copy-ready prompt,
  architecture workflow, report and model templates, progressive references,
  cross-agent skill delivery, and golden cases for high-scale, concurrency,
  consistency, security, pricing, and premature-complexity failures.
- Added the `architecture` CLI for request validation, capacity modelling,
  official AWS/GCP/Azure pricing lookup with reviewed local snapshots,
  benchmark planning and evidence import, artifact build/verify/diff, and
  executable design-quality evaluation.
- Added tamper-evident, commit-bound architecture evidence packs with offline
  visual reports, constraint-to-validation traceability, workload playbooks,
  security control ownership, fail-closed staleness, and Agent Proof binding.
- Added zero-friction `architecture quick`, `start`, and `status` flows that
  turn a short goal plus optional constraints into a saved request, at most
  three useful questions, copy-ready next steps, and current/stale design
  visibility without requiring users to author JSON first.
- Added reviewed pricing-snapshot attachment to the capacity model and a
  dedicated architecture evidence card in the offline Agent Proof report.
- Added the Agent Department Orchestrator: automatic solo, product, bug, or
  assurance workcell selection with bounded fan-out, one write owner,
  dependency-aware assignments, native Codex/Claude dispatch contracts, and a
  non-blocking serial-persona fallback for other hosts.
- Added team plan, start, status, record, and report commands; tamper-evident
  workcell state; independent-review enforcement; review-fix-review history;
  and team evidence in Agent Proof Replay.
- Added the Team Context Protocol with versioned shared briefs, assignment
  leases, duplicate-work and write-overlap prevention, structured evidence
  handoffs, stale dependency detection, explicit conflict decisions, and
  optimistic concurrency.
- Added orchestration policy, workflow, schemas, offline eval cases, packaged
  CLI coverage, and a concise README product story for right-sized agent teams.

## 0.7.0 - 2026-08-03

- Added a mandatory final implementation-review gate before successful agent handoff, covering requirement match, security, code quality, failure paths, error handling, production readiness, and trade-offs.
- Added a tamper-evident runtime review ledger and fail-closed `REVIEW_READY` transition, plus final-report sections for reviewed dimensions, findings, fixes, residual risks, and limitations.
- Made final review iterative: agents must fix, verify, and review again until a fresh cycle passes, while preserving the complete finding and remediation history.
- Added a replayable offline end-to-end evaluation harness with versioned
  Claude Code and Codex trajectories, outcome and trajectory checks, explicit
  cost/latency/action budgets, failure taxonomy, and material or statistical
  regression gates.
- Added deterministic JSON and reviewer-focused Markdown PR evidence packages
  covering task contracts, facts and assumptions, changed files,
  approval-to-diff scope, quality gates, receipt verification, and remaining
  uncertainty without embedding raw logs.
- Added high-signal review metrics with explicit numerators and denominators,
  noise and duplicate penalties, severity calibration, actionable and accepted
  fix rates, escaped defects, latency, confidence intervals, and preserved
  human disagreement.
- Added offline GitHub Actions coverage, versioned schemas, starter fixtures,
  workflow guidance, CLI commands, security boundaries, and regression tests
  for the v0.7.0 evidence-quality contract.

## 0.6.1 - 2026-08-01

- Added a cross-agent `humanize-writing` skill with progressive-disclosure
  pattern and voice references, meaning-preserving rewrite rules, and a
  dedicated human-writing quality profile.
- Extended canonical skill synchronization, bootstrap, validation, and
  ownership tracking so bundled text references ship with generated skills.
- Added an original evidence-based website marketing skill with discover, plan,
  implement, experiment, measure, and audit modes composed with SEO/GEO,
  design, animation, accessibility, privacy, and governed external actions.
- Added marketing context, brief, claim ledger, experiment, and review
  artifacts, plus integrity rules, quality checks, and golden cases for proof,
  message match, dark patterns, measurement, attribution, consent, low-traffic
  experiments, localization, and external publish/send/spend boundaries.
- Hardened canonical skill-resource synchronization against source and
  destination symlinks, path escape, unsupported resource types, and unbounded
  file count or size.
- Fixed malformed Java and frontend HTML/CSS quality-profile YAML and added
  fail-closed YAML validation with optional full-parser verification.

## 0.6.0 - 2026-07-31

- Added an evidence-derived final task report with weighted acceptance progress,
  completed and remaining work, commit-bound quality gates, Git cleanliness,
  scoped known-issue language, fail-closed production readiness, and blockers.
- Added privacy-minimized token usage recording for provider responses, adapter
  telemetry, cumulative sessions, deduplicated events, OpenAI and Anthropic
  cache semantics, exact model pricing, and explicit estimated, partial, or
  unavailable cost states.
- Added `runtime criterion record`, `runtime check record`, `runtime usage
  record|summary`, and `runtime task report` text, compact, and JSON surfaces,
  plus cross-agent completion guidance and fail-open Claude/Codex stop hooks.
- Added a universal action gateway that normalizes each protected action,
  enforces capability and policy at the execution boundary, invalidates stale
  authorization, and records privacy-minimized decision, execution, and
  verification receipts with stable reason codes.
- Added a deny-by-default MCP broker with exact server identity, scoped tools,
  filesystem and network boundaries, timeouts, persistent rate limiting,
  credential isolation and redaction, registry-drift review, and offline
  security fixtures for prompt injection, SSRF, token passthrough, and unsafe
  local startup.
- Routed Claude Code and Codex tool hooks through the same optional governed
  gateway while preserving normal bootstrap behavior when no governed task is
  active.
- Added runtime and MCP CLI surfaces, canonical workflows and generated skills,
  adapter guidance, validator coverage, and architecture documentation.

## 0.5.0 - 2026-07-29

- Added migration-safe `update --apply` with deterministic three-way decisions,
  dry-run parity, local-edit preservation, conflict evidence, backups,
  transaction journals, rollback, path/symlink protection, and machine-readable
  reports.
- Added a task-aware context compiler with deterministic selection, mandatory
  policy, approved memory, provenance, token budgets, JSON/Markdown output, and
  fail-closed READY semantics for stale repository intelligence.
- Added v0.1.0-v0.4.0 lifecycle compatibility coverage and fault-injection tests.
- Added a registry-driven adapter contract and `--agents <list|all>` selection for the next release while keeping the legacy `--claude-only` and `--codex-only` flags.
- Added next-release adapters for GitHub Copilot, Cursor, Windsurf/Cascade, Gemini CLI, Amazon Q Developer, JetBrains Junie, Cline, Devin, Aider, and Continue.
- Expanded generated skill synchronization, ownership tracking, status/doctor output, validation, documentation, and packed-package coverage across supported agent surfaces.

## 0.4.2 - 2026-07-28

- Added an interactive activation menu for previewing or importing the governed/full kit, with non-interactive command guidance and cleanup instructions for persistent npm installs.
- Added top-level project `postinstall` activation so `npm install @hunpeolabs/ai-agent-kit` imports the governed kit while transient `npx`, global, and repeated installs remain bounded.

## 0.4.1 - 2026-07-27

- Fixed repository-intelligence path normalization so `.ai/local/repository-intelligence-state.json` no longer invalidates its own worktree signature and makes healthy indexes appear stale.
- Changed missing, stale, unhealthy, or un-installable CodeGraph/CocoIndex from a hard blocker to an explicit `DEGRADED` mode with bounded native repository evidence.
- Preserved fail-closed human approval, sensitive-data, and critical-change protections while adding regression coverage for state stability and optional-index fallback.

## 0.4.0 - 2026-07-26

- Reworked the README for adoption and search discovery with a conversion-first hero, proof-oriented demo asset, outcome-led use cases, shipped-versus-roadmap support, a concise operating-model comparison, and role-based documentation paths.
- Added complete, provenance-correct release highlights from `0.1.0` through `0.4.0`.
- Expanded npm package description and keywords for accurate AI coding agent, Claude Code, Codex, repository-intelligence, and AI-governance discovery.

## 0.3.0 - 2026-07-26

- Added executable approval-to-diff validation, protected-edit and command-policy hooks, offline behavioral safety evaluations, and explicit repository-maintainer governance ownership.
- Added a deterministic governed runtime with sequential task states, transition evidence, task-scoped capabilities, expiry, action budgets, risk ceilings, and stable policy reason codes.
- Added privacy-minimized hash-linked action receipts, OpenTelemetry-compatible JSONL spans, independent evidence verification, and evidence export.
- Added MCP trust registry, sandbox and secret-broker contracts, four governance maturity profiles, capability/evidence templates, and a governed-runtime skill.
- Added an SPDX 2.3 SBOM to built and published packages and expanded runtime, policy, tamper-detection, and behavioral regression coverage.
- Added goal contracts, sourced facts, explicit assumptions, adaptive plan revisions, human-approved provenance-aware memory, and deterministic task-intelligence scoring.

## 0.2.0 - 2026-07-25

- Added an evidence-based SEO/GEO quality profile, mandatory public-web rules, a plan/implement/audit skill, review template, workflow, prompt, and Web Growth Engineer adapters.
- Added SEO/GEO golden cases covering metadata, raw HTML discoverability, schema fabrication, hreflang, crawler-policy separation, `llms.txt` claim boundaries, and private-route exclusions.
- Added context-aware visual-design rules and quality profile, a four-mode design-taste skill, design brief/direction/review/state artifacts, public-website workflow composition, and Web Growth Engineer integration.
- Added visual-design golden cases for generic AI layouts, design-system preservation, surface classification, regulated services, audit-first redesign, reference boundaries, motion, responsive states, localization, contrast, SEO/content integrity, evidence claims, and fabricated trust signals.
- Added animation-integrity rules, a motion-engineering quality profile, a five-mode animation skill, motion brief/contract/inventory/review artifacts, public-website workflow composition, and Web Growth Engineer integration.
- Added animation golden cases for purpose, frequency, explicit properties, timing, stale completion, resource cleanup, compositor layers, under-load performance, touch, gestures, reduced motion, persistent and scroll motion, stagger, focus, View Transitions, dependencies, compatibility, evidence claims, surface fit, and static SEO content.

- Added read-only `status`, `doctor`, and managed `diff` lifecycle commands.
- Added preview-only `update --dry-run` and `uninstall --dry-run` commands.
- Added installation ownership metadata for future transactional lifecycle operations.
- Added SHA-256 ownership verification for generated files and kit-managed marker sections.
- Rejected ownership path traversal, oversized ownership targets, and writes through repository symlinks.
- Made `.ai/manifest.yaml` the canonical complete contract used by `status` and `doctor` to detect missing or drifted policy.
- Split global tool installation from bootstrap with read-only `tools plan` and explicit `tools install --apply`.
- Pinned CodeGraph and CocoIndex installation packages and fixed CocoIndex availability checks to use its supported `--help` command.
- Changed `--deep` to refresh available indexes without installing global tools.
- Upgraded repository detection to inspect bounded package, Java, Python, Go, and Flutter manifests and record detected versions.
- Aligned the npm executable with the built `dist/` artifact and added a packed-tarball `npx --yes` smoke test.
- Added macOS and Windows package smoke jobs while preserving the required Linux Node.js 20/24 validation jobs.
- Added explicit `governed` and `full` presets with the same quality contract.
- Derived CLI and bootstrap versions from `package.json` instead of hard-coded constants.
- Fixed single-adapter bootstrap so excluded adapter skills are not generated.
- Made bootstrap dry-run avoid creating local transaction directories.
- Added regression tests for quality-contract parity, lifecycle read-only behavior, adapter isolation, and version provenance.

## 0.1.0 - 2026-07-20

- Initial `@hunpeolabs/ai-agent-kit` package identity.
- Added local-only bootstrap CLI for Claude Code and Codex repository setup.
- Bundled enterprise AI-agent operating system scaffold.
- Added CodeGraph and CocoIndex repository-intelligence checks.
- Added safe managed-section merging, generated-file backups, rollback, and validation reports.
- Added GitHub Actions validation and npm trusted publishing workflow.
