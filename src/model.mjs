export const families = {
  Strategic: ['goal','requirement','capability'],
  Domain: ['concept','entity','value_object','actor'],
  Behavioural: ['use_case','workflow','state_machine','event'],
  Software: ['component','port','interface_contract'],
  AI: ['agent','contract','authority_constraint'],
  Governance: ['principle','invariant','policy','risk'],
  Decision: ['decision','alternative','rationale'],
  Implementation: ['data_specification','technology_binding']
};
export const layers = ['intent','domain','application','software','implementation'];
export const statuses = ['draft','proposed','accepted','superseded'];
const kinds = Object.values(families).flat();
const governing = [...families.Governance,'authority_constraint','decision'];
// Propagation describes where a change at an endpoint can affect another object.
export const relations = {
  depends_on: {propagate:'reverse'}, implements:{propagate:'reverse',to:['port','interface_contract','contract','requirement','principle']},
  governs:{propagate:'forward',from:governing}, constrains:{propagate:'forward',from:governing},
  references:{propagate:'reverse'}, realizes:{propagate:'reverse',to:['goal','capability','requirement','use_case']},
  produces:{propagate:'forward',from:['workflow','use_case','agent','component','state_machine']},
  consumes:{propagate:'reverse',from:['workflow','use_case','agent','component','state_machine']},
  supersedes:{propagate:'reverse'}
};
export const cleanProfile = {
  id:'clean-architecture',name:'Clean Architecture',rules:[{
    id:'rule.clean.dependencies',severity:'error',check:'dependency-direction',
    definition:'Domain objects keep their source dependencies inside the domain and intent layers.'
  }]
};
export function empty(name) {
  return {schemaVersion:1,name,objects:[],relationships:[],profiles:[],rules:[]};
}
export function check(value,message){if(!value)throw Error(message)}
export function validId(id){return typeof id==='string' && /^[a-z][a-z0-9._-]{0,100}$/.test(id)}
export function validate(model){
  check(model?.schemaVersion===1 && typeof model.name==='string' && model.name.trim(),'Expected a named version 1 model.');
  for(const key of ['objects','relationships','rules','profiles'])check(Array.isArray(model[key]),'Missing list: '+key);
  const ids=new Set();
  function identify(item){check(validId(item?.id),'Use a stable lowercase ID.');check(!ids.has(item.id),'Duplicate ID: '+item.id);ids.add(item.id)}
  const byId=new Map();
  for(const obj of model.objects){
    identify(obj);
    check(kinds.includes(obj.kind)&&layers.includes(obj.layer)&&statuses.includes(obj.status),'Invalid classification: '+obj.id);
    for(const key of ['name','definition'])check(typeof obj[key]==='string'&&obj[key].trim(),'Missing '+key+' for '+obj.id);
    check(Array.isArray(obj.tags)&&obj.tags.every(t=>typeof t==='string'),'Invalid tags.');
    check(obj.attributes && typeof obj.attributes==='object'&&!Array.isArray(obj.attributes),'Expected attributes.');
    byId.set(obj.id,obj);
  }
  for(const item of model.objects){
    const chain=new Set([item.id]);
    let cursor=item;
    while(cursor.parentId!==undefined){
      check(byId.has(cursor.parentId),'Unknown parent for '+cursor.id);
      check(!chain.has(cursor.parentId),'Hierarchy cycle at '+cursor.id);
      chain.add(cursor.parentId);
      cursor=byId.get(cursor.parentId);
    }
  }
  const signatures=new Set();
  for(const edge of model.relationships){
    identify(edge);
    const from=byId.get(edge.from),to=byId.get(edge.to),rule=Object.hasOwn(relations,edge.type)&&relations[edge.type];
    check(from&&to&&from!==to&&rule,'Invalid relationship: '+edge.id);
    check((!rule.from||rule.from.includes(from.kind))&&(!rule.to||rule.to.includes(to.kind)),'Incompatible endpoints: '+edge.id);
    const key=[edge.from,edge.type,edge.to].join('/');
    check(!signatures.has(key),'Duplicate relationship: '+key);signatures.add(key);
  }
  check(model.profiles.every(id=>id===cleanProfile.id)&&new Set(model.profiles).size===model.profiles.length,'Unknown or repeated profile.');
  for(const rule of model.rules){
    identify(rule);
    check(governing.includes(byId.get(rule.nodeId)?.kind),'Rule needs a governing object.');
    check(['human','dependency-direction','required-relationship'].includes(rule.check)&&['warning','error'].includes(rule.severity),'Invalid rule.');
    if(rule.check==='required-relationship'){
      check(kinds.includes(rule.subjectKind)&&kinds.includes(rule.peerKind)&&
        Object.hasOwn(relations,rule.relationship)&&['incoming','outgoing'].includes(rule.direction),'Invalid required relationship rule.');
    }
  }
  return model;
}
export function findings(model){
  validate(model);
  const checks=[...model.rules,...(model.profiles.includes(cleanProfile.id)?cleanProfile.rules:[])];
  const byId=new Map(model.objects.map(o=>[o.id,o]));
  return checks.flatMap(rule=>{
    if(rule.check==='human')return [{rule:rule.id,object:rule.nodeId,severity:'review',message:byId.get(rule.nodeId).definition}];
    if(rule.check==='required-relationship'){
      const incoming=rule.direction==='incoming';
      const covered=new Set(model.relationships.filter(e=>e.type===rule.relationship &&
        byId.get(incoming?e.from:e.to)?.kind===rule.peerKind).map(e=>incoming?e.to:e.from));
      return model.objects.filter(o=>o.kind===rule.subjectKind&&!covered.has(o.id)).map(o=>({
        object:o.id,rule:rule.id,severity:rule.severity,
        message:'Missing '+rule.direction+' “'+rule.relationship.replaceAll('_',' ')+'” relationship '+(incoming?'from':'to')+' type “'+rule.peerKind.replaceAll('_',' ')+'”.'
      }));
    }
    return model.relationships.filter(e=>e.type==='depends_on'&&byId.get(e.from).layer==='domain'&&['software','implementation'].includes(byId.get(e.to).layer))
      .map(e=>({rule:rule.id,object:e.from,severity:rule.severity,message:e.from+' depends on '+e.to}));
  });
}
export function impact(model,id){
  check(model.objects.some(o=>o.id===id),'Unknown object: '+id);
  const paths=new Map([[id,[]]]),queue=[id];
  for(const current of queue)for(const e of model.relationships){
    const forward=relations[e.type].propagate==='forward';
    const [start,end]=forward?[e.from,e.to]:[e.to,e.from];
    if(start===current&&!paths.has(end)){paths.set(end,[...paths.get(start),e.id]);queue.push(end)}
  }
  paths.delete(id);return Object.fromEntries(paths);
}
export function canonical(value){
  if(Array.isArray(value))return value.map(canonical);
  if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));
  return value;
}
export function diff(a,b){
  const changes=[];
  function compare(section,id,before,after){
    if(JSON.stringify(canonical(before))===JSON.stringify(canonical(after)))return;
    changes.push({section,id,action:before===undefined?'added':after===undefined?'removed':'changed',before,after});
  }
  for(const section of ['objects','relationships','rules']){
    const left=new Map(a[section].map(o=>[o.id,o])),right=new Map(b[section].map(o=>[o.id,o]));
    for(const id of new Set([...left.keys(),...right.keys()]))compare(section,id,left.get(id),right.get(id));
  }
  compare('project','profiles',[...a.profiles].sort(),[...b.profiles].sort());
  compare('project','name',a.name,b.name);return changes;
}
