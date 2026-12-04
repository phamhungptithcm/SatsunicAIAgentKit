# Mendix scenario matrix

Status: real Linux file-fix evidence is available; full release acceptance remains open. Each PASSED row applies only to its stated evidence class and environment. Qualification-only write overrides never enable production editing.

| ID | Scenario | Status | Evidence |
| --- | --- | --- | --- |
| MX-001 | Fresh normal install | PASSED | LOCAL_BEHAVIOR |
| MX-002 | Normal update without prior integration | PASSED | LOCAL_BEHAVIOR |
| MX-003 | Normal update with prior integration | NOT_RUN | ACCEPTANCE_PENDING |
| MX-004 | Codex install with --mendix | PASSED | REAL_MODEL_AND_HOST |
| MX-005 | Claude install with --mendix | PASSED | REAL_MODEL_AND_HOST |
| MX-006 | Both selected hosts | PASSED | REAL_MODEL_AND_HOST |
| MX-007 | Update with --mendix through latest acquisition | NOT_RUN | ACCEPTANCE_PENDING |
| MX-008 | Dry run, invalid flags, uninstall misuse | PASSED | LOCAL_BEHAVIOR |
| MX-009 | Single project at root | PASSED | REAL_MODEL_AND_HOST |
| MX-010 | Project in nested folder; invocation in subfolder | NOT_RUN | ACCEPTANCE_PENDING |
| MX-011 | Multiple .mpr files | PASSED | LOCAL_BEHAVIOR |
| MX-012 | No project or only ignored backup projects | PASSED | LOCAL_BEHAVIOR |
| MX-013 | Corrupt/unreadable metadata or missing mprcontents | NOT_RUN | ACCEPTANCE_PENDING |
| MX-014 | Spaces, Unicode, quotes, leading hyphen in paths | NOT_RUN | ACCEPTANCE_PENDING |
| MX-015 | Symlink escape or forged project metadata | PASSED | LOCAL_BEHAVIOR |
| MX-016 | Renamed app, moved checkout, branch/version switch | NOT_RUN | ACCEPTANCE_PENDING |
| MX-017 | Compatible installed tools | PASSED | REAL_MODEL_AND_HOST |
| MX-018 | Clean machine, missing mxcli/validator/Java | BLOCKED | PARTIAL_REAL_LINUX |
| MX-019 | Warm valid cache offline | NOT_RUN | ACCEPTANCE_PENDING |
| MX-020 | Cold cache offline, proxy rejection, timeout, or rate limit | NOT_RUN | ACCEPTANCE_PENDING |
| MX-021 | Wrong architecture, OS, corrupt binary, or checksum mismatch | PASSED | LOCAL_BEHAVIOR |
| MX-022 | Missing release asset, unqualified version, or moving nightly | PASSED | LOCAL_BEHAVIOR |
| MX-023 | Disk full, unwritable directory, interrupted download | NOT_RUN | ACCEPTANCE_PENDING |
| MX-024 | Two installers sharing a cache | NOT_RUN | ACCEPTANCE_PENDING |
| MX-025 | Local bridge in Codex and Claude actual sessions | NOT_RUN | ACCEPTANCE_PENDING |
| MX-026 | Existing JSON/TOML config and unrelated MCP servers | PASSED | LOCAL_BEHAVIOR |
| MX-027 | Existing custom or malformed Mendix entry | NOT_RUN | ACCEPTANCE_PENDING |
| MX-028 | Host reload needed or trust denied | PASSED | REAL_MODEL_AND_HOST |
| MX-029 | Studio Pro unavailable or native MCP disabled | PASSED | REAL_MODEL_AND_HOST |
| MX-030 | Native server on changed port, IPv6, or wrong project | BLOCKED | ACCEPTANCE_PENDING |
| MX-031 | Dropped connection, invalid protocol, huge output, timeout | NOT_RUN | ACCEPTANCE_PENDING |
| MX-032 | Container host mapping or unsupported host transport | NOT_RUN | ACCEPTANCE_PENDING |
| MX-033 | Read-only investigation | PASSED | REAL_MODEL_AND_HOST |
| MX-034 | Qualified file-backend bug fix | PASSED | REAL_LINUX_X64 |
| MX-035 | Qualified native-backend change | BLOCKED | ACCEPTANCE_PENDING |
| MX-036 | Studio Pro open, lock held, or editor state unknown | NOT_RUN | ACCEPTANCE_PENDING |
| MX-037 | Unsaved native model or revision changes after preview | NOT_RUN | ACCEPTANCE_PENDING |
| MX-038 | Shell metacharacters, path traversal, or mutation inside a read query | PASSED | LOCAL_BEHAVIOR |
| MX-039 | Crash or partial application across MPRv2 files | NOT_RUN | COMPONENT_TESTS |
| MX-040 | Unsupported construct, model conversion, or destructive data change | NOT_RUN | ACCEPTANCE_PENDING |
| MX-041 | Previously installed Mendix extension update | NOT_RUN | ACCEPTANCE_PENDING |
| MX-042 | Repeated identical --mendix setup | PASSED | LOCAL_BEHAVIOR |
| MX-043 | Local skill/rule/MCP edits and genuine conflicts | NOT_RUN | ACCEPTANCE_PENDING |
| MX-044 | npm restores old dependency after failed activation | NOT_RUN | ACCEPTANCE_PENDING |
| MX-045 | npm scripts disabled or update is a semver no-op | NOT_RUN | ACCEPTANCE_PENDING |
| MX-046 | Failure after tool acquisition or host config write | PASSED | LOCAL_BEHAVIOR |
| MX-047 | Retry after interruption, stale resolution, or external edit | NOT_RUN | COMPONENT_TESTS |
| MX-048 | Future unsupported extension schema or incompatible base kit | NOT_RUN | ACCEPTANCE_PENDING |
| MX-049 | Non-Mendix task or integration disabled | PASSED | LOCAL_BEHAVIOR |
| MX-050 | Mendix investigation/fix task | NOT_RUN | ACCEPTANCE_PENDING |
| MX-051 | Domain model, microflow, nanoflow, and page edits | BLOCKED | ACCEPTANCE_PENDING |
| MX-052 | Java action, JS action, or custom widget edit | BLOCKED | ACCEPTANCE_PENDING |
| MX-053 | Wrong validator version or baseline consistency errors | NOT_RUN | ACCEPTANCE_PENDING |
| MX-054 | Permissions, error handling, transaction, and schema regression | BLOCKED | ACCEPTANCE_PENDING |
| MX-055 | Lint passes but behavior fails or required review missing | NOT_RUN | ACCEPTANCE_PENDING |
| MX-056 | Final report, plan, and recovery message | NOT_RUN | ACCEPTANCE_PENDING |
| MX-057 | Packed archive clean install | NOT_RUN | ACCEPTANCE_PENDING |
| MX-058 | Actual npm package upgrade and npx-only installation | NOT_RUN | ACCEPTANCE_PENDING |
| MX-059 | Windows/macOS Codex and Claude host matrix | BLOCKED | ACCEPTANCE_PENDING |
| MX-060 | Linux headless bridge and CLI hosts | BLOCKED | PARTIAL_REAL_LINUX |
| MX-061 | MPRv1/MPRv2 and exact qualified Mendix releases | BLOCKED | ACCEPTANCE_PENDING |
| MX-062 | Clean-clone relocation and cache absence | NOT_RUN | COMPONENT_TESTS |
| MX-063 | No production side effects or leaked secrets | NOT_RUN | ACCEPTANCE_PENDING |
| MX-064 | Cold/warm efficiency and readiness claims | NOT_RUN | ACCEPTANCE_PENDING |

See the JSON matrix for acceptance criteria, partial evidence and remaining checks. The [qualification guide](mendix-qualification.md) explains the generated fixture and regression.
