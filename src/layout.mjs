import {digest,pretty} from './format.mjs';
import {check,families} from './model.mjs';
import {connections,geometry} from '../web/projection.js';

function refFor(repo){return 'refs/studio/canvas/'+digest(repo.branch())}
export function layouts(repo){
  const revision=repo.git(['for-each-ref','--format=%(objectname)',refFor(repo)]);
  return {revision,views:revision?JSON.parse(repo.git(['show',revision+':layout.json'])):{}};
}
export function place(repo,input){
  const {revision,views}=layouts(repo);
  check(revision===input.revision,'Canvas positions changed. Reload before arranging.');
  const model=repo.read(),ids=new Set(model.objects.map(o=>o.id));
  const {view,positions}=input;
  const [perspective,scope]=JSON.parse(view);
  check((perspective==='Overview'||Object.hasOwn(families,perspective))&&(!scope||ids.has(scope))&&JSON.stringify([perspective,scope])===view,'Unknown canvas view.');
  const saved=views[view]??={};
  for(const [id,point] of Object.entries(positions)){
    check(ids.has(id)&&[point.x,point.y].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=100000),'Invalid position or object.');
    saved[id]={x:point.x,y:point.y};
  }
  const commit=repo.snapshot({'layout.json':pretty(views)},'Arrange canvas',revision||undefined);
  repo.git(['update-ref',refFor(repo),commit,revision||'0'.repeat(commit.length)]);
  return {revision:commit,views};
}
export function inspectLayout(repo,perspective='Overview',scope=null){
  const model=repo.read(),{revision,views}=layouts(repo),view=JSON.stringify([perspective,scope]);
  const objects=model.objects.filter(o=>(perspective==='Overview'||families[perspective]?.includes(o.kind))&&(scope?o.parentId===scope:perspective!=='Overview'||!o.parentId));
  const edges=connections(model,objects);
  const {placed}=geometry(objects,edges,views[view]);
  const positions=Object.fromEntries(placed),overlaps=[];
  const containers=new Set(model.objects.map(o=>o.parentId));
  const bounds=Object.fromEntries(objects.map(o=>[o.id,{...positions[o.id],width:146,height:containers.has(o.id)?100:68}]));
  for(const [i,a] of objects.entries())for(const b of objects.slice(i+1)){
    const left=bounds[a.id],right=bounds[b.id];
    if(left.x<right.x+right.width&&right.x<left.x+left.width&&left.y<right.y+right.height&&right.y<left.y+left.height)overlaps.push([a.id,b.id]);
  }
  return {revision,view,positions,bounds,overlaps,connections:edges.map(({from,to})=>({from,to}))};
}
