import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

// This bridge handles task intake only. It cannot run a worker, pin policy,
// approve edits, sign reviews, or grant a native tool permission.
const fields = new Set(["--id", "--goal", "--hint", "--acceptance", "--intent", "--correction", "--answer", "--format"]);
export function parseHostWorkCommand(command) {
  if (typeof command !== "string" || command.length > 16384 || /[$`\\\r\n%!^]/.test(command)) return null;
  const tokens = []; let remaining = command.trim();
  while (remaining) {
    const match = remaining.match(/^(?:"([^"]*)"|'([^']*)'|([^\s"']+))(?:\s+|$)/);
    if (!match || (match[3] && /[;&|<>()]/.test(match[3]))) return null;
    tokens.push(match[1] ?? match[2] ?? match[3]); remaining = remaining.slice(match[0].length);
  }
  if (tokens[0] !== "node" || tokens[1] !== ".ai/scripts/kit.mjs" || tokens[2] !== "work") return null;
  const argv = tokens.slice(2);
  if (!validArgs(argv)) return null;
  return argv;
}
function validArgs(argv) {
  if (!Array.isArray(argv) || argv[0] !== "work" || argv.length % 2 !== 1 || argv.length > 65) return false;
  for (let i = 1; i < argv.length; i += 2) if (!fields.has(argv[i]) || typeof argv[i + 1] !== "string" || !argv[i + 1] || argv[i + 1].length > 4096) return false;
  const id = argv.indexOf("--id");
  return id >= 0 && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(argv[id + 1]);
}
function receiptLocation(root, sessionId, create = false) {
  root = fs.realpathSync(root);
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(sessionId ?? "")) throw new Error("Invalid host work session");
  const git = spawnSync("git", ["rev-parse", "--git-common-dir"], { cwd: root, encoding: "utf8", timeout: 5000 });
  if (git.status !== 0) throw new Error("Host work requires a Git repository");
  const common = path.resolve(root, git.stdout.trim());
  if (fs.lstatSync(common).isSymbolicLink()) throw new Error("Unsafe Git control directory");
  let directory = common;
  for (const part of ["ai-agent-kit", "chat-work"]) {
    directory = path.join(directory, part);
    if (fs.existsSync(directory)) {
      if (!fs.lstatSync(directory).isDirectory() || fs.lstatSync(directory).isSymbolicLink()) throw new Error("Unsafe host work receipt directory");
    } else if (create) fs.mkdirSync(directory, { mode: 0o700 });
  }
  const name = crypto.createHash("sha256").update(JSON.stringify({ root, sessionId })).digest("hex");
  return { root, file: path.join(directory, `${name}.json`) };
}
export function saveHostWorkResult(root, sessionId, argv, result) {
  if (!validArgs(argv)) throw new Error("Unsupported host work operation");
  const location = receiptLocation(root, sessionId, true);
  const receipt = { root: location.root, sessionId, argv, issued_at: Date.now(), ...result };
  const content = JSON.stringify(receipt);
  if (Buffer.byteLength(content) > 65536) throw new Error("Host work result exceeds its byte budget");
  const temporary = `${location.file}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(temporary, content, { flag: "wx", mode: 0o600 });
  fs.renameSync(temporary, location.file);
}
export function readHostWorkResult(root, sessionId, argv, now = Date.now()) {
  if (!sessionId || !validArgs(argv)) return null;
  const location = receiptLocation(root, sessionId);
  let fd;
  try {
    const before = fs.lstatSync(location.file);
    if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1) throw new Error("Unsafe host work result");
    fd = fs.openSync(location.file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    const stat = fs.fstatSync(fd);
    const after = fs.lstatSync(location.file);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 65536 || after.isSymbolicLink()
      || stat.dev !== before.dev || stat.ino !== before.ino || stat.dev !== after.dev || stat.ino !== after.ino) throw new Error("Unsafe host work result");
    const receipt = JSON.parse(fs.readFileSync(fd, "utf8"));
    if (receipt.root !== location.root || receipt.sessionId !== sessionId || JSON.stringify(receipt.argv) !== JSON.stringify(argv) || now < receipt.issued_at || now - receipt.issued_at > 30000) return null;
    if (![0, 1].includes(receipt.code) || !Array.isArray(receipt.lines) || !receipt.lines.every(line => typeof line === "string")) throw new Error("Invalid host work result");
    return receipt;
  } catch (error) { if (error.code === "ENOENT") return null; throw error; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}
