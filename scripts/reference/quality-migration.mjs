import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fixture,signer} from '../../test/helpers/quality-fixture.mjs';
import {proposeVerificationPolicy,migrateVerificationPolicy,verificationSelection,verificationDecision} from '../../src/verification.mjs';
import {writeDeliveryJson,deliveryDigest} from '../../src/delivery-evidence.mjs';
import {createSignedTeamAction} from '../../src/team-control-contract.mjs';
import {resolveRepositoryIdentity} from '../../src/memory-contract.mjs';
const {root,policy}=fixture(null,{policy:{quality_gates:undefined}});
const operator=signer(root,'fixture-operator',['operator'],['trust.admin']);
assert.equal(verificationSelection({target:root}).quality.status,'LEGACY_UNENFORCED');
function migrate(next){
 writeDeliveryJson(root,'.ai/verification.json',next);
 const proposal=proposeVerificationPolicy({target:root,file:'.ai/verification.json'});
 const action=createSignedTeamAction({privateKeyPem:operator.key.private_key_pem,keyId:operator.key.key_id,principalId:operator.identity.principal_id,repositoryId:resolveRepositoryIdentity({target:root}).repository_id,taskId:'QUALITY',operation:'verification.policy',payloadHash:deliveryDigest(proposal)});
 writeDeliveryJson(root,'.ai-agent-kit/migration-action.json',action);
 assert.throws(()=>migrateVerificationPolicy({target:root,file:'.ai/verification.json',input:'.ai-agent-kit/migration-action.json',actorId:'fixture-operator'}),/differ/);
 migrateVerificationPolicy({target:root,file:'.ai/verification.json',input:'.ai-agent-kit/migration-action.json',actorId:'writer'});
 return proposal;
}
const proposal=migrate({...policy,quality_gates:{version:1}});
assert.equal(verificationSelection({target:root}).quality.status,'ENFORCED');
assert.equal(verificationDecision({target:root,id:'QUALITY'}).status,'BLOCKED');
migrate(policy);
assert.equal(verificationSelection({target:root}).quality.status,'LEGACY_UNENFORCED');
const output=process.env.AAK_REFERENCE_OUTPUT ?? '.ai-agent-kit/harness/reuse-configuration';
fs.mkdirSync(output,{recursive:true});
fs.writeFileSync(`${output}/migration.json`,JSON.stringify({status:'PASSED',fixture:root,evidence_class:'SIGNED_FIXTURE_OPERATOR',legacy_unchanged:true,preview_hash:deliveryDigest(proposal),enable_enforced:true,self_approval_rejected:true,reviewed_rollback_explicit_legacy:true},null,2));
console.log('migration and reviewed rollback passed');
