import { withTeamControlStore } from "./team-control-store.mjs";
import { teamControlDigest } from "./team-control-contract.mjs";

// Reuse the host-controlled Git-common store, never trust a working-tree receipt alone.
export function controlEvents(target, type) {
  return withTeamControlStore({ target }, (store) => store.inspect().events.filter((event) => event.type === type));
}
export function controlMutation(target, callback) {
  return withTeamControlStore({ target }, (store) => store.mutate((snapshot) => callback(snapshot.events, (type, data) => store.appendEvent(snapshot, type, data))).result);
}
export function recordExecution(target, record) {
  return controlMutation(target, (_, append) => append("verification.execution", { task_id: record.task_id, check_id: record.check_id, receipt_hash: record.receipt_hash, record_digest: teamControlDigest(record) }));
}
export function executionObserved(target, record) {
  return controlEvents(target, "verification.execution").some((event) => event.task_id === record.task_id && event.receipt_hash === record.receipt_hash && event.record_digest === teamControlDigest(record));
}
