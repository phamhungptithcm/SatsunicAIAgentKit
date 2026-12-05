# Verify the actual behavior

Check the script against the project before application. Validate the resulting
model with the matching Mendix validator and compare with baseline errors. Re-read
the changed element and its callers. A model check does not exercise behavior:
add or run a focused regression for the bug, including the relevant failure path.

For microflows and nanoflows, inspect inputs, null/empty cases, branches, commits,
exceptions, and caller expectations. For pages, inspect bindings, navigation,
permissions, and the affected interaction. For domain changes, check associations,
access rules, persistence, and data impact. For actions/widgets, run the applicable
Java/JavaScript checks as well as model consistency.

Run app behavior in an isolated development/test environment. Do not use production
data or silently provision a runtime database. If no test runtime is available,
report model validation separately from the unexecuted behavior test. Keep the
kit's required review and evidence policy; installing this skill grants neither
review authority nor permission to weaken project checks.
