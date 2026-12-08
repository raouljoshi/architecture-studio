import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {Repository} from './repository.mjs';
import {recordEvidence} from './evidence.mjs';
import {digest,pretty} from './format.mjs';

// Seed only the studio-owned demonstration. Reopening it never replays user edits.
export function setupFestival(repo,seed){
  const dir=path.join(path.dirname(repo.root),'festival-product-fixture');
  fs.mkdirSync(dir,{recursive:true});
  if(!fs.existsSync(path.join(dir,'.git')))execFileSync('git',['init','-q',dir]);
  const product=new Repository(dir);
  const completed='refs/studio/festival-evidence-example-v1';
  if(repo.git(['for-each-ref','--format=%(refname)',completed]))return product;
  const model=repo.read();
  if(!model.rules.some(r=>r.id==='rule.agent.authority')){
    for(const obj of seed.objects.filter(o=>o.id.startsWith('authority.')))if(!model.objects.some(o=>o.id===obj.id))model.objects.push(obj);
    for(const e of seed.relationships.filter(e=>e.id.startsWith('authority.')))if(!model.relationships.some(x=>x.id===e.id))model.relationships.push(e);
    model.rules.push(seed.rules.find(r=>r.id==='rule.agent.authority'));
    repo.save(model,digest(repo.read()));
  }
  const archRef='refs/studio/festival-fixture-baseline';
  let arch=repo.git(['for-each-ref','--format=%(objectname)',archRef]);
  if(!arch){arch=repo.snapshot({'architecture.json':pretty(model)},'Fictional festival evidence checkpoint');repo.git(['update-ref',archRef,arch])}
  const artifact='gate.test.cjs';
  const test="const assert = require('node:assert/strict');\nconst {canAdmit} = require('./gate.cjs');\nassert.equal(canAdmit(true), false);\n";
  const first=product.snapshot({[artifact]:test,'gate.cjs':"exports.canAdmit = alreadyEntered => !alreadyEntered;\n"},'Prevent duplicate admission');
  const next=product.snapshot({[artifact]:test,'gate.cjs':"exports.canAdmit = (alreadyEntered, supervisorOverride) => !alreadyEntered || supervisorOverride === true;\n"},'Allow supervised re-entry',first);
  product.git(['update-ref','refs/heads/demo',next]);product.git(['symbolic-ref','HEAD','refs/heads/demo']);
  // Execute the authored fixture in isolation using exactly the files in the tested commit.
  const sandbox=fs.mkdtempSync(path.join(dir,'.test-'));
  try{
    for(const file of [artifact,'gate.cjs'])fs.writeFileSync(path.join(sandbox,file),product.git(['show',first+':'+file]));
    execFileSync(process.execPath,[artifact],{cwd:sandbox});
  }finally{fs.rmSync(sandbox,{recursive:true,force:true})}
  recordEvidence(repo,product,{baseline:archRef,architectureCommit:arch,productCommit:first,subject:'entry.policy',result:'passed',artifact,checkName:'Reject duplicate admission'});
  repo.git(['update-ref',completed,arch]);
  return product;
}
