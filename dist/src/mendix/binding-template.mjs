// Relative imports use the verified project-local snapshot of the installing kit.
// The snapshot survives npx cache removal and checkout relocation.
import { inspectChatSession, assertChatTaskAccess } from "__CHAT_SESSION__";
import { simulateAction, authorizeAction, executeAuthorizedAction } from "__GOVERNED_RUNTIME__";
import { controlEvents, controlMutation } from "__MANAGED_CONTROL__";
import { hash } from "./project.mjs";
const digest = receipt => hash(JSON.stringify({ ...receipt, status: "PREVIEWED" }));
export function authorize(root, context, paths = []) {
  const session = inspectChatSession({ target: root, adapter: context.adapter, sessionId: context.sessionId });
  if (!session || session.root !== root || session.task_id !== context.taskId || session.status !== "ACTIVE") throw new Error("The Mendix change is not bound to this active host task.");
  assertChatTaskAccess({ target: root, id: context.taskId, session });
  for (const path of paths) {
    const decision = simulateAction({ target: root, id: context.taskId, tool: "edit", path });
    if (decision.decision !== "allow") throw new Error(`Mendix change is outside the current task authority: ${path} (${decision.reason_code}).`);
  }
}
export function perform(root, context, path, operation) {
  authorize(root, context, [path]);
  const action = { target: root, id: context.taskId, tool: "edit", path };
  const decision = authorizeAction(action);
  if (decision.decision !== "allow") throw new Error(`Mendix edit denied: ${decision.reason_code}`);
  const result = executeAuthorizedAction({ ...action, decisionToken: decision.decision_token }, () => { operation(); return { exitCode: 0 }; });
  if (result.status !== "completed") throw new Error(`Mendix edit did not complete: ${result.reason_code ?? result.status}`);
}
export function recordReceipt(root, receipt) {
  return controlMutation(root, (_, append) => append("mendix.preview", { id: receipt.id, digest: digest(receipt) }));
}
export function verifyReceipt(root, receipt) {
  if (!controlEvents(root, "mendix.preview").some(event => event.id === receipt.id && event.digest === digest(receipt))) throw new Error("Mendix preview has no matching trusted receipt.");
}
export function claimReceipt(root, receipt) {
  return controlMutation(root, (events, append) => {
    if (!events.some(event => event.type === "mendix.preview" && event.id === receipt.id && event.digest === digest(receipt))) throw new Error("Mendix preview has no matching trusted receipt.");
    if (events.some(event => event.type === "mendix.claim" && event.id === receipt.id)) throw new Error("Mendix preview was already used; generate a fresh preview after recovery.");
    return append("mendix.claim", { id: receipt.id, digest: digest(receipt) });
  });
}
