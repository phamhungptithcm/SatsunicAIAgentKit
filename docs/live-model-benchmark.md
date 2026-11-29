# Real-model benchmark protocol

## Recorded results · November 29, 2026

The final cohort completed eight live-model trials. Each version passed all four
evaluations, with no out-of-scope file changes. Every patch changed only
`index.js`. All four 2.0 tasks selected `existing_project_developer` through the
public `work` command without a repository-type question.

| Task | Kit | Passed / attempted | Median supervisor time | Median input + output tokens |
| --- | --- | ---: | ---: | ---: |
| p-limit | Post-Prompt-1 | 2 / 2 | 75.4 s | 189,644.5 |
| p-limit | 2.0 candidate | 2 / 2 | 84.6 s | 237,384 |
| p-map | Post-Prompt-1 | 2 / 2 | 109.2 s | 376,739 |
| p-map | 2.0 candidate | 2 / 2 | 159.5 s | 437,409 |

With two samples, a median is the average of the two observations, so a fractional
token median is possible. Individual token counts are integers. The 2.0 candidate
used more time and tokens on both tasks in this small cohort. These observations
do not support a general speedup or accuracy improvement claim.

The grader ran 22 AVA tests for p-limit and 421 for p-map, plus declaration tests.
All runs used one supervisor-launched worker turn; this cohort does not establish
the effectiveness of automatic repair retries. All eight supervisors remained
`BLOCKED` pending independent review, even after checks passed.

Measured candidate code is commit `4879ca3`; the baseline is the preserved
post-Prompt-1 source snapshot. Later commits align the configuration validator
with the new skill format and publish these artifacts; they are not additional
model measurements. The [data file](assets/benchmarks/live-model-2026-11-29.json)
records exact source hashes, environment, protocol, every final-cohort result,
the three earlier diagnostic runs, the failed configuration preflight, native
loader results, and [actual patches](assets/benchmarks/patches). No model trial
was replaced or pooled across cohorts.

![Individual real-model time and token measurements.](assets/benchmarks/live-model.svg)

Rebuild the figure with the optional documentation environment
(`matplotlib==3.11.2`):

```sh
python scripts/docs/render-live-benchmark.py
```

The renderer reads recorded JSON and refuses to draw a performance figure without
a completed model trial. The HTML source, accessible SVG, and 2x PNG are retained
alongside the data. Each mark is a trial; small vertical offsets separate repeated
observations without changing their measured horizontal positions.

## Experiment design

This pilot asks a narrow question: can the preserved post-Prompt-1 kit and the
2.0 candidate help the same coding model fix two real, historical bugs? It uses
public open-source libraries, their actual source code, and upstream regression
tests. These are small library tasks, not production application workloads.

The protocol is fixed in
[`live-protocol.json`](../scripts/benchmarks/live-protocol.json). Each task runs
twice per kit version, for eight planned trials in the final cohort. Trials run sequentially;
the version order alternates between tasks and repetitions. No successful trial
is selected to replace a failed one.

## Tasks and independent grading

