import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readState, inside, parseStatus, projectFiles, revision, hash } from "./project.mjs";
import { runTool, requireSuccess, TOOLCHAIN } from "./tools.mjs";
import { previewChange, applyChange, recoverChange } from "./changes.mjs";

const object = properties => ({ type: "object", properties, additionalProperties: false });
const string = { type: "string" };
const context = { ...object({ adapter: { enum: ["codex", "claude"] }, sessionId: string, taskId: string }), required: ["adapter", "sessionId", "taskId"] };
export const TOOLS = [
  { name: "mendix_status", description: "Read the bound Mendix project version, revision and available capabilities.", inputSchema: object({}) },
  { name: "mendix_list", description: "List a bounded set of model elements, optionally scoped to one module.", inputSchema: { ...object({ type: { enum: ["modules", "entities", "microflows", "nanoflows", "pages", "constants", "enumerations"] }, module: string, offset: { type: "integer", minimum: 0 }, limit: { type: "integer", minimum: 1, maximum: 100 } }), required: ["type"] } },
  { name: "mendix_search", description: "Search model text with bounded results, never execute MDL.", inputSchema: { ...object({ query: string }), required: ["query"] } },
  { name: "mendix_describe", description: "Read one model element as MDL.", inputSchema: { ...object({ name: string, type: { enum: ["module", "entity", "microflow", "nanoflow", "page", "constant", "enumeration"] } }), required: ["name", "type"] } },
  { name: "mendix_impact", description: "Inspect references and impact for one model element.", inputSchema: { ...object({ name: string }), required: ["name"] } },
  { name: "mendix_validate", description: "Run the already-installed matching model validator without downloading tools.", inputSchema: object({}) },
  { name: "mendix_preview", description: "Check an MDL change on a copy and produce a revision-bound preview. Requires qualified writes and current task/session.", inputSchema: { ...object({ script: string, context }), required: ["script", "context"] } },
  { name: "mendix_recover", description: "Recover an interrupted file transaction while preserving concurrent edits.", inputSchema: { ...object({ receipt: string, context }), required: ["receipt", "context"] } },
  { name: "mendix_apply", description: "Apply a validated preview under exclusive writer and revision checks. Does not certify the task's behavior.", inputSchema: { ...object({ receipt: string, context }), required: ["receipt", "context"] } }
].map(tool => ({ ...tool, annotations: { readOnlyHint: !["mendix_preview", "mendix_apply", "mendix_recover"].includes(tool.name), destructiveHint: ["mendix_apply", "mendix_recover"].includes(tool.name), openWorldHint: false } }));
function validate(schema, value) {
  if (schema.enum && !schema.enum.includes(value)) throw new Error("Unsupported Mendix operation value.");
  if (schema.type === "object") {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Tool arguments must be an object.");
    for (const key of Object.keys(value)) { if (!Object.hasOwn(schema.properties, key)) throw new Error(`Unknown tool argument: ${key}`); validate(schema.properties[key], value[key]); }
    for (const key of schema.required ?? []) if (!Object.hasOwn(value, key)) throw new Error(`Missing tool argument: ${key}`);
  }
  if (schema.type === "string" && (typeof value !== "string" || value.includes("\0"))) throw new Error("Expected a string without NUL characters.");
  if (schema.type === "integer" && (!Number.isInteger(value) || value < schema.minimum || value > (schema.maximum ?? 100000))) throw new Error("Invalid tool result range.");
}
function identifier(value) { if (!/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(value ?? "")) throw new Error("Use a qualified Mendix identifier, not a command or path."); return value; }
export function createBridge(root, deps = {}) {
  root = fs.realpathSync(root);
  const execute = deps.execute ?? runTool;
  let verifiedExecutable;
  return async (name, args = {}, signal) => {
    const tool = TOOLS.find(tool => tool.name === name); if (!tool) throw new Error("Unknown Mendix tool."); validate(tool.inputSchema, args);
    const state = readState(root); if (!state?.readReady) throw new Error("Mendix is not installed in this project. Run the kit installer with --mendix.");
    const project = inside(root, state.project), before = revision(projectFiles(root, state.project));
    const stat = fs.statSync(state.mxcli.path);
    const executableKey = `${state.mxcli.path}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}:${state.mxcli.sha256}`;
    if (executableKey !== verifiedExecutable) {
      if (deps.verifyTool) deps.verifyTool(state.mxcli);
      else if (fs.lstatSync(state.mxcli.path).isSymbolicLink() || hash(fs.readFileSync(state.mxcli.path)) !== state.mxcli.sha256 || !Object.values(TOOLCHAIN.assets).some(asset => asset.sha256 === state.mxcli.sha256)) throw new Error("The bound mxcli executable changed; rerun setup with --mendix.");
      verifiedExecutable = executableKey;
    }
    const call = async values => requireSuccess(await execute(state.mxcli.path, ["-q", "-p", project, ...values], { cwd: path.dirname(project), signal, timeout: 120000 }), "Mendix operation failed");
    const identity = parseStatus(await call(["-c", "STATUS"]), project);
    if (identity.version !== state.identity.version || identity.format !== state.identity.format) throw new Error("Project version/format changed. Refresh the integration with --mendix before continuing.");
    if (name === "mendix_preview") return previewChange(root, state, args, { ...deps, execute, signal });
    if (name === "mendix_apply") return applyChange(root, state, args, { ...deps, execute, signal });
    if (name === "mendix_recover") return recoverChange(root, state, args, { ...deps, signal });
    let result;
    if (name === "mendix_status") result = { project: state.project, ...identity, revision: before, backend: state.backend, repository: state.repository, governance: state.governance, readReady: true, writeReady: state.writeReady, validator: state.validator.status, hostActivation: "MCP_REQUEST_OBSERVED" };
    else if (name === "mendix_list") {
      const values = ["show", args.type, "--json"]; if (args.module) values.push(identifier(args.module));
      const rows = JSON.parse(await call(values)); if (!Array.isArray(rows)) throw new Error("Unexpected model listing response.");
      const offset = args.offset ?? 0, limit = args.limit ?? 30; result = { items: rows.slice(offset, offset + limit), total: rows.length, nextOffset: offset + limit < rows.length ? offset + limit : null };
    } else if (name === "mendix_search") {
      if (!args.query.trim() || args.query.length > 512 || /[\r\n]/.test(args.query)) throw new Error("Supply a search query of 1-512 characters.");
      const matches = JSON.parse(await call(["search", "--json", "--", args.query]));
      result = { matches: Array.isArray(matches) ? matches.slice(0, 30) : matches, limit: 30 };
    } else if (name === "mendix_describe") result = { mdl: await call(["describe", args.type, identifier(args.name)]) };
    else if (name === "mendix_impact") result = { impact: await call(["impact", identifier(args.name)]) };
    else if (name === "mendix_validate") {
      if (state.validator.status === "UNAVAILABLE") throw new Error("Matching validator is unavailable. Rerun setup after installing the matching Studio Pro, or use a qualified Linux environment.");
      result = { modelValidation: await call(["docker", "check"]), behaviorTest: "NOT_RUN" };
    }
    if (revision(projectFiles(root, state.project)) !== before) throw new Error("The model changed during the read; repeat the query against a stable project.");
    return result;
  };
}
export function serveBridge(root, { input = process.stdin, output = process.stdout, ...deps } = {}) {
  const call = createBridge(root, deps), pending = new Map(), ids = new Set(); let buffer = "", initialized = false, queue = Promise.resolve(), queued = 0, closed = false;
  const send = value => output.write(JSON.stringify(value) + "\n");
  const processMessage = async request => {
    if (!request || typeof request !== "object" || Array.isArray(request)) { send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request" } }); return; }
    const id = request.id;
    if (request.jsonrpc !== "2.0" || typeof request.method !== "string") { if (id !== undefined) send({ jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid request" } }); return; }
    if (request.method === "notifications/cancelled") { pending.get(request.params?.requestId)?.abort(); return; }
    if (id === undefined) return;
    try {
      let result;
      if (request.method === "initialize") { initialized = true; result = { protocolVersion: ["2024-11-05", "2025-03-26", "2025-06-18"].includes(request.params?.protocolVersion) ? request.params.protocolVersion : "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "ai-agent-kit-mendix", version: "1.0.0" } }; }
      else if (!initialized) throw new Error("Initialize the Mendix MCP server first.");
      else if (request.method === "ping") result = {};
      else if (request.method === "tools/list") result = { tools: TOOLS };
      else if (request.method === "tools/call") {
        const abort = pending.get(id) ?? new AbortController();
        if (closed || abort.signal.aborted) throw new Error("Mendix operation cancelled.");
        try { result = { content: [{ type: "text", text: JSON.stringify(await call(request.params?.name, request.params?.arguments ?? {}, abort.signal)) }] }; }
        catch (error) { result = { isError: true, content: [{ type: "text", text: error.message }] }; }
        finally { pending.delete(id); }
      } else { send({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } }); return; }
      send({ jsonrpc: "2.0", id, result });
    } catch (error) { send({ jsonrpc: "2.0", id, error: { code: -32602, message: error.message } }); }
  };
  input.setEncoding("utf8");
  input.on("data", chunk => {
    buffer += chunk;
    if (Buffer.byteLength(buffer) > 256 * 1024) { input.destroy(new Error("MCP input limit exceeded")); return; }
    let newline;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline); buffer = buffer.slice(newline + 1); if (!line.trim()) continue;
      let request; try { request = JSON.parse(line); } catch { send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Invalid JSON" } }); continue; }
      if (request?.method === "notifications/cancelled") { pending.get(request.params?.requestId)?.abort(); continue; }
      if (closed) return;
      const id = request?.id;
      if (queued >= 32 || (id !== undefined && ids.has(id))) { send({ jsonrpc: "2.0", id: id ?? null, error: { code: -32600, message: "MCP queue is full or request ID is already pending" } }); continue; }
      queued++; if (id !== undefined) ids.add(id);
      if (request?.method === "tools/call") pending.set(id, new AbortController());
      queue = queue.then(() => { if (!closed) return processMessage(request); }).catch(error => send({ jsonrpc: "2.0", id: id ?? null, error: { code: -32603, message: error.message } })).finally(() => { queued--; ids.delete(id); pending.delete(id); });
    }
  });
  const close = () => { closed = true; for (const abort of pending.values()) abort.abort(); };
  input.on("close", close);
  input.on("error", close);
}
const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
  try {
    if (process.argv[2] === "--probe") { const call = createBridge(root); const status = await call("mendix_status"); await call("mendix_list", { type: "modules", limit: 1 }); console.log(JSON.stringify({ status: "PASSED", project: status.project })); }
    else serveBridge(root);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
