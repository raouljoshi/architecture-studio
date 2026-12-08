import {families,layers,statuses,relations,cleanProfile,findings,check,impact,diff,empty} from './model.mjs';
import {digest,specification} from './format.mjs';

export function state(repo){
  const model=repo.read(),hash=digest(model);
  return {model,digest:hash,branch:repo.branch(),versions:repo.versions(),approval:repo.approval(hash),findings:findings(model),
    schema:{families,layers,statuses,relations,cleanProfile}};
}
export function compare(repo,from,to){
  const current=to?repo.revision(to):repo.read();
  const base=from?repo.revision(from):empty(current.name);
  return diff(base,current).map(change=>{
    const affected=new Set();
    for(const [model,entry] of [[base,change.before],[current,change.after]]){
      if(!entry)continue;
      const seeds=change.section==='objects'?[entry.id]:change.section==='relationships'?[entry.from,entry.to]:[];
      for(const id of seeds)for(const peer of [id,...Object.keys(impact(model,id))])affected.add(peer);
    }
    return {...change,affected:[...affected]};
  });
}
export async function approve(repo,expected,human,authenticate){
  const model=repo.read();
  check(digest(model)===expected,'Review the latest changes before approval.');
  check(model.objects.length,'Create an object before approving.');
  const issues=findings(model);
  check(!issues.some(x=>x.severity==='error'),'Resolve validation errors first.');
  check(!issues.some(x=>x.severity==='review')||human===true,'Confirm judgement on the human-review rules.');
  const actor=await authenticate();
  check(digest(repo.read())===expected,'Model changed during approval.');
  const record={digest:expected,actor,at:new Date().toISOString(),humanRules:issues.filter(x=>x.severity==='review').map(x=>x.rule)};
  repo.recordApproval(record);return record;
}
export function publish(repo,version,expected){
  const model=repo.read(),hash=digest(model),record=repo.approval(hash);
  check(hash===expected&&record?.digest===hash,'This exact revision needs human approval.');
  check(!findings(model).some(x=>x.severity==='error'),'Resolve validation errors first.');
  return repo.publish(version,model,record);
}
export function context(repo,tag,id){
  check(repo.versions().includes(tag),'Choose a published release.');
  const model=repo.revision(tag);
  const links=id?model.relationships.filter(e=>[e.from,e.to].includes(id)):model.relationships;
  if(id)check(model.objects.some(o=>o.id===id),'Unknown object.');
  const ids=new Set([id,...links.flatMap(e=>[e.from,e.to]),...model.rules.map(r=>r.nodeId)]);
  if(id){
    for(const child of model.objects.filter(o=>o.parentId===id))ids.add(child.id);
    const byId=new Map(model.objects.map(o=>[o.id,o]));
    for(const included of ids){
      const parent=byId.get(included)?.parentId;
      if(parent)ids.add(parent);
    }
  }
  const subset={...model,objects:id?model.objects.filter(o=>ids.has(o.id)):model.objects,relationships:links};
  return {tag,commit:repo.git(['rev-parse',tag+'^{commit}']),digest:digest(model),model:subset,specification:specification(subset)};
}