| Project | Starting commit | Upstream regression |
| --- | --- | --- |
| [p-limit](https://github.com/sindresorhus/p-limit) | `42599ebbbb1228a5bdab381fcf8f4ac20eb8d551` | [Detached map calls](https://github.com/sindresorhus/p-limit/commit/ef37eb2f372d385883d113803c98ba0bf3828ad1) |
| [p-map](https://github.com/sindresorhus/p-map) | `1051ec70aa1b0f5e7cafe15c85311729386370c6` | [Cold thenables from an async source](https://github.com/sindresorhus/p-map/commit/1dc1d1f97512f69daabfcd917dc5802a5d79914e) |

Before model execution, the grader must fail on the starting source and pass on
the upstream fix. Each worker receives a fresh parent snapshot with a single
local commit and no upstream history or remote. It receives the problem
description, but not the upstream patch or new regression tests. Dependencies
are installed once, locked, and copied independently into each trial.

The kit's supervisor runs the original AVA suite and TypeScript declaration
tests after the worker exits. A separate grading checkout then receives only
the worker's `index.js` and `index.d.ts`, plus the upstream regression test file.
That checkout runs the complete upstream behavioral suite and declaration tests.
Changing a worker's tests cannot make this independent grader pass. This is a
withheld evaluation, not an adversarially isolated secret-test service.

Both versions install through `bootstrap --agents codex --yes --no-index`, pin
the same checks through `runtime policy install`, and execute through
`runtime task run`. The baseline creates its task through `runtime task create`;
2.0 uses `work` to resolve and save its route first. Independent review stays
required in both arms. A correct patch can therefore pass the grader while the
supervisor correctly blocks final delivery pending review.

## Model and limits

- Codex CLI requests `gpt-6-astra`, OpenAI provider, high reasoning, default tier.
- Existing ChatGPT authentication is used. No API key is copied into projects.
- Each trial has a five-minute supervisor budget and at most three worker turns.
- Workers use the workspace-write sandbox, with escalation denied and web search
  disabled. The same optional MCP servers are disabled in both arms; workers use
  local file tools. Project hooks are not force-trusted or bypassed.
- Workers may edit application source, but not manifests, tests, kit files or
  verification policy. No network lookup, publishing, commits or subagents.
- Installation and independent grading are outside the measured supervisor
  time. Model calls, worker commands and supervisor checks are inside it.

The wrapper records actual `turn.completed` token usage from Codex JSONL.
Input tokens include cached input; total tokens are input plus output, without
adding cached input again. Missing usage stays unavailable. Subscription billing
does not provide a per-trial dollar cost, so monetary cost stays `null`.

Private local artifacts retain full execution diagnostics. Published records
contain allowlisted measurements, source and output hashes, exit codes and test
summaries. They do not contain raw model transcripts or credentials.

## Reproduce

The runner is opt-in and is never invoked by `npm test`, `npm run check`, or
installation. It requires a working Codex login, explicit model-use permission,
Node, Git, ripgrep, and two kit source directories with dependencies installed.
The preserved baseline is identified by a source-tree hash, because the original
post-Prompt-1 snapshot did not have Git metadata; its exact snapshot must be
supplied to reproduce that arm.

Clone both upstream repositories. Export each pinned parent into a separate
prepared directory using `git archive`; do not copy `.git`. Install dependencies
by copying the matching recorded lockfile from
[recorded lockfiles](assets/benchmarks/locks) to `package-lock.json`,
then running `npm ci --ignore-scripts --no-audit --no-fund` in each prepared
directory. The original measurement checked installed versions against these
lockfiles. A new dependency resolution is a different experiment. Create a local config:

```json
{
  "output": "/absolute/path/to/new-experiment",
  "baseline": "/absolute/path/to/post-prompt-1",
  "candidate": "/absolute/path/to/kit-2.0",
  "codex": "/absolute/path/to/codex",
  "prepared": {
    "p-limit": "/absolute/path/to/prepared/p-limit",
    "p-map": "/absolute/path/to/prepared/p-map"
  },
  "upstreams": {
    "p-limit": "/absolute/path/to/upstream/p-limit",
    "p-map": "/absolute/path/to/upstream/p-map"
  }
}
```

```sh
node scripts/benchmarks/live-model.mjs prepare /path/to/config.json
node scripts/benchmarks/live-model.mjs run /path/to/config.json
node scripts/benchmarks/live-model.mjs report /path/to/config.json
```

`prepare` validates the grader and records the protocol before model outcomes.
`run` preserves completed records and refuses to silently rerun interrupted
directories. It stops if model infrastructure does not complete a turn, rather
than spending the remaining budget on the same failure. Keep such preflight
failures alongside the experiment and report why a new attempt was necessary.

## Reading the results

Report all attempts, exact passed/attempted counts, individual samples, and
medians. A repair turn is another supervisor-launched worker, not every edit or
tool call inside a model turn. A green grader is evidence about these specified
behaviors, not proof of production readiness, security, or general model quality.

Two runs per version on two public tasks cannot establish a broad productivity gain.
Public historical fixes may have appeared in model training. Provider load and
cache behavior can change time and token measurements. This comparison is
post-Prompt-1 versus 2.0 with the same model; it does not measure kit versus a
bare model or another agent product. Host hook certification, Windows support,
independent review and release CI remain separate obligations.

## Why the protocol changed before the final cohort

The original plan was three repetitions per version and task. One configuration
preflight stopped before a model request because a disabled optional MCP server
had no transport definition. The corrected preflight then produced three actual
model trials, all preserved as diagnostic observations.

Those live runs exposed a kit defect: generated ownership comments preceded
`SKILL.md` frontmatter and used HTML syntax in YAML and Python resources. Codex
rejected all 58 installed skills and the 11 metadata files. Continuing would
have measured a kit with its skills unavailable.

Commit `4879ca3` keeps Markdown frontmatter and Python shebangs first, and uses
native comments in YAML/Python. Codex's own `skills/list` API then loaded 58/58
skills and all 11 metadata files, with no project parser errors. This native
check makes no model request. The baseline snapshot remains unchanged.

| Native Codex loader | Post-Prompt-1 | Corrected 2.0 |
| --- | ---: | ---: |
| Installed skills loaded | 0 / 58 | 58 / 58 |
| Skill metadata loaded | 0 / 11 | 11 / 11 |

This is a parser compatibility result, not a model accuracy score or a complete
host-hook certification.

The final cohort starts fresh after that correction, with two repetitions per
cell: eight new trials plus three diagnostic trials, eleven in total. The final
comparison therefore includes the skill-loading fix as part of 2.0. The earlier
three observations remain separate; they are not pooled, silently dropped or
substituted for slower final-cohort runs. Raw warnings can repeat across loader
scans, so warning counts are not counts of distinct files.

Run the native loader check on an installed Codex target without spending model
tokens:

```sh
node scripts/benchmarks/check-codex-skills.mjs /path/to/target /path/to/codex
```
