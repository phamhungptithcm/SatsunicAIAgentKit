# Next prompt: finish release evidence for the audited 2.0 candidate

Continue the existing separate SatsunicAIAgentKit checkout and preserve all
uncommitted Prompt-1, Prompt-2 and harness-audit work. Preserve the original
ai-agent-kit folder. Do not reset, restore an old remote baseline, repin policy to
hide drift, fabricate evidence, or publish merely because package.json says 2.0.0.

Read README.md, docs/harness-test-matrix.md, docs/quality-coverage.md,
docs/v2-release-checklist.md and the latest ignored harness/release reports. Inspect
current HEAD, working tree and candidate digest before reusing any evidence.

1. Validate the complete matrix with `npm run harness:inventory`. Run the actual
   handoff pipeline and reference adapters on the exact candidate. Fix reproducible
   failures and rerun affected checks. Keep negative/seeded regressions and preserve
   unrelated source, configuration, tasks, decisions and review authority.
2. Implement the missing release-check adapters named by EXTERNAL_REQUIRED rows
   using the existing pinned command/receipt mechanism. Do not create another
   evidence store, scheduler or approval system. Keep mandatory coverage required;
   unknown or unavailable evidence blocks release.
3. Validate the same frozen archive on Linux/macOS/Windows and Node 20/22/24.
   Exercise real host import/handoff/Stop/resume for every claimed adapter, clearly
   separating advisory-only hosts. Test published 1.4.1, 1.7.1 and the preserved
   post-Prompt-1 baseline upgrades using real package bytes and preservation checks.
4. Complete applicable native security scans, approved visual comparisons and a
   reviewed sustained soak. Live advisory access sends dependency metadata and
   needs scoped authority; do not bypass the prior approval rejection. Model trials
   need an explicit provider/model and total budget. Real GitHub/Slack actions need
   explicit scoped authority. Continue all independent local work while blocked.
5. Obtain independently authenticated review of the exact final candidate through
   the existing trusted signer mechanism. Verify remote required CI/protection
   rather than inferring it from workflow files. Never sign as the writer's reviewer.
6. Run `node scripts/ci-verification.mjs --tier release` and
   `node scripts/release-readiness.mjs`. Freeze the verified archive and run
   `node scripts/release-readiness.mjs --archive`. Every mandatory row must have
   actual evidence; no SKIPPED/UNAVAILABLE/NOT_RUN/stale result may count as green.
7. Produce one concise release decision with matrix counts, test counts/skips,
   candidate/archive identities, logs, remaining risks and rollback instructions.
   Release readiness is separate from authority to commit, push, tag, publish or
   deploy. Do not perform those actions unless explicitly authorized in that prompt.

Resolve routine fixes autonomously. Ask only for genuinely missing external
credentials, budget or authority; do not repeat settled target/scope decisions.
