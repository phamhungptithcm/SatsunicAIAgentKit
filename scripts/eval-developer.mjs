import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { routeTask } from '../src/workflow-routing.mjs';
const cases = [
  ['existing-bug', 'Fix the API error when the account is missing', 'existing_project_developer'],
  ['small-feature', 'Add a website search feature to the existing app', 'existing_project_developer'],
  ['legacy-refactor', 'Refactor request cleanup without changing behavior', 'existing_project_developer'],
  ['ui-change', 'Design the responsive empty state for the React component', 'existing_project_developer'],
  ['database-change', 'Extend the PostgreSQL migration with an index', 'existing_project_developer'],
  ['performance', 'Investigate latency and resource retention under load', 'existing_project_developer'],
  ['multi-unit', 'Implement the API and dependent frontend change in separate delivery units', 'existing_project_developer']
];
const baselinePath = process.argv[2];
const baseline = baselinePath ? await import(pathToFileURL(path.resolve(baselinePath, 'src/product-intent.mjs'))) : null;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aak-developer-eval-'));
try {
  fs.mkdirSync(path.join(root,'src'));fs.writeFileSync(path.join(root,'src/main.mjs'),'export function account(id) { if (!id) throw new Error("missing account"); return {id}; }\n');
  const timings=[]; const results=[];
  for(const [id,hint,expected] of cases) {
    const samples=[]; let current;
    for(let n=0;n<30;n++){const start=performance.now();current=routeTask({target:root,hint,persist:false});samples.push(performance.now()-start);}
    samples.sort((a,b)=>a-b);timings.push(...samples);
    results.push({id,expected,actual:current.workflow,status:current.workflow===expected?'PASSED':'FAILED',clarification_required:current.confirmation.status==='REQUIRED',baseline:baseline?.classifyProductIntent({hint})??null,iterations:samples.length,p50_ms:samples[14],p95_ms:samples[28]});
  }
  console.log(JSON.stringify({schema_version:1,evidence_kind:'DETERMINISTIC_ROUTING_HARNESS',cohort:'seven specified requests on the same existing-source snapshot',baseline:baselinePath??null,cases:results,clarification_rate:{numerator:results.filter(x=>x.clarification_required).length,denominator:results.length},model_trials:{sample_size:0,model:null,budget:null,cost:null,outcome_quality:null,reason:'Requires explicit model configuration and spend budget; deterministic routing is not model quality.'},limitations:['No user interruption rate measured','No engineering outcome or productivity improvement inferred','Timing is local routing overhead only; samples share warm filesystem caches']},null,2));
  if(results.some(x=>x.status!=='PASSED'))process.exitCode=1;
} finally {fs.rmSync(root,{recursive:true,force:true});}
