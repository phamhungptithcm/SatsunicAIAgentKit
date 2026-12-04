import { inspectSvn, createSvnCheckpoint, planSvnRestore, restoreSvnCheckpoint, recoverSvnRestore, resolveSvnConflict, cancelSvnRestore } from "./svn.mjs";

// Agent-facing runtime entrypoint: users request these operations in chat.
export function sourceControlCommand(args, deps = {}) {
  const actions = { inspect: inspectSvn, checkpoint: createSvnCheckpoint, "restore-plan": planSvnRestore, restore: restoreSvnCheckpoint, recover: recoverSvnRestore, resolve: resolveSvnConflict, "cancel-restore": cancelSvnRestore };
  const action = args[0];
  if (!Object.hasOwn(actions, action)) throw new Error("scm requires inspect, checkpoint, restore-plan, restore, recover, resolve or cancel-restore");
  const allowed = { inspect: [], checkpoint: ["--path"], "restore-plan": ["--checkpoint"], restore: ["--checkpoint", "--expected"], recover: [], "cancel-restore": [], resolve: ["--path", "--expected-sha256"] };
  const options = { target: process.cwd(), paths: [] }, seen = new Set();
  for (let i = 1; i < args.length; i += 2) {
    const flag = args[i], value = args[i + 1];
    if ((flag !== "--target" && !allowed[action].includes(flag)) || !value || value.startsWith("--") || (seen.has(flag) && flag !== "--path")) throw new Error(`Invalid scm option: ${flag}`);
    seen.add(flag);
    if (flag === "--path") options.paths.push(value);
    else options[({ "--expected-sha256": "expectedSha256" })[flag] ?? flag.slice(2)] = value;
  }
  if (action === "resolve") {
    if (options.paths.length !== 1) throw new Error("Resolve exactly one reviewed conflict at a time.");
    options.file = options.paths[0];
  }
  return actions[action](options, deps);
}
