// Project each declared endpoint onto its closest visible ancestor.
export function connections(model,visible){
  const shown=new Set(visible.map(o=>o.id));
  const byId=new Map(model.objects.map(o=>[o.id,o]));
  const groups=new Map();
  function ancestor(id){
    while(id&&!shown.has(id))id=byId.get(id)?.parentId;
    return id;
  }
  for(const edge of model.relationships){
    const from=ancestor(edge.from),to=ancestor(edge.to);
    if(!from||!to||from===to)continue;
    const key=from+'/'+to;
    if(!groups.has(key))groups.set(key,{from,to,records:[]});
    groups.get(key).records.push(edge);
  }
  return [...groups.values()];
}
