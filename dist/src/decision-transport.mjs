import path from "node:path";
import crypto from "node:crypto";
import { controlEvents, controlMutation } from "./managed-control.mjs";
import { deliveryId, deliveryText, deliveryDigest, readDeliveryFile, readDeliveryJson } from "./delivery-evidence.mjs";
import { loadVerificationPolicy } from "./verification.mjs";
import { recordDecision, resolveDecision } from "./traceability.mjs";
import { verifySignedTeamAction } from "./team-control-contract.mjs";
import { withTeamControlStore } from "./team-control-store.mjs";
import { redactSensitive } from "./action-gateway.mjs";

function scopeHash(root, scope) { return deliveryDigest(scope.map((file) => [file, readDeliveryFile(root, file).sha256])); }
export function requestDecision(options) {
  const root = path.resolve(options.target ?? process.cwd()); const id = deliveryId(options.id);
  const policy = loadVerificationPolicy(root);
  if (!policy.decisions?.approvers?.length) throw new Error("Policy must name authorized decision approvers.");
  const packet = readDeliveryJson(root, options.file);
  for (const field of ["problem", "evidence", "consequences", "decision", "recommended"]) deliveryText(packet[field], `Decision ${field}`);
  if (JSON.stringify(redactSensitive(packet)) !== JSON.stringify(packet)) throw new Error("Decision contains sensitive data.");
  if (!Array.isArray(packet.options) || packet.options.length < 2 || new Set(packet.options).size !== packet.options.length || packet.options.length > 5 || !packet.options.includes(packet.recommended) || packet.options.some((option) => !/^[A-Za-z0-9._-]{1,64}$/.test(option))) throw new Error("Decision options must be 2-5 safe choice identifiers including the recommendation.");
  if (!Array.isArray(packet.scope) || !packet.scope.length || packet.scope.length > 50) throw new Error("Decision needs a bounded artifact scope.");
  if (packet.supersedes) {
    const previous = controlEvents(root, "decision.request").find((e) => e.request_id === packet.supersedes && e.task_id === id);
    if (!previous || !previous.packet.scope.every((file) => packet.scope.includes(file))) throw new Error("A superseding decision must preserve the prior affected scope.");
  }
  const scope = scopeHash(root, packet.scope);
  const requestId = deliveryId(packet.request_id);
  const expires = Date.parse(packet.expires_at);
  if (!Number.isFinite(expires) || expires <= Date.now() || expires > Date.now() + 7 * 86400000) throw new Error("Decision expiry must be within seven days.");
  const request = { task_id: id, request_id: requestId, packet, scope_hash: scope, expires_at: new Date(expires).toISOString(), created_at: new Date().toISOString(), nonce: crypto.randomUUID(), approvers: policy.decisions.approvers, slack: policy.decisions.slack ?? null };
  request.request_hash = deliveryDigest(request);
  const existing = controlEvents(root, "decision.request").find((e) => e.request_id === requestId);
  if (existing) {
    if (existing.task_id !== id || existing.scope_hash !== scope || deliveryDigest(existing.packet) !== deliveryDigest(packet)) throw new Error("Decision id already binds a different request or scope.");
    return existing;
  }
  recordDecision({ target: root, decisionId: requestId, taskId: id, question: packet.decision, choice: packet.recommended, alternatives: packet.options, rationale: packet.problem, artifacts: packet.scope });
  return controlMutation(root, (_, append) => append("decision.request", request));
}
function getRequest(options) {
  const request = controlEvents(options.target, "decision.request").find((e) => e.request_id === options.requestId && e.task_id === options.id);
  if (!request) throw new Error("Decision request not found for this task.");
  if (Date.parse(request.expires_at) <= Date.now() || scopeHash(options.target, request.packet.scope) !== request.scope_hash) throw new Error("Decision is expired or its scope changed.");
  return request;
}
function accept(options, request, principal, choice, transport, responseId) {
  if (!request.approvers.includes(principal) || !request.packet.options.includes(choice)) throw new Error("Unauthorized approver or unsupported choice.");
  const result = controlMutation(options.target, (events, append) => {
    const previous = events.find((e) => e.type === "decision.resolved" && e.request_hash === request.request_hash);
    if (previous) {
      if (previous.response_id === responseId && previous.choice === choice && previous.principal === principal) return previous;
      throw new Error("Decision already resolved; replay or conflicting response rejected.");
    }
    if (scopeHash(options.target, request.packet.scope) !== request.scope_hash || Date.parse(request.expires_at) <= Date.now()) throw new Error("Decision changed before resolution.");
    return append("decision.resolved", { task_id: options.id, request_id: request.request_id, request_hash: request.request_hash, scope_hash: request.scope_hash, principal, choice, transport, response_id: responseId });
  });
  // Authenticated control record is authoritative; chronicle is the human-readable history.
  let chronicleStatus = "RECORDED";
  try { if (resolveDecision({ target: options.target, decisionId: request.request_id }).status === "PROPOSED") recordDecision({ target: options.target, decisionId: request.request_id, action: "approve", actor: principal, taskId: options.id, rationale: `Authenticated choice: ${choice}`, approvalRef: `${transport}:${responseId}` }); }
  catch { chronicleStatus = "RECONCILIATION_REQUIRED"; }
  return { status: "RESOLVED", ...result, chronicle_status: chronicleStatus };
}
export function resolveLocalDecision(options) {
  const request = getRequest(options); const response = readDeliveryJson(options.target, options.file);
  const payload = { request_hash: request.request_hash, scope_hash: request.scope_hash, choice: response.choice };
  return withTeamControlStore({ target: options.target }, (store) => {
    const action = verifySignedTeamAction(response.action, { resolveIdentityKey: (key) => store.getTrustedKey(key), repositoryId: store.location.repository_id, taskId: options.id, operation: "decision.resolve", payloadHash: deliveryDigest(payload) });
    return accept(options, request, action.principal_id, response.choice, "SIGNED_LOCAL", action.nonce);
  });
}
export function slackTransport({ token = process.env.AAK_SLACK_TOKEN, fetchImpl = fetch } = {}) {
  async function call(method, parameters = {}, get = false) {
    if (!token) throw new Error("Slack credential AAK_SLACK_TOKEN is unavailable.");
    const query = new URLSearchParams(parameters);
    const response = await fetchImpl(`https://slack.com/api/${method}${get ? `?${query}` : ""}`, { method: get ? "GET" : "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, ...(get ? {} : { body: JSON.stringify(parameters) }), signal: AbortSignal.timeout(15000), redirect: "error" });
    if (!response.ok) throw new Error(`Slack HTTP ${response.status}; retry respecting provider rate limits.`);
    const text = await response.text();
    if (text.length > 1024 * 1024) throw new Error("Slack response exceeds budget.");
    const data = JSON.parse(text);
    if (!data.ok) throw new Error(`Slack request failed: ${/^[a-z_]+$/.test(data.error ?? "") ? data.error : "invalid_response"}`);
    return data;
  }
  return { authenticate: () => call("auth.test"), send: (p) => call("chat.postMessage", p), replies: (p) => call("conversations.replies", p, true) };
}
export async function exchangeSlackDecision(options, transport = slackTransport()) {
  const request = getRequest(options);
  try {
    if (!request.slack?.team_id || !request.slack?.channel_id) throw new Error("Slack workspace/channel is not configured in the pinned policy.");
    const authenticated = await transport.authenticate();
    if (authenticated.team_id !== request.slack.team_id) throw new Error("Slack workspace authentication mismatch.");
    let sent = controlEvents(options.target, "decision.sent").find((e) => e.request_hash === request.request_hash);
    if (!sent) {
      if (!options.apply) return { status: "WAITING", blocker: "Sending requires explicit --apply message authorization." };
      // Reserve before networking: a crash cannot silently send a second message.
      const reserved = controlMutation(options.target, (events, append) => {
        if (events.some((e) => e.type === "decision.sending" && e.request_hash === request.request_hash)) return false;
        append("decision.sending", { task_id: options.id, request_hash: request.request_hash }); return true;
      });
      if (!reserved) return { status: "WAITING", blocker: "Previous send outcome is unknown; operator reconciliation required before another message." };
      const p = request.packet;
      const text = `Decision ${request.request_id}\nProblem: ${p.problem}\nEvidence: ${p.evidence}\nScope: ${p.scope.join(", ")}\nOptions: ${p.options.join(", ")}\nRecommended: ${p.recommended}\nConsequences: ${p.consequences}\nNeeded: ${p.decision}\nReplaces: ${p.supersedes ?? "none"}\nReply exactly: DECIDE ${request.nonce} <option>\nExpires: ${request.expires_at}`;
      const response = await transport.send({ channel: request.slack.channel_id, text, mrkdwn: false, parse: "none", unfurl_links: false, unfurl_media: false });
      if (response.channel !== request.slack.channel_id || !/^\d+\.\d+$/.test(response.ts ?? "")) throw new Error("Slack send response binding is invalid.");
      sent = controlMutation(options.target, (_, append) => append("decision.sent", { task_id: options.id, request_hash: request.request_hash, channel: response.channel, ts: response.ts }));
    }
    let cursor = "";
    for (let page = 0; page < 4; page++) {
      const response = await transport.replies({ channel: sent.channel, ts: sent.ts, limit: "100", ...(cursor ? { cursor } : {}) });
      if (!Array.isArray(response.messages)) throw new Error("Slack replies are malformed.");
      for (const message of response.messages) {
        const at = Number(message.ts) * 1000;
        if (message.thread_ts !== sent.ts || message.bot_id || message.subtype || message.edited || !Number.isFinite(at) || at < Date.parse(request.created_at) || at > Date.now() + 1000 || at >= Date.parse(request.expires_at)) continue;
        const match = new RegExp(`^DECIDE ${request.nonce} ([A-Za-z0-9._-]+)$`).exec(message.text ?? "");
        if (!match || !request.approvers.includes(message.user)) continue;
        return accept(options, request, message.user, match[1], "SLACK_API", `${sent.channel}:${message.ts}`);
      }
      cursor = response.response_metadata?.next_cursor ?? "";
      if (!cursor) break;
    }
    return { status: "WAITING", blocker: "No current authorized response; silence is not approval." };
  } catch (error) { return { status: "WAITING", blocker: error.message }; }
}

export function decisionBlockers(options) {
  const requests = controlEvents(options.target, "decision.request").filter((e) => e.task_id === options.id);
  const resolutions = controlEvents(options.target, "decision.resolved");
  return requests.filter((request) => !requests.some((newer) => newer.packet.supersedes === request.request_id)).filter((request) => {
    if (options.path && !request.packet.scope.some((file) => file === options.path || options.path.startsWith(`${file}/`))) return false;
    const resolved = resolutions.find((e) => e.request_hash === request.request_hash);
    try { return !resolved || !request.packet.options.includes(resolved.choice) || scopeHash(options.target, request.packet.scope) !== request.scope_hash || Date.parse(request.expires_at) <= Date.now(); }
    catch { return true; }
  }).map((r) => `${r.request_id}: WAITING_DECISION`);
}
