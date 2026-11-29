import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

// Windows cannot execute npm.cmd with shell:false. Invoke the installed CLI
// through Node so arguments remain data, including spaces and shell metacharacters.
export function commandInvocation(command, args = [], options = {}) {
  if (process.platform !== "win32" || !/^(npm|npx)(\.cmd)?$/i.test(path.basename(command))) return { command, args };
  const name = path.basename(command).replace(/\.cmd$/i, "").toLowerCase();
  const directories = path.isAbsolute(command) || command.includes(path.sep)
    ? [path.dirname(path.resolve(options.cwd ?? process.cwd(), command))]
    : (process.env.PATH ?? "").split(path.delimiter);
  for (const directory of directories) {
    const cli = path.join(directory, "node_modules", "npm", "bin", `${name}-cli.js`);
    if (fs.existsSync(path.join(directory, `${name}.cmd`)) && fs.existsSync(cli)) return { command: process.execPath, args: [fs.realpathSync.native(cli), ...args], script: fs.realpathSync.native(cli) };
  }
  return { command, args }; // Missing/unsupported installations fail closed.
}

export function spawnCommandSync(command, args, options = {}) {
  const invocation = commandInvocation(command, args, options);
  return spawnSync(invocation.command, invocation.args, { ...options, shell: false });
}
