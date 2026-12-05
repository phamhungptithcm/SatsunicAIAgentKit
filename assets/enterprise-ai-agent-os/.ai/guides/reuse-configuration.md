# Reuse and configuration checks

For production changes, inspect existing implementations and affected callers
before writing a helper or a settings loader. Prefer the project's existing
abstraction when behavior, ownership and dependency direction fit. Keep separate
implementations when their contracts differ; explain that decision with source
references. Similar syntax alone does not justify merging functions.

The agent performs this work inside the current task. The user should not need a
new command sequence. Use the existing task status, verification runner and
independent review. Green unit tests alone do not satisfy these obligations.

## Record the decision

The verification selection exposes `quality.scan`, including its `source_hash`,
changed production paths, configuration consumers, findings and coverage gaps.
Use current task `input_hash` and write a bounded JSON record at
`.ai-agent-kit/runtime/quality/<TASK>.json` with these fields:

- `schema_version: 1`, `task_id`, `input_hash`, `source_hash`.
- `searched`: actual source references `{path, sha256, line, symbol}`. Search the
  relevant implementations and callers; record what was inspected. This is a
  declaration for review, not an execution receipt or proof of exhaustive search.
- `reuse`: one entry per changed production path, with `path`, `decision`
  (`reuse`, `extend`, `new`, `separate`, `remove`), `reason`, `candidates` and
  `callers`. Both reference arrays use the source-reference shape above. Reuse
  and extension require an existing candidate reference.
- `settings`: inventory described below; use `[]` when configuration is irrelevant.
- `findings`: each current fingerprint, `disposition` (`separate`, `constant`,
  `false-positive`, `exception`) and a concrete `reason`.
- `coverage`: unresolved detector/impact paths with `path`, `reason`, and source
  `references` showing the manual inspection. Preserve a null path for a global
  impact gap. An unsupported parser must never be described as a clean AST result.

The runtime checks identity, source hashes, required coverage and recorded
findings. The authenticated independent reviewer then checks the reasoning. The
review's `code_quality` dimension must reference the current record as
`file:<path>#<sha256>` and the required configuration execution receipts.
Changing the record after review invalidates that review.

Exact clone findings require a fix or a narrow, independently approved exception
in the pinned policy's `quality_gates.waivers`. Existing Pulse waiver fields and
expiry validation apply. Structural candidates require a reviewed disposition;
the detector does not establish semantic equivalence. Untouched legacy clones
remain visible without forcing unrelated repository cleanup.

## Describe configuration without exposing values

Each setting needs `name`, `path`, `classification`, `owner`, `source`, `required`,
`default`, `type`, `units`, `validation`, `precedence`, and `phase`.

- Classifications: `deployment`, `operational`, `secret`, `public-build`, `constant`.
- Phase: `runtime` or `build`. Use the actual binding phase.
- Required: boolean. Other fields are concise strings.
- Secrets: record the source and validation behavior; default must be `NONE` or
  `REDACTED`. Never copy credentials into reports, fixtures or diagnostics.
- Keep protocol/domain constants in code when appropriate. Environment-dependent
  endpoints, paths, resource identifiers and tuning belong in the existing
  configuration boundary. An environment variable is only one possible source.
- Reuse existing loaders, package managers and virtual environments. Do not add a
  configuration framework or `.env` requirement merely to satisfy the gate.

Classify each affected configuration path. Trace aliases and wrappers to their
consumers; unresolved flows require explicit independent source review. Supported
literal detection is conservative and is not whole-program data-flow analysis.

## Execute the contract

Add a required pinned `parser: "configuration"` check with a runtime tier. Its
`configuration_contract` has `version: 1` and `scenarios`. Each scenario includes
`id`, `category`, `description`, `settings` (names), `phase`, and `expect` (scalar
observations). Every nonconstant setting needs all eight categories:

| Category | Observation to test |
| --- | --- |
| valid | Actual consumer reaches the intended isolated target |
| missing | Deliberate default or clear startup rejection before side effects |
| empty | Empty input is evaluated separately from absence |
| malformed | Wrong type/unit/format rejected without disclosure |
| boundary | Valid limits accepted; out-of-range values rejected |
| precedence | Overlapping sources resolve according to the documented order |
| isolation | Two configurations do not cross-connect or share mutable state |
| redaction | Errors and public output contain no secret values |

The probe executes the project behavior and writes JSON:

```json
{"schema_version":1,"scenarios":[{"id":"valid","phase":"runtime","executed":true,"observed":{"correct_target":true}}]}
```

This illustrates one observation; a complete contract covers all applicable
settings and categories. Use booleans and counts instead of sensitive raw values.
The runner compares actual observations with pinned expectations and requires a
successful process exit. A claimed `status: "PASSED"` does not override a mismatch.
Review probe assertions against the actual consumer: a program printing expected
values proves nothing about application behavior.

Build-time settings require build-phase observations. Fast checks, deferred
release checks, skipped tests, empty pytest runs and unrelated test results do not
satisfy handoff. Cancelled or failed runs retain their status and must clean up
browser contexts, child processes and fake services.

## Setup, migration and handoff

New generated policies enable `quality_gates: {"version":1}`. Optional
`python_command` selects the project parser; otherwise existing `.venv`/`venv`
interpreters are preferred. Unsupported grammar becomes a coverage obligation.
`operational_keys` may name project-specific numeric tuning settings.

A previously pinned policy remains unchanged and reports `LEGACY_UNENFORCED`.
Prepare the concrete proposed policy/check changes and use the existing reviewed
migration protocol. Never reset the trusted store or weaken a baseline to pass.

Before final delivery, resolve source-scan failures, missing records, scenario
failures and independent review findings. Include concise reuse decisions,
affected functions/callers, configuration names/sources/phase, expected versus
observed positive and negative results, exceptions and coverage limits in the
human report and PR body. Keep credentials and lengthy machine records out of chat.

Inspection is bounded at 3,000 current-plus-baseline files, 128 KiB per source,
8 MiB total and bounded subprocess/detector output. A budget failure is BLOCKED,
not a clean pass. Scope large work through reviewed component boundaries; do not
add blanket exclusions to make failures disappear. Static analysis does not
promise that all duplication or all hardcoded settings will be found.
