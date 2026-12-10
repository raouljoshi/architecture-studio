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

export function geometry(objects,edges,saved={}){
  const byId=new Map(objects.map(o=>[o.id,o]));
  const columns=new Map(),placed=new Map();
  // Put sources ahead of consumers. Cyclic and disconnected objects still get a slot.
  function visit(o,level){if(columns.has(o.id))return;columns.set(o.id,Math.min(level,4));for(const edge of edges.filter(e=>e.from===o.id))visit(byId.get(edge.to),level+1)}
  objects.filter(o=>!edges.some(e=>e.to===o.id)).forEach(o=>visit(o,0));objects.forEach(o=>visit(o,0));
  const counts=new Map(),total=Math.max(...columns.values())+1;
  let width=Math.max(205,total*235-35),height=Math.max(300,Math.max(...[...new Set(columns.values())].map(c=>[...columns.values()].filter(v=>v===c).length))*125+60);
  for(const o of objects){
    const col=columns.get(o.id),index=counts.get(col)||0;counts.set(col,index+1);
    const inColumn=[...columns.values()].filter(v=>v===col).length;
    placed.set(o.id,{x:30+col*235,y:(height-inColumn*125)/2+index*125+26});
  }
  for(const [id,p] of placed){
    const point=saved[id]||p;placed.set(id,{...point});
    width=Math.max(width,point.x+176);height=Math.max(height,point.y+100);
  }
  return {width,height,placed};
}
