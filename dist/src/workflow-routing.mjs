import { requestConstraints } from "./task-constraints.mjs";
import { routeSkill, loadSkillRoutingConfig } from "./skill-routing.mjs";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { detectProjectContext } from "./detect.mjs";
import { hasSymlinkComponent } from "./paths.mjs";

export const TASK_INTENTS = ["investigate", "fix", "extend", "refactor", "review", "design", "implement", "discovery", "status", "resume", "unknown"];
export const WORKFLOWS = ["existing_project_developer", "new_module", "starter_continuation", "greenfield_implementation", "product_discovery", "status", "resume", "clarify"];
const hash = value => crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
const normalize = value => String(value ?? "").normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").toLowerCase();

export function inferTaskIntent(hint = "") {
  const text = normalize(hint).replace(/\b(?:do not|don't|no|without|skip)\s+(?:do\s+|start\s+|begin\s+)?(?:explicit\s+)?product discovery\b/g, "");
  if (/\b(product discovery|discovery workshop|discover product|run.product.genesis|explicit discovery|kham pha san pham)\b/.test(text)) return "discovery";
  if (/^(?:(?:what(?:'s| is)|show|get|report|check|cho minh xem)\s+)?(?:(?:the|current|task)\s+)*(?:status|progress|trang thai|tien do)\b/.test(text)) return "status";
  if (/\b(resume|continue|tiep tuc|lam tiep)\b/.test(text)) return "resume";
  if (/\b(investigate|debug|diagnose|explain|tim nguyen nhan|dieu tra)\b/.test(text)) return "investigate";
  if (requestConstraints(hint).read_only) return /\b(review|audit|danh gia)\b/.test(text) ? "review" : "investigate";
  if (/\b(fix|bug|repair|sua loi|sua bug)\b/.test(text)) return "fix";
  if (/\b(refactor|tai cau truc)\b/.test(text)) return "refactor";
  if (/\b(review|audit|danh gia)\b/.test(text)) return "review";
  if (/\b(design|thiet ke)\b/.test(text)) return "design";
  if (/\b(new (?:project|module|app|service)|du an moi|module moi|from scratch)\b/.test(text)) return "implement";
  if (/\b(add|extend|enhance|update|them|mo rong|cap nhat)\b/.test(text)) return "extend";
  if (/\b(implement|build|create|make|develop|xay|tao|lam|trien khai)\b/.test(text)) return "implement";
  return "unknown";
}

function safeJson(file, root = path.dirname(file)) {
  if (hasSymlinkComponent(root, path.relative(root, file))) throw new Error("routing paths cannot contain symbolic links");
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink > 1 || stat.size > 4 * 1024 * 1024) throw new Error("routing state/config must be a bounded regular file");
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const current = fs.fstatSync(fd);
    if (current.ino !== stat.ino || current.dev !== stat.dev || current.size !== stat.size) throw new Error("routing input changed during read");
    return JSON.parse(fs.readFileSync(fd, "utf8"));
  } finally { fs.closeSync(fd); }
}
function taskFile(options) {
  if (!options.id) return null;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(options.id)) throw new Error("invalid task id");
  return path.join(path.resolve(options.stateTarget ?? options.cwd ?? options.target ?? process.cwd()), ".ai-agent-kit/runtime/tasks", `${options.id}.json`);
}
function normalizeRemote(value) { return String(value).replace(/^git@([^:]+):/, "https://$1/").replace(/\.git$/, "").replace(/\/(?:issues|pull)\/\d+.*$/, "").replace(/\/$/, "").toLowerCase(); }
function targetFromHint(hint) {
  return String(hint ?? "").match(/(?:\bin\b|\bat\b|\btarget\b|\brepository\b|\brepo\b|\buse\b)\s+["'`]?((?:[A-Za-z]:[\\/]|\\\\|\/|\.\/|\.\.\/)[^\s"'`,;]+)/i)?.[1] ?? null;
}
function resolveTarget(options, previous) {
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const hint = options.correction ?? options.hint ?? "";
  const explicitPath = (options.correction ? targetFromHint(options.correction) : null) ?? options.target ?? targetFromHint(hint);
  const remote = options.repositoryUrl ?? options.issue?.url ?? (typeof options.issue === "string" ? options.issue : null) ?? hint.match(/https:\/\/[^\s"')]+/)?.[0];
  const workspaces = (Array.isArray(options.workspace) ? options.workspace : options.workspace ? [options.workspace] : [cwd]).slice(0, 32);
  let root = explicitPath ? path.resolve(cwd, explicitPath) : previous?.target ?? cwd;
  if (options.workspace && !explicitPath && !previous && !remote) {
    if (workspaces.length !== 1) return { target: null, reason: "WORKSPACE_TARGET_AMBIGUOUS", alternatives: workspaces.map(p => path.resolve(cwd, p)) };
    root = path.resolve(cwd, workspaces[0]);
  }
  if (remote && !explicitPath) {
    const matching = workspaces.filter(workspace => {
      const result = spawnSync("git", ["remote", "get-url", "origin"], { cwd: path.resolve(cwd, workspace), encoding: "utf8", timeout: 2000, maxBuffer: 16384 });
      return result.status === 0 && normalizeRemote(result.stdout.trim()) === normalizeRemote(remote);
    });
    if (matching.length !== 1) return { target: null, reason: "REPOSITORY_URL_UNRESOLVED", alternatives: matching.map(p => path.resolve(cwd, p)), repository_url: remote };
    root = path.resolve(cwd, matching[0]);
  }
  const subsystem = options.subsystem ?? options.issue?.subsystem;
  const target = subsystem ? path.resolve(root, subsystem) : root;
  if (subsystem && path.relative(root, target).startsWith("..")) return { target: null, reason: "SUBSYSTEM_OUTSIDE_TARGET", alternatives: [] };
  return { target, workspace_root: root, repository_url: remote ?? null, explicit: Boolean(explicitPath || subsystem || remote), subsystem: subsystem ?? null };
}

// A routing decision cannot grant capabilities, approve a check, or change policy.
// Durable answers live on the existing task record and survive commit/check cycles.
export function routeTask(input = {}) {
  const file = taskFile(input);
  const stateRoot = path.resolve(input.stateTarget ?? input.cwd ?? input.target ?? process.cwd());
  const task = file && fs.existsSync(file) ? safeJson(file, stateRoot) : null;
  const previous = task?.workflow_routing ?? null;
  const configRoot = path.resolve(input.stateTarget ?? input.cwd ?? input.target ?? process.cwd());
  const configPath = path.join(configRoot, ".ai/config/workflow-routing.json");
  const config = input.routingConfig ?? (fs.existsSync(configPath) ? safeJson(configPath, configRoot) : {});
  const answer = typeof input.answer === "string" ? { target: input.answer } : input.answer ?? {};
  const options = { ...config, ...input, ...answer };
  const hint = options.correction ?? options.hint ?? options.goal ?? task?.goal ?? "";
  if (typeof hint !== "string" || Buffer.byteLength(hint) > 32768) throw new Error("routing hint must be at most 32768 bytes");
  let intent = options.intent ?? inferTaskIntent(hint);
  if (!TASK_INTENTS.includes(intent)) throw new Error(`unknown task intent: ${intent}`);
  if (options.workflow && !WORKFLOWS.includes(options.workflow)) throw new Error(`unknown workflow override: ${options.workflow}`);
  if (options.projectState && !["existing_implementation", "starter_scaffold", "empty_target", "unknown"].includes(options.projectState)) throw new Error("invalid project state override");
  const targetIdentifiesTaskWorkspace = options.target && previous && path.resolve(options.target) === stateRoot && stateRoot === previous.workspace_root;
  const explicitChange = (input.goal && hash(input.goal) !== previous?.request_hash) || (input.intent && input.intent !== previous?.task_intent) || input.acceptanceCriteria?.length || options.correction || options.answer || options.subsystem || options.scope || options.repositoryUrl || options.workflow || options.projectState || (options.target && previous && !targetIdentifiesTaskWorkspace && path.resolve(options.target) !== previous.target);
  if (previous && !explicitChange && (intent === "status" || intent === "resume" || !input.hint || hash(hint) === previous.request_hash)) {
    const current = previous.target ? detectProjectContext(previous.target) : null;
    // A vanished/unreadable target is material; ordinary commits and failed checks are not.
    const materialChange = current && ((current.project_state === "unknown") !== (previous.project_state === "unknown"));
    if (!materialChange) return { ...previous, request_action: intent, reused: true };
    if (["status", "resume"].includes(intent)) intent = previous.task_intent;
  }
  const resolution = resolveTarget(options, previous);
  let context = resolution.target ? detectProjectContext(resolution.target) : { target: null, project_state: "unknown", evidence: [], boundaries: [], errors: [], incomplete: false };
  const scope = options.scope ?? (/\bnew (?:module|package)\b/i.test(hint) ? "new_module" : /\bnew project\b|du an moi/i.test(normalize(hint)) ? "new_project" : null);
  if (scope && !["new_module", "new_project", "existing"].includes(scope)) throw new Error("scope must be existing, new_module, or new_project");
  // A not-yet-created explicit module directory is an empty target only when its
  // readable parent exists; unresolved parent paths remain unknown.
  if (resolution.target && !fs.existsSync(resolution.target) && ["new_module", "new_project"].includes(scope)) {
    const parent = detectProjectContext(path.dirname(resolution.target));
    if (!parent.errors.length && fs.existsSync(path.dirname(resolution.target))) context = { ...context, project_state: "empty_target", errors: [], parent_evidence: parent.evidence, boundaries: parent.boundaries };
  }
  const observedState = context.project_state;
  const state = observedState === "unknown" ? "unknown" : options.projectState ?? observedState;
  let workflow = "clarify", reason = resolution.reason ?? "TARGET_EVIDENCE_INSUFFICIENT";
  if (["status", "resume"].includes(intent) && state !== "unknown") { workflow = intent; reason = "NO_ONBOARDING_FOR_STATUS_OR_RESUME"; }
  else if (state !== "unknown") {
    if (intent === "discovery") { workflow = "product_discovery"; reason = "EXPLICIT_PRODUCT_DISCOVERY"; }
    else if (intent === "unknown") reason = "TASK_SCOPE_UNRESOLVED";
    else if (scope === "new_module") { workflow = "new_module"; reason = "PRESERVE_SURROUNDING_ARCHITECTURE_AND_CONTRACTS"; }
    else if (scope === "new_project") { workflow = "greenfield_implementation"; reason = "EXPLICIT_NEW_PROJECT_SCOPE"; }
    else if (state === "existing_implementation") { workflow = "existing_project_developer"; reason = "IMPLEMENTATION_AND_SCOPED_ENGINEERING_REQUEST"; }
    else if (state === "starter_scaffold") { workflow = "starter_continuation"; reason = "CONTINUE_EXISTING_STARTER"; }
    else if (state === "empty_target" && ["implement", "design", "extend"].includes(intent) && hint.trim().split(/\s+/).length >= 4) { workflow = "greenfield_implementation"; reason = "DEFINED_REQUEST_ON_EMPTY_TARGET"; }
    else reason = "TASK_REQUIRES_TARGET_OR_SCOPE";
  }
  if (options.workflow && state !== "unknown" && options.workflow !== "product_discovery") { workflow = options.workflow; reason = "EXPLICIT_WORKFLOW_OVERRIDE"; }
  if (options.workflow === "product_discovery" && state !== "unknown") { workflow = options.workflow; reason = "EXPLICIT_PRODUCT_DISCOVERY"; }
  const ambiguous = workflow === "clarify";
  const result = {
    schema_version: 1, status: ambiguous ? "BLOCKED" : "READY", target: resolution.target,
    workspace_root: resolution.workspace_root ?? null, repository_url: resolution.repository_url ?? null,
    constraints: requestConstraints(hint, intent),
    project_state: state, observed_project_state: observedState, task_intent: intent, scope, workflow, reason,
    evidence: context.evidence, boundaries: context.boundaries, surrounding_context: resolution.workspace_root && resolution.workspace_root !== resolution.target ? detectProjectContext(resolution.workspace_root) : null, inspection: { errors: context.errors, incomplete: context.incomplete, read_only: true },
    confirmation: {
      status: ambiguous ? "REQUIRED" : options.answer || options.correction ? "CONFIRMED" : resolution.explicit || options.scope || options.intent || options.workflow ? "EXPLICIT" : "INFERRED",
      question: ambiguous ? `Which target and scope should this task use${resolution.target ? ` for ${resolution.target}` : ""}?` : null,
      choices: ambiguous ? (resolution.alternatives?.length ? resolution.alternatives : ["Use an existing repository or module (provide path)", "Create a new project or module (provide target path)", "Explicitly begin product discovery"]) : []
    },
    blocker: ambiguous ? "Provide --target <readable-path> and --scope existing|new_module|new_project, or an explicit intent; use --answer once to retain the decision." : null,
    preservation: { existing_files: true, surrounding_contracts: true, application_writes: false },
    verification_required: true, permissions_unchanged: true, effective_request: ["status", "resume"].includes(intent) ? task?.goal ?? hint : hint, request_hash: hash(hint), reused: false,
    persistence: task && input.persist !== false ? "EXISTING_TASK" : "READ_ONLY"
  };
  if (task && input.persist !== false) {
    task.workflow_routing = result;
    const skillsConfig = path.join(stateRoot, ".ai/config/skill-routing.json");
    if (fs.existsSync(skillsConfig)) {
      const routed = routeSkill({ config: loadSkillRoutingConfig(skillsConfig), hint: result.effective_request, constraints: result.constraints });
      if (result.workflow !== "product_discovery" && ["run-product-genesis", "start-product"].includes(routed.primary)) {
        routed.primary = "implement-feature"; routed.primary_skill = "implement-feature/SKILL.md";
        routed.status = "ROUTED"; routed.reason = "EXPLICIT_DISCOVERY_REQUIRED";
      }
      task.skill_routing = { ...routed, route_id: routed.primary, skill: routed.primary_skill };
    } else task.skill_routing = null;
    const explicitRequest = input.correction ?? input.goal ?? (input.hint && !["status", "resume"].includes(inferTaskIntent(input.hint)) ? input.hint : null);
    if (explicitRequest && !["status", "resume"].includes(inferTaskIntent(explicitRequest))) task.goal = explicitRequest;
    if (Array.isArray(input.acceptanceCriteria) && input.acceptanceCriteria.length) task.acceptance_criteria = input.acceptanceCriteria;
    if (hasSymlinkComponent(stateRoot, path.relative(stateRoot, file))) throw new Error("routing paths cannot contain symbolic links");
    const temp = `${file}.${crypto.randomUUID()}.route.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(task, null, 2)}\n`, { mode: 0o600, flag: "wx" }); fs.renameSync(temp, file);
  }
  return result;
}
