import fs from 'node:fs';
import path from 'node:path';
import {check,validate} from './model.mjs';
import {pretty,digest} from './format.mjs';

const key=x=>{check(typeof x==='string'&&/^[a-z0-9][a-z0-9-]{0,47}$/.test(x),'Use a short lowercase ID with hyphens.');return x};
const words=x=>{check(typeof x==='string'&&x.trim()&&x.length<=16000,'Expected nonempty text (up to 16000 characters).');return x.trim()};
const strings=x=>{check(Array.isArray(x)&&x.length>0&&x.length<=24,'Supply 1–24 items.');return x.map(words)};
const prefix=r=>'refs/studio/designs/'+digest(r.branch())+'/';
export const listDesigns=r=>r.git(['for-each-ref','--format=%(refname:strip=4)',prefix(r)]).split('\n').filter(Boolean);
export function design(r,id){
 const ref=prefix(r)+key(id),rev=r.git(['for-each-ref','--format=%(objectname)',ref]);
 check(rev,'Unknown decision on this branch.');return {...JSON.parse(r.git(['show',rev+':decision.json'])),rev};
}
export function event(r,action,id,p={},product=null){
 const lock=path.resolve(r.root,r.git(['rev-parse','--git-path','studio-design-'+digest([r.branch(),key(id)])+'.lock']));
 const fd=fs.openSync(lock,'wx');
 try{return writeEvent(r,action,id,p,product)}finally{fs.closeSync(fd);fs.unlinkSync(lock)}
}
function writeEvent(r,action,id,p,product){
 const ref=prefix(r)+key(id);let d,old;
 if(action==='create'){
  const model=r.read(),participants=strings(p.participants).map(key);
  check(new Set(participants).size===participants.length,'Duplicate participant.');
  let head=null;try{head=r.git(['rev-parse','HEAD'])}catch{}
  d={id,branch:r.branch(),title:words(p.title),brief:words(p.brief),scenarios:strings(p.scenarios),participants,baseDigest:digest(model),model,head,productCommit:product?.git(['rev-parse','HEAD'])||null,stage:'Independent proposals',proposals:[],reviews:[],feedback:[]};
 }else{
  d=design(r,id);old=d.rev;delete d.rev;
  if(p.rev)check(old===p.rev,'Decision changed. Refresh first.');
  const at=s=>check(d.stage===s,'Action unavailable during '+d.stage);
  const actor=()=>{check(d.participants.includes(p.author),'Unknown participant.');return p.author};
  check(!d.archivedAt||action==='restore','Restore the decision before editing.');
  if(action==='archive'){d.archivedAt=new Date().toISOString()}
  else if(action==='restore'){check(d.archivedAt,'Decision is already active.');delete d.archivedAt}
  else if(action==='submit'){
   at('Independent proposals');const author=actor();check(!d.proposals.some(x=>x.author===author),'Already submitted.');
   const outcomes=strings(p.outcomes);check(outcomes.length===d.scenarios.length,'One outcome per scenario required.');
   const affected=strings(p.affected);check(affected.every(id=>d.model.objects.some(o=>o.id===id)),'Unknown affected object.');
   d.proposals.push({author,name:words(p.name),outcomes,affected,rationale:words(p.rationale),assumption:words(p.assumption),test:words(p.test)});
  }else if(action==='reveal'){at('Independent proposals');check(d.proposals.length>=2,'Collect at least two independent proposals.');d.stage='Peer review'}
  else if(action==='review'){at('Peer review');const author=actor();check(d.proposals.some(x=>x.author===p.target)&&author!==p.target,'Choose a peer proposal.');d.reviews.push({author,target:p.target,text:words(p.text)})}
  else if(action==='choose'){at('Peer review');check(d.reviews.length,'Collect peer feedback first.');d.choice=words(p.text);d.stage='Trade-offs chosen'}
  else if(action==='synthesize'){check(['Trade-offs chosen','Final feedback'].includes(d.stage),'Record the trade-offs first.');validate(p.model);d.synthesis={text:words(p.text),model:p.model,revision:digest({text:p.text,model:p.model})};d.feedback=[];d.stage='Final feedback'}
  else if(action==='feedback'){at('Final feedback');check(p.revision===d.synthesis.revision,'Synthesis revision changed.');d.feedback.push({author:actor(),revision:p.revision,text:words(p.text)})}
  else if(action==='draft'){at('Final feedback');check(d.feedback.length,'Collect final feedback first.');check(digest(r.read())===d.baseDigest,'Working model changed. Reconcile in a new comparison.');
   const name=key(p.name);d.draftRef=r.saveProposal(name,d.baseDigest,d.synthesis.model);d.stage='Draft created';
  }else if(action==='use-draft'){at('Draft created');check(digest(r.revision(d.draftRef))===digest(d.synthesis.model),'The named draft changed. Review the updated proposal before applying it.');r.save(d.synthesis.model,d.baseDigest);d.stage='Working draft updated'}else throw Error('Unknown decision operation.');
 }
 if(action==='create'){const base=r.snapshot({'architecture.json':pretty(d.model)},'Pinned decision baseline',d.head);d.baseRef=base}
 const commit=r.snapshot({'decision.json':pretty(d)},action+' '+id,old||d.baseRef);
 r.git(['update-ref',ref,commit,old||'0'.repeat(commit.length)]);return {...d,rev:commit};
}
export function packet(d){return Object.fromEntries(['id','title','brief','scenarios','baseDigest','model','head','productCommit'].map(k=>[k,d[k]]))}
