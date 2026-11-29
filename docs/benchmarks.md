# Benchmark evidence

The [real-model pilot](live-model-benchmark.md) compares the preserved
post-Prompt-1 kit with the 2.0 candidate on historical bugs in two public
repositories. It uses live Codex model calls, upstream regression tests, measured
time and token usage. Its protocol and limitations are separate from the local
fixture measurements below.

## Earlier local snapshot

The earlier README charts used this local snapshot, recorded on
**November 29, 2026**. It makes the fixture behavior inspectable. It is not a live CI badge, a
performance comparison with another agent tool, or release approval.

The [data file](assets/benchmarks/2026-11-29.json) contains the measurements,
fixture results, source hashes, and audit scope behind both charts. The
[chart renderer](../scripts/docs/render-benchmarks.py) reads that file; values are
not hard-coded into the artwork.

## Routing latency

Seven specified engineering requests were evaluated against the same temporary
existing-source fixture. Each request ran 30 times in one process. The chart
shows sample 29 of the 30 sorted elapsed times, matching the harness's p95
calculation. Filesystem caches were warm after the first reads. There was no
separate warmup phase and no LLM call.

The environment was macOS 26.6.2, Apple M1 Pro (arm64), Node 25.9.0. All seven
requests selected `existing_project_developer`; none required clarification.
This is a narrow fixture result, not a claim about every user request. Repeated
model trials, task-completion quality, token costs, and productivity gains are
outside this routing experiment; see the real-model pilot above for that separate
measurement.

Run the measurement again from a checkout:

```sh
node scripts/eval-developer.mjs > routing-result.json
```

The output includes p50, p95, sample counts, routing decisions, and limitations.
Timing will vary by machine, filesystem, and load. The chart retains the recorded
snapshot until someone deliberately replaces the data and reviews the claims.

## Seeded regression detection

Each reference starts with working behavior, introduces a known defect, and checks
whether the corresponding assertion fails. The count is the number of these
specific defects detected, divided by the number deliberately introduced.

| Reference | Detected / introduced | Defects exercised |
| --- | ---: | --- |
| Node HTTP service | 5 / 5 | Latency, retained cache, concurrent counter race, authorization, cancelled-request cleanup |
| React + TypeScript | 1 / 1 | Rendered button without an accessible name |
| Spring + PostgreSQL | 3 / 3 | Unsafe SQL, N+1 queries, missing index |
| Local security | 2 / 2 | Evaluated user-controlled input, recognizable synthetic credential |

Node was rerun for this README. React, Spring, and security use the earlier
same-day audit. Their adapters and fixtures were unchanged. React used TypeScript
5.9.3, React 19.2.0, Playwright 1.58.2, and Chromium 158.0.8127.37. Spring used
Java 17.0.16, Maven 3.9.10, Spring Boot 3.5.6, and PostgreSQL 18.4.

Local security seed detection passed, while the advisory lookup was unavailable.
That reference's overall result therefore remains `UNAVAILABLE`. The chart does
not imply a clean vulnerability audit. The fixtures do not establish exhaustive
coverage, production capacity, a visual design baseline, or live host support.

After preparing the [reference prerequisites](quality-coverage.md), run:

```sh
npm run quality:node
npm run quality:react
npm run quality:spring
npm run quality:security
```

The adapters print JSON and retain their own artifacts. Missing dependencies or
permissions must be reported, not replaced with a green fixture result.

## The broader audit

The earlier README's 19-stage, upgrade, runtime-smoke, and 45-row matrix figures describe
the earlier local audit of the implementation candidate. Its source base was
`c2d4a2ca18ca9a00c5fe7963527a2309e9e15dc8`, with uncommitted implementation changes.
The base commit alone does not reproduce that candidate. The data records its
candidate signature and report hashes; measured source hashes identify the routing
and reference implementations.

The aggregate suite passed, but its receipts retain output hashes rather than
per-case test counts. We therefore report **stages**, not an invented test total.
The three historical upgrades preserved application source, user content, policy,
and task history. The two additional runtime smokes used one frozen archive on
Node 20.20.2 and 24.22.3 on macOS. They were narrower than a full OS/runtime run.

The recorded whole-harness matrix had 16 passed rows, 1 unavailable row, and
28 unexecuted rows. It remained **blocked for release**. Subsequent README edits
or commits do not inherit approval from that historical candidate. Use the
[current harness](harness-test-matrix.md) and release-readiness command to assess
a new candidate.

## Rebuild the charts

Chart rendering is optional documentation tooling, separate from the package's
runtime and test dependencies:

```sh
python3 -m venv /tmp/aak-chart-env
/tmp/aak-chart-env/bin/pip install matplotlib==3.11.2
/tmp/aak-chart-env/bin/python scripts/docs/render-benchmarks.py
```

The renderer writes self-contained HTML and SVG into `docs/assets/benchmarks/`.
Both charts use a zero-based axis, printed values, and a description for assistive
technology. They keep the kit's navy/blue palette on a light background.
DejaVu Sans glyphs are embedded as vector paths so GitHub does not need remote
fonts. The HTML source uses a 960 × 600 canvas with local horizontal scrolling.

## Editorial references

The README's short introduction, early installation path, practical examples, and
separate support details were informed by [ECC](https://github.com/affaan-m/ecc),
[Aider](https://github.com/Aider-AI/aider), and
[Goose](https://github.com/aaif-goose/goose), read on November 29, 2026. Their
branding, benchmarks, popularity counts, and product claims are not reused.
