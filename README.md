# AI Agent Kit

**Give your coding agent a workflow that finishes with evidence.**

AI Agent Kit helps an agent understand your repository, make a scoped change, run
real checks, and pick up where it left off. It works alongside your coding agent
and your existing test commands. A task is complete only when the required checks
and review pass for the code being delivered.

[Get started](#get-started) · [How it works](#how-verification-works) ·
[Benchmarks](#measured-not-guessed) · [Documentation](#go-further)

> **2.0 preview.** This branch contains the next release candidate. Local validation
> has passed; the full release matrix is still incomplete. The instructions below
> use a package built from source. See the [release checklist](docs/v2-release-checklist.md)
> before publishing or adopting it as a production control.

## Built for the repository you already have

Ask for a bug fix and the kit starts with the code. Ask for a new module and it
keeps the surrounding architecture in view. Ask for a new project with a clear
brief and it proceeds without a product questionnaire. Product discovery is
available when you ask for it.

- **Keep the task moving.** One saved task holds the target, scope, acceptance
  criteria, decisions, and verification history across sessions.
- **Make “done” checkable.** A runner executes the required commands after the
  worker exits. Failed checks feed a bounded repair loop; stale results cannot
  approve a later edit.
- **See what needs attention.** Status shows the selected workflow, running
  checks, review state, and the next blocker.
- **Keep control of delivery.** Review, commit, push, and release are separate
  decisions. Passing a test does not grant permission to publish.

## Get started

You'll need Node.js 20 or newer, npm, Git, and a working coding-agent setup.
Building this preview also needs Python 3. Native dependencies may need your
platform's C/C++ build tools when a prebuilt binary is unavailable.

Build the package from a reviewed checkout:

```sh
git clone https://github.com/phamhungptithcm/SatsunicAIAgentKit.git
cd SatsunicAIAgentKit
npm ci
npm pack
```

Then install the resulting archive in the repository you want to work on:

```sh
cd /path/to/your-project
npm install --save-dev /path/to/SatsunicAIAgentKit/hunpeolabs-ai-agent-kit-2.0.0.tgz
npx --no-install ai-agent-kit doctor --format json
```

Installation adds repository-local agent configuration and reports readiness.
It preserves application source and does not start a task. To preview the import
before installing, run `node bin/ai-agent-kit.mjs bootstrap --dry-run --agents codex
--target /path/to/your-project` from the kit checkout. If your package manager
skips install scripts, run `npx --no-install ai-agent-kit bootstrap` explicitly.

Next, connect the project's actual verification commands:

```sh
npx --no-install ai-agent-kit runtime policy install --id SETUP --detect
```

Detection supports npm scripts and supported Maven projects. Inspect the detected
commands before relying on them: a script called `test` can still be an empty test.
If your project has no usable checks, [configure them first](docs/verification.md).
An existing verification policy is preserved.

## Your first task

Describe the change and what success looks like:

```sh
npx --no-install ai-agent-kit work --id ACCOUNT-1 \
  --goal "Fix the missing-account response" \
  --acceptance "Missing accounts return 404; existing accounts behave as before"
```

The kit resolves the target and returns a task handoff for your current agent.
For a clear request in an existing repository, it asks no repository-type questions.
If two possible targets would lead to different work, it asks once and saves the
answer for that task.

With a [configured worker](docs/verification.md#policy-and-evidence), add `--run`
to let the foreground supervisor run the agent and check its changes:

```sh
npx --no-install ai-agent-kit work --id ACCOUNT-1 --run
```

In another terminal, follow progress. After an interruption, resume the same task:

```sh
npx --no-install ai-agent-kit status --id ACCOUNT-1 --watch
npx --no-install ai-agent-kit work --id ACCOUNT-1 --hint "resume" --run
```

The worker uses your existing host and model configuration. The kit does not
include a model subscription or run as a background service. Independent review
is required by the default policy; checks passing can leave a task waiting for
review. A trusted local reviewer can provide it without a paid review service.

For a different target, pass `--target /path/to/repository`. To explore a product
idea explicitly, use `ai-agent-kit discover "Your product idea"`.

## How verification works

The pipeline lives in executable code. [`.ai/verification.json`](.ai/verification.json)
defines this repository's required commands; the
[managed runner](src/managed-runner.mjs) executes checks after each worker turn.
It records results against the current source and task requirements.

| When this happens | The kit does this |
| --- | --- |
| The worker says “done” | Runs the required checks itself. |
| A deterministic check fails | Returns diagnostics for another repair attempt, within the task budget. |
| Code or requirements change | Invalidates old verification evidence. |
| The same issue survives three substantive fixes | Stops for root-cause analysis. |
| A tool, permission, or independent review is missing | Shows a blocker instead of counting it as a pass. |
| A session ends | Keeps task decisions, attempt budgets, and pending validation for resume. |

The trusted Stop hook and task-completion command use the same verification
engine. [CI](.github/workflows/verification.yml) runs it too. Fast checks help during
editing; they do not replace the full checks required for handoff or release.

**The enforcement boundary matters.** The host must trust and activate its hooks,
and protect the installed verifier and Git control store from the writing agent.
An unmanaged chat or arbitrary shell command is outside the supervisor's control.
A Markdown rule alone cannot provide that protection. The
[verification guide](docs/verification.md) explains setup, signed review, and limits.

## Agents and projects

The kit ships configuration adapters for Claude Code, Codex, GitHub Copilot,
Cursor, Windsurf, Gemini CLI, Amazon Q, Junie, Cline, Devin, Aider, and Continue.
Adapter availability does not mean every host supports the same hooks or has
passed live integration testing. Check the [host matrix](docs/harness-test-matrix.md)
when choosing an enforcement setup.

Routing tests cover existing Spring and React projects, monorepo modules,
documentation and infrastructure repositories, starter scaffolds, empty targets,
and unresolved paths. Installation files do not count as application code. The
[workflow guide](docs/v2-workflows.md) covers explicit targets, corrections, and
read-only investigation or review.

## Measured, not guessed

The November 29, 2026 local snapshot checked seven engineering requests against
an existing-source fixture. All seven selected the expected workflow with **zero
repository-type questions**. The chart measures local routing overhead, without
an LLM call; it is not a measure of agent coding speed.

![Local routing p95 latency for seven engineering requests; 30 samples per request.](docs/assets/benchmarks/routing-latency.svg)

The reference harness also caught **11 of 11 deliberately seeded regressions**
across Node, React, Spring, and local security checks. These are known test cases,
not a claim that every possible defect will be detected.

![Seeded regressions caught: Node 5 of 5, React 1 of 1, Spring 3 of 3, local security 2 of 2.](docs/assets/benchmarks/regression-detection.svg)

| Local audit result | Scope |
| --- | --- |
| **19 / 19** required handoff stages passed | Includes tests, routing evaluations, Node reference checks, build, and packed-install smoke. |
| **3 / 3** upgrade paths passed | 1.4.1, 1.7.1, and the earlier verification prototype; source, user content, policy, and history preserved. |
| **2 / 2** additional packed-runtime smokes passed | The same archive on Node 20.20.2 and 24.22.3, on macOS. |
| **45** harness obligations tracked | 16 passed, 1 unavailable, 28 not run in the recorded local matrix. |

These are dated snapshots, not live CI badges or release approval. Live host
sessions, the full OS/Node matrix, model trials, and other release evidence remain
open. No model-cost or productivity improvement has been measured.
[Read the data, environment, and reproduction steps](docs/benchmarks.md).

## Go further

| You want to… | Start here |
| --- | --- |
| Understand task routing and everyday workflows | [Developer workflow](docs/v2-workflows.md) |
| Configure checks, supervision, and independent review | [Verification guide](docs/verification.md) |
| Inspect status, delivery units, and metrics | [Status and delivery](docs/v2-status-delivery-metrics.md) |
| Upgrade an existing installation | [2.0 migration guide](docs/v2-migration.md) |
| Use advanced product, team, or specialist workflows | [Advanced kit](docs/advanced-kit.md) |
| Review coverage and release gaps | [Harness matrix](docs/harness-test-matrix.md) · [Release checklist](docs/v2-release-checklist.md) |

## Contributing

Run `npm ci` and `npm run check` from a checkout. The ordinary suite includes real
Node workload checks and a clean packed-install smoke. `npm run syntax` checks
JavaScript syntax; it is not semantic type checking.

Use `npm run harness:matrix -- --run --references` for the broader local audit.
The React/browser, Spring/PostgreSQL, and security references have
[additional prerequisites](docs/quality-coverage.md). `npm run release:readiness`
reports the separate release decision and fails when required evidence is missing.

See [CONTRIBUTING.md](CONTRIBUTING.md) for development conventions,
[SECURITY.md](SECURITY.md) to report a vulnerability, and
[CHANGELOG.md](CHANGELOG.md) for release history.

## License

[MIT](LICENSE).
