import {connections,geometry} from './projection.js';
import {guide} from './guide.js';
const $ = selector => document.querySelector(selector);
const main=$('main'),dialog=$('#dialog');
let project='festival',state,mode='Canvas',perspective='Overview',selected=null,zoom=1,query='',generation=0,stale=false;
const positions=new Map();
const word=s=>s.replaceAll('_',' ');
const title=s=>word(s).replace(/^./,c=>c.toUpperCase());
const clone=()=>structuredClone(state.model);
function el(tag,text='',cls=''){const e=document.createElement(tag);e.className=cls;e.textContent=text;return e}
function onError(error){$('#notice').textContent=error.message}
let toastTimer;
function notify(message){
  const toast=$('#toast');
  clearTimeout(toastTimer);
  toast.textContent=message;
  if(message)toastTimer=setTimeout(()=>{toast.textContent=''},4000);
}
function button(text,action,cls=''){const b=el('button',text,cls);b.type='button';b.onclick=()=>Promise.resolve().then(action).catch(onError);return b}
function row(...nodes){const r=el('div','','row');r.append(...nodes);return r}
function optionSelect(items,value){
  const s=el('select');for(const entry of items){const [id,label]=Array.isArray(entry)?entry:[entry,title(entry)];s.add(new Option(label,id))}s.value=value;return s;
}
async function request(op,data){
  const response=await fetch('/api/'+project+'/'+op,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...data,branch:state.branch,digest:state.digest})}:{});
  const result=await response.json();if(!response.ok)throw Error(result.error||'Request failed.');return result;
}
async function refresh(message=''){
  const gen=++generation,loaded=await request('state');if(gen!==generation)return;
  state=loaded;stale=false;$('#notice').textContent='';notify(message);
  const picker=$('#projects');picker.replaceChildren(...state.projects.map(([id,label])=>new Option(label,id)),new Option('Create new project…','new-project'));picker.value=project;
  $('#branch').textContent=state.branch;$('#draft').textContent=state.approval?'Approved revision':'Working draft';
  if(!state.model.objects.some(o=>o.id===selected))selected=null;
  if(scope&&!object(scope))scope=null;
  await render();
}
async function save(model,message){
  await request('save',{model});if(dialog.open)dialog.close();await refresh(message);
}
function object(id){return state.model.objects.find(o=>o.id===id)}
function links(id){return state.model.relationships.filter(e=>e.from===id||e.to===id)}
let scope=null;
let comparison=null;
function children(id){return state.model.objects.filter(o=>o.parentId===id)}
function openScope(id){scope=id;perspective='Overview';query='';selected=null;zoom=1;render()}
function pick(id){
  const obj=object(id);if(!obj)return;
  if(!visible(obj)){scope=obj.parentId||null;query='';perspective='Overview'}
  selected=id;render();
  requestAnimationFrame(()=>main.querySelector('.node[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'}));
}
function visible(o){
  if(!o)return false;
  const matchesFamily=perspective==='Overview'||state.schema.families[perspective]?.includes(o.kind);
  if(query)return matchesFamily&&(o.name+' '+o.kind+' '+o.id).toLowerCase().includes(query.toLowerCase());
  if(scope)return matchesFamily&&o.parentId===scope;
  return matchesFamily&&(perspective!=='Overview'||!o.parentId);
}
function formDialog(heading,setup,commit,submitText='Save'){
  if(dialog.open)dialog.close();dialog.replaceChildren();
  const form=el('form');dialog.append(form);form.append(el('h2',heading));
  const fields={};
  function field(key,label,value,options){
    const wrapper=el('label',label);
    const input=Array.isArray(options)?optionSelect(options,value):el(options==='long'?'textarea':'input');
    input.value=value??'';wrapper.append(input);form.append(wrapper);fields[key]=input;return input;
  }
  setup(field,form);
  const error=el('div','','error');error.setAttribute('role','alert');
  const controls=row(button('Cancel',()=>dialog.close()),el('button',submitText,'primary'));
  form.append(error,controls);
  form.onsubmit=async ev=>{ev.preventDefault();const submit=controls.lastChild;submit.disabled=true;
    try{await commit(Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value.trim()])))}catch(e){error.textContent=e.message}finally{submit.disabled=false}};
  dialog.showModal();
}
function editObject(existing){
  formDialog(existing?'Edit object':'New object',(field,form)=>{
    form.classList.add('object-editor');
    field('name','Name',existing?.name).required=true;
    const kind=field('kind','Type',existing?.kind||'entity',Object.values(state.schema.families).flat());
    kind.replaceChildren();
    for(const [family,types] of Object.entries(state.schema.families)){
      const group=document.createElement('optgroup');group.label=family;
      for(const type of types)group.append(new Option(title(type),type));
      kind.append(group);
    }
    kind.value=existing?.kind||state.schema.families[perspective]?.[0]||'entity';
    const help=el('section','','type-guide');help.id='type-guide';help.setAttribute('aria-live','polite');
    kind.setAttribute('aria-describedby',help.id);
    function describe(){const [purpose,example]=guide[kind.value];help.replaceChildren(el('strong',title(kind.value)),el('p',purpose),el('small','Example'),el('p',example))}
    kind.onchange=describe;describe();form.append(help);
    field('layer','Layer',existing?.layer||'domain',state.schema.layers);
    field('definition','Definition',existing?.definition,'long').required=true;
    field('status','Status',existing?.status||'draft',state.schema.statuses);
    field('tags','Tags (comma separated)',existing?.tags.join(', '));
    field('attributes','Attributes (JSON)',JSON.stringify(existing?.attributes||{}),'long');
    field('id','Stable ID (generated if blank)',existing?.id).readOnly=!!existing;
    const parents=state.model.objects.filter(candidate=>{
      let cursor=candidate;
      while(cursor){if(existing && cursor.id===existing.id)return false;cursor=object(cursor.parentId)}
      return true;
    });
    field('parentId','Parent object',existing ? existing.parentId||'' : scope||'',[['','Overview'],...parents.map(p=>[p.id,p.name])]);
  },async values=>{
    const model=clone(),id=values.id||values.kind+'.'+values.name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
    const entry={...existing,...values,id,tags:values.tags.split(',').map(s=>s.trim()).filter(Boolean),attributes:JSON.parse(values.attributes)};
    if(!entry.parentId)delete entry.parentId;
    if(existing)model.objects[model.objects.findIndex(o=>o.id===id)]=entry;else model.objects.push(entry);
    await save(model,'Object saved.');pick(id);
  });
}
function editLink(existing){
  const options=state.model.objects.map(o=>[o.id,o.name]);
  if(options.length<2)throw Error('Add a second object to connect it.');
  formDialog(existing?'Edit relationship':'New relationship',field=>{
    field('from','From',existing?.from||selected||options[0][0],options);
    field('type','Relationship',existing?.type||'depends_on',Object.keys(state.schema.relations));
    field('to','To',existing?.to||options.find(v=>v[0]!==selected)?.[0],options);
  },async values=>{
    const model=clone(),id=existing?.id||'rel.'+crypto.randomUUID();
    const entry={...existing,id,...values};
    if(existing)model.relationships[model.relationships.findIndex(e=>e.id===id)]=entry;else model.relationships.push(entry);
    await save(model,'Relationship saved.');
  });
}
async function removeObject(o){
  if(!confirm('Remove '+o.name+' and its relationships and rules from the draft?'))return;
  const m=clone();m.objects=m.objects.filter(x=>x.id!==o.id);m.relationships=m.relationships.filter(e=>e.from!==o.id&&e.to!==o.id);m.rules=m.rules.filter(r=>r.nodeId!==o.id);
  for(const child of m.objects.filter(x=>x.parentId===o.id)){if(o.parentId)child.parentId=o.parentId;else delete child.parentId}
  await save(m,'Object removed.');
}
let productRevision='';
function inspectSubject(id){
  const governing=state.model.rules.find(rule=>rule.id===id)?.nodeId;
  mode='Canvas';pick(governing||id);
}
function showFindings(panel,issues,names=null){
  for(const finding of issues){
    const line=el('div','','finding');
    line.append(el('strong',title(finding.severity)),names?el('span',names[finding.object]||finding.object):button(object(finding.object)?.name||finding.object,()=>inspectSubject(finding.object)),
      el('p',finding.message),el('small',finding.rule));
    panel.append(line);
  }
}
async function evidencePanel(panel,subject,architecture=''){
  const params=new URLSearchParams({architecture,product:productRevision});
  const data=await request('evidence?'+params);
  if(!panel.isConnected)return;
  const attached=new Set([subject,...state.model.rules.filter(r=>r.nodeId===subject).map(r=>r.id)]);
  const records=data.records.filter(r=>!subject||attached.has(r.subject));
  if(!records.length){if(!subject)panel.append(el('p','No product evidence recorded.','muted'));return []}
  if(!panel.querySelector('h2'))panel.append(el('h3','Product evidence'));
  if(!subject){
    const choices=data.available.map(hash=>[hash,hash.slice(0,10)+(hash===data.head?' · current HEAD':' · recorded revision')]);
    if(choices.length){
      const label=el('label','Compare product revision'),select=optionSelect(choices,data.target);
      select.onchange=()=>{productRevision=select.value===data.head?'':select.value;render().catch(onError)};
      label.append(select);panel.append(label);
    }
  }
  for(const r of records){
    const entry=el('div','','receipt');
    entry.append(el('strong',r.checkName),el('p',title(r.result)+' at '+r.productCommit.slice(0,10)+' · '+(r.current?'Matches selected revisions':r.reasons.join(' · '))));
    if(subject && data.target)entry.append(el('small','Compared with product '+data.target.slice(0,10)));
    entry.append(el('p',r.product+' · '+r.baseline+' @ '+r.architectureCommit.slice(0,10),'muted'));
    if(!architecture && !subject && (object(r.subject)||state.model.rules.some(rule=>rule.id===r.subject)))entry.append(button(object(r.subject)?.name||r.subject,()=>inspectSubject(r.subject)));
    if(!r.reasons.includes('Product unlinked'))entry.append(button(r.artifact,async()=>{
      const result=await request('artifact?id='+r.previewId);
      dialog.replaceChildren(el('h2',r.artifact),el('pre',result.text),button('Close',()=>dialog.close()));dialog.showModal();
    }));
    panel.append(entry);
  }
  return records;
}
function inspectorFrame(){
  const pane=el('article','','inspector');
  const handle=el('div','','resize-handle');handle.tabIndex=0;
  handle.setAttribute('role','separator');handle.setAttribute('aria-label','Inspector width');handle.setAttribute('aria-orientation','vertical');
  function resize(value){
    const max=Math.min(720,Math.floor(innerWidth*.52)),width=Math.max(270,Math.min(max,value));
    document.documentElement.style.setProperty('--inspector-width',width+'px');
    handle.setAttribute('aria-valuenow',width);handle.setAttribute('aria-valuemin',270);handle.setAttribute('aria-valuemax',max);
    localStorage.setItem('studio.inspectorWidth',width);
  }
  handle.onpointerdown=e=>{handle.setPointerCapture(e.pointerId)};
  handle.onpointermove=e=>{if(handle.hasPointerCapture(e.pointerId))resize(innerWidth-e.clientX)};
  handle.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();resize(pane.offsetWidth+(e.key==='ArrowLeft'?24:-24))}};
  if(innerWidth>850)resize(Number(localStorage.getItem('studio.inspectorWidth'))||360);
  pane.append(handle);
  const body=el('div','','inspector-body');pane.append(body);
  return {pane,body};
}
function inspector(o){
  const {pane,body}=inspectorFrame();
  const top=row(el('span',title(o.kind),'chip'),button('Close',()=>{selected=null;render()}));top.classList.add('paneltop');
  body.append(top,el('h2',o.name),el('p',o.definition),button('Edit object',()=>editObject(o)));
  function section(name){const box=el('section');box.append(el('h3',name));body.append(box);return box}
  const facts=section('Properties'),dl=el('dl');
  const properties=[['Status',title(o.status)],['Layer',title(o.layer)],['ID',o.id],['Parent',object(o.parentId)?.name||'Overview']];
  if(o.tags.length)properties.push(['Tags',o.tags.join(', ')]);
  for(const [k,v] of Object.entries(o.attributes))properties.push([k,typeof v==='string'?v:JSON.stringify(v)]);
  for(const [k,v] of properties)dl.append(el('dt',k),el('dd',v));
  facts.append(dl);
  const issues=state.findings.filter(f=>f.object===o.id||state.model.rules.find(r=>r.id===f.rule)?.nodeId===o.id);
  if(issues.length)showFindings(section('Rule findings'),issues);
  const evidence=el('div');body.append(evidence);evidencePanel(evidence,o.id).catch(onError);
  const parts=children(o.id);
  if(parts.length)section('Contents').append(button('Open subview · '+parts.length+' objects',()=>openScope(o.id)));
  const connections=section('Relationships');
  for(const edge of links(o.id)){
    const outgoing=edge.from===o.id,peer=object(outgoing?edge.to:edge.from);
    const line=el('div','','relation-row');
    const peerLink=button(peer.name,()=>pick(peer.id),'peer');
    peerLink.prepend(el('small',(outgoing?'Outgoing · ':'Incoming · ')+word(edge.type)));
    const edit=button('Edit',()=>editLink(edge));edit.setAttribute('aria-label','Edit relationship with '+peer.name);
    const remove=button('Remove',async()=>{const m=clone();m.relationships=m.relationships.filter(e=>e.id!==edge.id);await save(m,'Relationship removed.')});
    remove.setAttribute('aria-label','Remove relationship with '+peer.name);
    line.append(peerLink,edit,remove);connections.append(line);
  }
  connections.append(button('Add relationship',()=>editLink()));
  const downstream=section('Downstream impact');
  request('impact?id='+encodeURIComponent(o.id)).then(paths=>{
    if(!pane.isConnected)return;
    for(const [id,path] of Object.entries(paths)){
      const b=button(object(id).name,()=>pick(id),'connection');
      const route=path.map(edgeId=>state.model.relationships.find(e=>e.id===edgeId)).filter(Boolean);
      b.append(el('small',route.map(e=>object(e.from).name+' '+word(e.type)+' '+object(e.to).name).join(' · ')));downstream.append(b);
    }
    if(!Object.keys(paths).length)downstream.append(el('p','No declared downstream impact.','muted'));
  }).catch(onError);
  body.append(button('Remove object',()=>removeObject(o),'quiet'));
  return pane;
}
function svg(tag,attrs){const node=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v]of Object.entries(attrs))node.setAttribute(k,v);return node}
function inspectConnection(group){
  dialog.replaceChildren();
  const heading=el('h2',object(group.from).name+' → '+object(group.to).name);
  dialog.append(heading);
  for(const edge of group.records){
    const line=el('div','','source-edge');
    function endpoint(id){return button(object(id).name,()=>{dialog.close();pick(id)})}
    line.append(endpoint(edge.from),el('small',word(edge.type)),endpoint(edge.to));dialog.append(line);
  }
  dialog.append(button('Close',()=>dialog.close()));dialog.showModal();
}
function graph(view,objects,edges){
  const drawing=el('div','','drawing'),paper=svg('svg',{'aria-hidden':'true'});
  const defs=svg('defs',{}),marker=svg('marker',{id:'arrow',viewBox:'0 0 10 10',refX:9,refY:5,markerWidth:7,markerHeight:7,orient:'auto'});
  marker.append(svg('path',{d:'M0 0 L10 5 L0 10 z',fill:'#8897ad'}));defs.append(marker);paper.append(defs);drawing.append(paper);
  const layoutView=JSON.stringify([perspective,scope]);
  const {width,height,placed}=geometry(objects,edges,state.layout.views[layoutView]);
  const fit=Math.min(1,Math.max(.5,(view.clientWidth-16)/width));
  const scale=zoom*fit;
  const wrap=el('div','','graph-wrap');drawing.style.width=width+'px';drawing.style.height=height+'px';paper.setAttribute('width',width);paper.setAttribute('height',height);
  drawing.style.transform='scale('+scale+')';drawing.style.transformOrigin='0 0';wrap.style.width=width*scale+'px';wrap.style.height=height*scale+'px';wrap.append(drawing);const space=el('div','','pan-space');space.style.padding=view.clientHeight/2+'px '+view.clientWidth/2+'px';space.append(wrap);view.append(space);
  function redraw(){
    paper.replaceChildren(defs);drawing.querySelectorAll('.edge-label').forEach(label=>label.remove());
  const labelPositions=[];
  for(const edge of edges){
    const a=placed.get(edge.from),b=placed.get(edge.to),forward=b.x>a.x;
    const offset=edges.some(other=>other.from===edge.to&&other.to===edge.from)?(forward?-16:16):0;
    const x1=a.x+(forward?146:0),x2=b.x+(forward?0:146),y1=a.y+34+offset,y2=b.y+34+offset,middle=(x1+x2)/2;
    const d=a.x===b.x?'M'+a.x+' '+y1+' C 4 '+y1+' 4 '+y2+' '+b.x+' '+y2:'M'+x1+' '+y1+' C '+middle+' '+y1+' '+middle+' '+y2+' '+x2+' '+y2;
    paper.append(svg('path',{d,fill:'none',stroke:'#8897ad','stroke-width':1.5,'marker-end':'url(#arrow)'}));
    const label=button(edge.records.length===1?word(edge.records[0].type):edge.records.length+' links',()=>inspectConnection(edge),'edge-label');
    label.setAttribute('aria-label','Inspect connections from '+object(edge.from).name+' to '+object(edge.to).name);
    const x=a.x===b.x?28:middle;
    let y=(y1+y2)/2;
    while(labelPositions.some(p=>Math.abs(p.x-x)<74&&Math.abs(p.y-y)<23))y+=24;
    labelPositions.push({x,y});label.style.left=x+'px';label.style.top=y+'px';drawing.append(label);
  }
  }
  redraw();
  for(const o of objects){
    const card=el('div','','object-card');
    const b=button('',()=>pick(o.id),'node');b.setAttribute('aria-pressed',String(o.id===selected));b.append(el('small',title(o.kind),'type'),el('strong',o.name));card.append(b);
    const n=children(o.id).length;
    if(n){const enter=button(n+' inside　›',()=>openScope(o.id),'enter-node');enter.setAttribute('aria-label','Explore '+o.name+' contents');card.append(enter)}
    const pos=placed.get(o.id);card.style.left=pos.x+'px';card.style.top=pos.y+'px';drawing.append(card);
    let drag=null,suppress=false;
    card.onpointerdown=e=>{
      if(e.button!==0||e.target.closest('.enter-node'))return;
      drag={x:e.clientX,y:e.clientY,start:{...pos},pointer:e.pointerId};
      suppress=false;
    };
    card.onpointermove=e=>{
      if(!drag||e.pointerId!==drag.pointer)return;
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
      if(!suppress&&Math.hypot(dx,dy)<4)return;
      suppress=true;card.setPointerCapture(e.pointerId);
      pos.x=Math.max(0,Math.min(100000,Math.round(drag.start.x+dx/scale)));
      pos.y=Math.max(0,Math.min(100000,Math.round(drag.start.y+dy/scale)));
      card.style.left=pos.x+'px';card.style.top=pos.y+'px';redraw();
    };
    card.onpointerleave=()=>{if(!suppress)drag=null};
    card.onpointercancel=()=>{if(drag){Object.assign(pos,drag.start);drag=null;render()}};
    card.addEventListener('click',e=>{if(suppress){e.stopImmediatePropagation();suppress=false}},true);
    card.onpointerup=async e=>{
      if(!drag)return;
      drag=null;if(!suppress)return;
      try{
        const owner=state;
        const saved=await request('layout',{view:layoutView,revision:owner.layout.revision,positions:{[o.id]:pos}});
        if(state===owner){state.layout=saved;await render()}
      }catch(error){await refresh();onError(error)}
    };


  }
}
function configureRail(rail,label){
  const divider=el('div','','rail-divider');
  divider.tabIndex=0;divider.setAttribute('role','separator');divider.setAttribute('aria-label',label);
  divider.setAttribute('aria-orientation','vertical');
  function setRailWidth(value){
    const max=Math.min(380,Math.floor(innerWidth*.30)),width=Math.max(112,Math.min(max,value));
    document.documentElement.style.setProperty('--rail-width',width+'px');
    divider.setAttribute('aria-valuenow',width);divider.setAttribute('aria-valuemin',112);divider.setAttribute('aria-valuemax',max);
    localStorage.setItem('studio.railWidth',width);
  }
  divider.onpointerdown=e=>divider.setPointerCapture(e.pointerId);
  divider.onpointermove=e=>{if(divider.hasPointerCapture(e.pointerId))setRailWidth(e.clientX-rail.getBoundingClientRect().left)};
  divider.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();setRailWidth(rail.offsetWidth+(e.key==='ArrowRight'?16:-16))}};
  if(innerWidth>560)setRailWidth(Number(localStorage.getItem('studio.railWidth'))||154);
  rail.append(divider);
}
function canvas(){
  const o=object(selected),layout=el('div','','layout'+(o?' inspecting':'')),rail=el('aside');
  configureRail(rail,'Perspective pane width');
  rail.append(el('p','Perspectives','rail-label'));
  for(const name of ['Overview',...Object.keys(state.schema.families)]){
    const b=button(name,()=>{scope=null;perspective=name;query='';selected=null;render()},'rail-button');
    b.setAttribute('aria-pressed',String(name===perspective));rail.append(b);
  }
  const stage=el('section','','stage'),bar=el('div','','toolbar'),search=el('input','','short');
  search.type='search';search.placeholder='Find object';search.setAttribute('aria-label','Find object');search.value=query;
  const pathbar=el('div','','pathbar');
  if(scope){
    const chain=[];let current=object(scope);
    while(current){chain.unshift(current);current=object(current.parentId)}
    pathbar.append(button('Overview',()=>openScope(null)));
    for(const ancestor of chain)pathbar.append(el('span','/'),button(ancestor.name,()=>openScope(ancestor.id)));
  }
  const view=el('div','','view'),footer=el('div','','footer'),count=el('span','','count');
  function paint(){
    const objects=state.model.objects.filter(visible);view.replaceChildren();
    const groups=connections(state.model,objects);
    count.textContent=objects.length+' objects · '+groups.length+' connections';
    if(objects.length){graph(view,objects,groups);return}
    const empty=el('div','','empty');empty.append(el('h2',state.model.objects.length?'No matching objects':'Start your architecture'));
    empty.append(button(state.model.objects.length?'Show all objects':'Create first object',()=>{if(!state.model.objects.length)return editObject();scope=null;perspective='Overview';query='';render()},'primary'));view.append(empty);
  }
  search.oninput=()=>{query=search.value;paint()};
  bar.append(el('h1',scope?object(scope)?.name||'Overview':perspective==='Overview'?state.model.name:perspective),row(search,button('+ Object',()=>editObject(),'primary')));
  const zoomLabel=el('span',Math.round(zoom*100)+'%','muted');
  function scale(factor,clientX,clientY){
    const old=view.querySelector('.drawing');if(!old)return;
    const rect=old.getBoundingClientRect(),bounds=view.getBoundingClientRect();
    const x=clientX??bounds.left+bounds.width/2,y=clientY??bounds.top+bounds.height/2;
    const fx=(x-rect.left)/rect.width,fy=(y-rect.top)/rect.height;
    zoom=Math.max(.35,Math.min(3,zoom*factor));zoomLabel.textContent=Math.round(zoom*100)+'%';paint();
    const next=view.querySelector('.drawing').getBoundingClientRect();
    view.scrollBy(next.left+fx*next.width-x,next.top+fy*next.height-y);
  }
  function fit(){
    zoom=1;paint();
    const drawing=view.querySelector('.drawing');if(!drawing)return;
    const rect=drawing.getBoundingClientRect();
    zoom=Math.max(.1,Math.min(1,(view.clientHeight-32)/rect.height,(view.clientWidth-32)/rect.width));
    zoomLabel.textContent=Math.round(zoom*100)+'%';paint();center();
  }
  function center(){view.scrollTo((view.scrollWidth-view.clientWidth)/2,(view.scrollHeight-view.clientHeight)/2)}
  view.tabIndex=0;view.setAttribute('aria-label','Architecture canvas');view.title='Drag to pan · Scroll or pinch to zoom · Shift-scroll to pan';
  view.addEventListener('wheel',event=>{
    event.preventDefault();
    const unit=event.deltaMode===1?16:event.deltaMode===2?view.clientHeight:1;
    if(event.shiftKey){view.scrollBy((event.deltaX||event.deltaY)*unit,0);return}
    scale(Math.exp(-Math.max(-120,Math.min(120,event.deltaY*unit))*.004),event.clientX,event.clientY);
  },{passive:false});
  view.onkeydown=event=>{
    if(event.target!==view)return;
    const offsets={ArrowLeft:[-64,0],ArrowRight:[64,0],ArrowUp:[0,-64],ArrowDown:[0,64]};
    if(offsets[event.key]){event.preventDefault();view.scrollBy(...offsets[event.key])}
    if(event.key==='+'||event.key==='='||event.key==='-'){event.preventDefault();scale(event.key==='-'?1/1.2:1.2)}
  };
  const zoomOut=button('−',()=>scale(1/1.2)),zoomIn=button('+',()=>scale(1.2));
  zoomOut.setAttribute('aria-label','Zoom out');zoomIn.setAttribute('aria-label','Zoom in');
  footer.append(count,row(zoomOut,zoomLabel,zoomIn,button('Fit',fit)));
  stage.append(bar);if(pathbar.childElementCount)stage.append(pathbar);stage.append(view,footer);layout.append(rail,stage);if(o)layout.append(inspector(o));main.append(layout);paint();
  const locationKey=[project,perspective,scope,query].join('/');
  const loc=positions.get(locationKey);if(loc){view.scrollLeft=loc[0];view.scrollTop=loc[1]}else center()
  view.onscroll=()=>positions.set(locationKey,[view.scrollLeft,view.scrollTop]);
  let drag;
  view.onpointerdown=event=>{
    if(event.target.closest('button')||event.pointerType==='touch'||![0,1].includes(event.button))return;
    event.preventDefault();view.classList.add('panning');
    drag={x:event.clientX,y:event.clientY,left:view.scrollLeft,top:view.scrollTop};
    view.setPointerCapture(event.pointerId);
  };
  view.onpointermove=event=>{if(drag)view.scrollTo(drag.left+drag.x-event.clientX,drag.top+drag.y-event.clientY)};
  view.onpointerup=view.onpointercancel=()=>{drag=null;view.classList.remove('panning')};
}
function sheet(heading){const s=el('article','','sheet');s.append(el('h1',heading));main.append(s);return s}
function rules(s){
  const details=el('details');details.append(el('summary','Constitution & profiles'));
  const check=el('input');check.type='checkbox';check.checked=state.model.profiles.includes('clean-architecture');
  const label=el('label','','check');label.append(check,'Clean Architecture');details.append(label);
  check.onchange=async()=>{const m=clone();m.profiles=check.checked?['clean-architecture']:[];try{await save(m,'Profile updated.')}catch(e){check.checked=!check.checked;onError(e)}};
  for(const rule of state.model.rules)details.append(row(el('span',rule.id+' · '+rule.check),button('Remove',async()=>{const m=clone();m.rules=m.rules.filter(r=>r.id!==rule.id);await save(m,'Rule removed.')})));
  details.append(button('Add rule',()=>{
    const options=state.model.objects.filter(o=>['principle','invariant','policy','risk','authority_constraint','decision'].includes(o.kind)).map(o=>[o.id,o.name]);
    if(!options.length)throw Error('Create a governing object such as a policy first.');
    formDialog('Constitutional rule',f=>{
      f('nodeId','Governing object',options[0][0],options);
      const kind=f('check','Check','required-relationship',['required-relationship','human','dependency-direction']);
      const types=Object.values(state.schema.families).flat();
      const fields=[f('subjectKind','Every object of type','agent',types),f('direction','Requires direction','incoming',['incoming','outgoing']),
        f('relationship','Relationship','constrains',Object.keys(state.schema.relations)),f('peerKind','With an object of type','authority_constraint',types)];
      kind.onchange=()=>fields.forEach(input=>input.parentElement.hidden=kind.value!=='required-relationship');
      f('severity','Severity','error',['warning','error']);
    },
      async values=>{if(values.check!=='required-relationship')for(const key of ['subjectKind','direction','relationship','peerKind'])delete values[key];const m=clone();m.rules.push({id:'rule.'+crypto.randomUUID(),...values});await save(m,'Rule saved.')});
  }));s.append(details);
}
const startParams=new URLSearchParams(location.search);
const decisionTabs=['Overview','Designs','Feedback','Draft'];
let decisionId=startParams.get('decision')||'',reviewTab=startParams.get('view')||'Overview',cell=[0,0];
let showArchived=false,showProposalInspector=innerWidth>=1000;
project=startParams.get('project')||project;
if(decisionId||startParams.get('workspace')==='review')mode='Review';
function reviewLocation(){
  const params=new URLSearchParams({project,workspace:'review'});
  if(decisionId){params.set('decision',decisionId);params.set('view',reviewTab)}
  history.replaceState(null,'','?'+params);
}
function openDecision(id,tab='Overview'){
  decisionId=id;reviewTab=tab;productRevision='';cell=[0,0];reviewLocation();return render();
}
function newDecision(){
  formDialog('New decision',f=>{
    f('id','Decision ID').required=true;
    f('title','Decision question').required=true;
    f('brief','Shared brief','','long').required=true;
    f('scenarios','Scenarios · one per line','','long').required=true;
    f('participants','Participant IDs · one per line','','long').required=true;
  },async v=>{
    const lines=value=>value.split('\n').map(line=>line.trim()).filter(Boolean);
    await request('design-event',{...v,action:'create',scenarios:lines(v.scenarios),participants:lines(v.participants)});
    dialog.close();await openDecision(v.id);
  },'Create decision');
}
async function review(){
  const shell=el('div','','review-shell'),rail=el('aside','','review-nav'),s=el('article','','review-workspace');
  configureRail(rail,'Review pane width');
  rail.setAttribute('role','navigation');rail.setAttribute('aria-label','Review workspace');shell.append(rail,s);main.append(shell);
  function item(label,id,detail=''){
    const b=button(label,()=>id?openDecision(id):openWorkingCopy(),'rail-button review-item');
    if(detail)b.append(el('small',detail));
    b.setAttribute('aria-pressed',String(decisionId===id));
    if(decisionId===id)b.setAttribute('aria-current','page');
    return b;
  }
  rail.append(el('p','Review','rail-label'),item('Working copy',''),el('p','Design decisions','rail-label review-rail-group'));
  const toolbar=el('div','','toolbar review-toolbar');
  toolbar.append(el('h1','Review'),button('+ Decision',newDecision,'primary'));
  shell.append(toolbar);
  s.append(el('p','Loading review…','muted'));
  const decisions=await request('designs?summaries');if(!shell.isConnected)return;
  for(const entry of decisions.filter(d=>!d.archivedAt))rail.append(item(entry.title,entry.id,entry.stage));
  const archived=decisions.filter(d=>d.archivedAt);
  if(archived.length){
    const b=button(showArchived?'Hide archived':'Show archived ('+archived.length+')',()=>{showArchived=!showArchived;return render()},'review-item');
    b.setAttribute('aria-expanded',String(showArchived||archived.some(d=>d.id===decisionId)));rail.append(b);
    if(showArchived||archived.some(d=>d.id===decisionId))for(const entry of archived)rail.append(item(entry.title,entry.id,'Archived'));
  }
  s.replaceChildren();
  if(!decisionId)return workingReview(s);
  const d=await request('design?id='+encodeURIComponent(decisionId));if(!s.isConnected)return;
  if(!decisionTabs.includes(reviewTab))reviewTab='Overview';
  reviewLocation();
  const change=async(action,extra={})=>{
    await request('design-event',{action,id:d.id,rev:d.rev,...extra});
    return render();
  };
  const actions=row(button('Refresh',()=>render()),button(d.archivedAt?'Restore decision':'Archive decision',()=>{
    if(d.archivedAt)return change('restore');
    formDialog('Archive decision',(f,form)=>form.append(el('p','Move this decision to the archived list. Its brief, reviews and draft will be available there.')),async()=>{
      await request('design-event',{action:'archive',id:d.id,rev:d.rev});
      dialog.close();showArchived=true;await openDecision('');
    },'Archive decision');
  }));
  const header=el('div','','review-heading');
  const label=el('div');
  label.append(el('h1',d.title),el('p',d.archivedAt?'Archived · '+d.stage:d.stage,'muted'));
  const copyId=button('Copy ID',async()=>{await navigator.clipboard.writeText(d.id);notify('Decision ID copied.')});
  const identity=row(el('span','Decision ID'),el('code',d.id),copyId);
  identity.classList.add('decision-identity');label.append(identity);
  header.append(label,actions);s.append(header);
  if(!d.archivedAt&&d.stage==='Independent proposals'){
    const b=button('Open peer review',()=>change('reveal'),'primary');b.disabled=d.proposals.length<2;
    actions.prepend(b);
  }
  if(!d.archivedAt&&d.stage==='Peer review'){
    const b=button('Save trade-offs',()=>formDialog('Save trade-offs',f=>{f('text','Your direction','','long').required=true},async v=>{
      await request('design-event',{action:'choose',id:d.id,rev:d.rev,...v});
      dialog.close();await render();
    },'Save trade-offs'),'primary');
    b.disabled=!d.reviews.length;actions.prepend(b);
  }
  if(d.draftRef&&reviewTab!=='Draft')actions.prepend(button('Inspect draft',()=>switchTab('Draft'),'primary'));
  const nav=el('div','','review-tabs');nav.setAttribute('role','navigation');nav.setAttribute('aria-label','Decision views');
  function switchTab(tab){reviewTab=tab;reviewLocation();return render()}
  for(const tab of decisionTabs){
    const b=button(tab,()=>switchTab(tab));
    if(tab===reviewTab)b.setAttribute('aria-current','page');
    nav.append(b);
  }
  s.append(nav);
  if(reviewTab==='Designs')return proposalsView(s,d);
  if(reviewTab==='Draft'){
    if(d.draftRef){
      s.append(el('h2','Named draft'),el('p',d.draftRef.replace('refs/heads/',''),'muted'));
      draftActions(s,d);
      return revisionContent(s,d.baseRef,d.draftRef,true);
    }
    s.append(el('p','A named draft will appear here after the synthesis and final feedback.'));return;
  }
  if(reviewTab==='Feedback')return feedbackView(s,d);
  const overview=el('div','','review-overview');s.append(overview);
  if(d.choice)overview.append(el('h2','Your trade-offs'),decisionText(d.choice));
  if(d.synthesis)overview.append(el('h2','Consolidated design'),decisionText(d.synthesis.text));
  overview.append(el('h2','Original brief'),decisionText(d.brief),el('p',d.proposals.length+' of '+d.participants.length+' proposals received · '+d.reviews.length+' peer reviews · '+d.feedback.length+' final responses','muted'));
}

// Render the small Markdown subset used in proposals with text nodes only.
function decisionText(value){
  const block=el('div','','decision-text');
  function inline(parent,line){
    for(const segment of line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)){
      if(segment.startsWith('**')&&segment.endsWith('**'))parent.append(el('strong',segment.slice(2,-2)));
      else if(segment.startsWith('`')&&segment.endsWith('`'))parent.append(el('code',segment.slice(1,-1)));
      else parent.append(document.createTextNode(segment));
    }
  }
  let list,code,paragraph=[];
  const flush=()=>{if(paragraph.length){const p=el('p');inline(p,paragraph.join(' '));block.append(p);paragraph=[]}};
  const text=value.replace(/(^|[.!?] )((?:Strength|Objection|Concrete scenario|What would change my view|Recommendation):)\s+/gi,(_,prefix,label)=>prefix.trimEnd()+'\n\n**'+label+'** ');
  for(const line of text.split(/\r?\n/)){
    if(/^\s*```/.test(line)){
      flush();list=null;
      if(code)code=null;
      else{code=el('pre');block.append(code)}
      continue;
    }
    if(code){code.textContent+=line+'\n';continue}
    const item=/^\s*(?:(\d+)[.)]|[-*+])\s+(.+)$/.exec(line);
    if(item){
      flush();
      const tag=item[1]?'OL':'UL';
      if(list?.tagName!==tag){list=el(tag);block.append(list)}
      const li=el('li');inline(li,item[2]);list.append(li);continue;
    }
    list=null;
    const heading=/^\s*#{1,6}\s+(.+)$/.exec(line);
    if(heading){flush();const h=el('h4');inline(h,heading[1]);block.append(h)}
    else if(line.trim())paragraph.push(line.trim());
    else flush();
  }
  flush();return block;
}
function feedbackView(s,d){
  s.append(el('h2','Peer reviews'));
  if(!d.reviews.length)s.append(el('p','No peer reviews submitted.','muted'));
  else{
    const grid=el('div','','peer-grid');
    for(const proposal of d.proposals){
      const group=el('section','','peer-group');
      group.append(el('h3',proposal.name));
      const reviews=d.reviews.filter(r=>r.target===proposal.author);
      if(!reviews.length)group.append(el('p','No reviews submitted.','muted'));
      for(const entry of reviews){
        const item=el('details','','peer-review');
        item.append(el('summary',entry.author),decisionText(entry.text));
        group.append(item);
      }
      grid.append(group);
    }
    s.append(grid);
  }
  s.append(el('h2','Final feedback'));
  if(!d.feedback.length)s.append(el('p','No final feedback submitted.','muted'));
  for(const entry of d.feedback){
    const note=el('section','','review-note');
    note.append(el('h3',entry.author),decisionText(entry.text));s.append(note);
  }
}
async function proposalsView(s,d){
 if(!d.proposals.length){s.append(el('p','Waiting for independent proposals.'));return}
 const evidence=await request('evidence?'+new URLSearchParams({architecture:d.baseRef}));if(!s.isConnected)return;
 const shell=s.closest('.review-shell'),grid=el('div','','design-grid');
 const {pane:side,body}=inspectorFrame();
 side.classList.add('review-inspector');
 const close=()=>{showProposalInspector=false;syncInspector();grid.querySelector('[aria-pressed=true]')?.focus()};
 const table=el('table'),h=el('tr');h.append(el('th','Scenario'),...d.proposals.map(p=>el('th',p.name)));table.append(h);
 function inspect(i,j){cell=[i,j];const p=d.proposals[j];body.replaceChildren(row(el('span','Proposal','chip'),button('Close',close)),el('h2',p.name),el('small','Submitted by '+p.author));
 body.firstChild.classList.add('paneltop');
 for(const [k,v] of [['Scenario',d.scenarios[i]],['Outcome',p.outcomes[i]],['Reasoning',p.rationale],['Assumption',p.assumption],['Proposed test',p.test],['Affected objects',p.affected.join(', ')]])body.append(el('h3',k),decisionText(v));
 body.append(el('h3','Peer observations'));
 const reviews=d.reviews.filter(r=>r.target===p.author);
 if(!reviews.length)body.append(el('p','None submitted.'));
 for(const r of reviews)body.append(el('strong',r.author),decisionText(r.text));
 body.append(el('h3','Product evidence'));
 const receipts=evidence.records.filter(r=>p.affected.includes(r.subject));
 for(const r of receipts){body.append(el('p',r.checkName+' · '+r.result+' at '+r.productCommit.slice(0,10)+' · '+(r.reasons.join(' · ')||'Matches current revisions')),el('small',r.artifact))}
 if(!receipts.length)body.append(el('p','No recorded checks for these objects.'));
 table.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.cell===i+','+j)))}
 d.scenarios.forEach((v,i)=>{const tr=el('tr');tr.append(el('th',v));d.proposals.forEach((p,j)=>{const td=el('td'),b=button(p.outcomes[i],()=>inspect(i,j));b.dataset.cell=i+','+j;if(p.outcomes[i].length>180)b.title='Select to read the full outcome in the inspector';td.append(b);tr.append(td)});table.append(tr)});
 const toggle=button('',()=>{showProposalInspector=!showProposalInspector;syncInspector()});
 function syncInspector(){
   side.hidden=!showProposalInspector;
   shell.classList.toggle('review-inspecting',showProposalInspector);
   toggle.textContent=showProposalInspector?'Hide inspector':'Show inspector';
   toggle.setAttribute('aria-expanded',String(showProposalInspector));
 }
 table.addEventListener('click',event=>{if(event.target.closest('button')){showProposalInspector=true;syncInspector();if(innerWidth<=850)side.scrollIntoView({block:'start'})}});
 grid.append(table);s.append(toggle,grid);shell.append(side);syncInspector();inspect(Math.min(cell[0],d.scenarios.length-1),Math.min(cell[1],d.proposals.length-1));
}
function openWorkingCopy(from){
  comparison=from?{from,to:''}:null;
  mode='Review';return openDecision('');
}
function draftActions(s,d){
  if(d.stage==='Working draft updated'){
    s.append(button('Review working copy',()=>openWorkingCopy(d.baseRef),'primary'));
  }else if(!d.archivedAt&&state.digest===d.baseDigest){
    s.append(button('Use as working copy',()=>formDialog('Use this draft as the working copy?',(f,form)=>{
      form.append(el('p','Apply the reviewed model to the working copy so you can validate and approve it.'));
    },async()=>{
      await request('design-event',{action:'use-draft',id:d.id,rev:d.rev});
      dialog.close();comparison={from:d.baseRef,to:''};decisionId='';reviewTab='Overview';
      reviewLocation();await refresh('Draft applied. Review and approve the working copy.');
    },'Use as working copy'),'primary'));
  }else if(!d.archivedAt){
    s.append(el('p','The working copy has changed since this decision began. Reconcile those changes before applying the draft.'),button('Review working copy',()=>openWorkingCopy()));
  }
}
let workingSection='Changes';
async function workingReview(s){
  const head=state.versions[0];
  s.classList.add('working-review');
  s.append(el('h1','Working copy'));
  const refs=[...(comparison?.from && !state.refs.includes(comparison.from)?[[comparison.from,'Pinned decision baseline']]:[]),...state.refs.map(ref=>[ref,ref.replace(/^refs\/(heads|tags|remotes)\//,'')])];
  const defaultFrom=head?'refs/tags/'+head:'';
  const from=comparison?.from??defaultFrom,to=comparison?.to??'';
  const controls=el('div','','comparison');
  function choose(label,entries,value,key){
    const wrapper=el('label',label),input=optionSelect(entries,value);
    input.onchange=()=>{comparison={from,to,[key]:input.value};render().catch(onError)};
    wrapper.append(input);controls.append(wrapper);
  }
  choose('Compare from',[['','Empty baseline'],...refs],from,'from');
  choose('Compare to',[['','Working draft'],...refs],to,'to');
  controls.append(button('Save working copy as proposal',()=>{
    formDialog('Save working draft as a proposal',f=>{f('name','Proposal name','').required=true},async values=>{
      const result=await request('save-proposal',values);
      comparison={from:state.refs.includes('refs/heads/'+state.branch)?'refs/heads/'+state.branch:defaultFrom,to:result.ref};
      dialog.close();await refresh('Proposal saved as a local branch.');
    },'Save proposal');
  }));
  const settings=el('details','','comparison-settings');
  const label=ref=>refs.find(([id])=>id===ref)?.[1]||ref;
  settings.append(el('summary',(from?label(from):'Empty baseline')+' → '+(to?label(to):'Working copy')+' · Comparison settings'),controls);
  s.append(settings);
  return revisionContent(s,from,to);
}
async function revisionContent(s,from,to,inDecision=false){
  const revision=await request('review-revision?'+new URLSearchParams({ref:to}));
  if(!s.isConnected)return;
  const target=revision.commit||'';
  if(target)$('#draft').textContent='Saved revision';
  const changes=await request('diff?'+new URLSearchParams({from,to:target}));
  if(!s.isConnected)return;
  const checks=el('section'),evidence=el('section'),inventory=el('section');
  let evidenceTab;
  if(inDecision)s.append(checks,evidence,inventory);
  else{
    const counts=new Map();
    for(const change of changes)counts.set(change.section,(counts.get(change.section)||0)+1);
    const errors=revision.findings.filter(f=>f.severity==='error').length;
    const nav=el('div','','review-tabs working-sections');
    nav.setAttribute('role','navigation');nav.setAttribute('aria-label','Review material');
    const material=el('div','','review-material');
    const panels=[['Changes',inventory],['Validation',checks],['Product evidence',evidence]];
    function selectSection(name){
      workingSection=name;
      panels.forEach(([key,panel],i)=>{
        panel.hidden=key!==name;
        if(key===name)nav.children[i].setAttribute('aria-current','page');
        else nav.children[i].removeAttribute('aria-current');
      });
    }
    for(const [name,panel] of panels){
      nav.append(button(name+(name==='Changes'?' · '+changes.length:name==='Validation'&&errors?' · '+errors+' errors':''),()=>selectSection(name)));
      material.append(panel);
    }
    evidenceTab=nav.lastChild;
    s.append(nav,material);
    const scopeNote=!from?'The empty baseline shows the full architecture inventory.':'These entries changed relative to the selected baseline.';
    inventory.append(el('h2',from?'Architecture changes':'Architecture inventory'),el('p',scopeNote,'muted'));
    if(counts.size>1){
      const label=el('label','Show changes');
      const filter=optionSelect([['','All entries · '+changes.length],...[...counts].map(([key,n])=>[key,title(key)+' · '+n])],'');
      filter.onchange=()=>inventory.querySelectorAll('.change').forEach(item=>{item.hidden=Boolean(filter.value)&&item.dataset.section!==filter.value});
      label.append(filter);inventory.append(label);
    }
    checks.append(el('h2','Architecture validation'),el('p','Studio checks the selected model against its structural and constitutional rules. Errors block approval.','muted'));
    evidence.append(el('h2','Product evidence'),el('p','Compare recorded product checks with the architecture and product revisions they cover. Historical results remain available for your judgement.','muted'));
    selectSection(workingSection);
    if(!to){
      const approval=el('section','','release-readiness working-approval');
      approvalPanel(approval,revision);
      if(errors)approval.append(button('Inspect validation errors',()=>selectSection('Validation')));
      s.insertBefore(approval,nav);
    }
  }
  if(inDecision)checks.append(el('h3','Validation'));
  if(to)checks.append(el('p','Saved revision '+target.slice(0,10),'muted'));
  if(revision.findings.length)showFindings(checks,revision.findings,to?revision.names:null);
  else checks.append(el('p','No architecture validation findings.'));
  if(!to)rules(checks);
  const receipts=await evidencePanel(evidence,null,target);
  if(evidenceTab&&receipts){
    const historical=receipts.filter(record=>!record.current).length;
    evidenceTab.textContent='Product evidence · '+(historical?historical+' historical':receipts.length);
  }
  if(!s.isConnected)return;
  if(project==='demo'&&!object('event.delivery')&&!to)inventory.append(button('Load sample proposal',async()=>{await request('proposal',{});await refresh('Sample proposal applied.')}));
  const diffList=el('div','','review-changes');
  const setExpanded=value=>diffList.querySelectorAll('details').forEach(section=>{section.open=value});
  const diffHeader=row(el('h3',changes.length+(!from?' initial inventory changes':' changes')));
  if(changes.length)diffHeader.append(button('Expand all',()=>setExpanded(true)),button('Collapse all',()=>setExpanded(false)));
  diffHeader.classList.add('diff-heading');
  if(!inDecision)diffHeader.firstChild.remove();
  inventory.append(diffHeader,diffList);
  if(!changes.length)inventory.append(el('p','The selected revisions have identical architecture content.'));
  for(const change of changes){
    const d=el('details','','change'),entry=change.after??change.before;
    d.dataset.section=change.section;
    d.append(el('summary',title(change.action)+' · '+(entry?.name||change.id)));
    const fields=new Set([...Object.keys(change.before||{}),...Object.keys(change.after||{})]);
    if(change.before&&change.after&&typeof entry==='object'&&!Array.isArray(entry)){
      for(const field of fields)if(JSON.stringify(change.before[field])!==JSON.stringify(change.after[field]))d.append(el('b',title(field)),el('pre',JSON.stringify(change.before[field])+' → '+JSON.stringify(change.after[field])));
    }else d.append(el('pre',JSON.stringify(entry,null,2)));
    if(change.affected.length)d.append(el('p','Affected · '+change.affected.map(id=>revision.names[id]||id).join(', ')));diffList.append(d);
  }
  if(to&&!inDecision)s.append(button('Review working copy',()=>openWorkingCopy(from)));
}
function approvalPanel(s,revision){
  const human=revision.findings.some(f=>f.severity==='review'),confirmCheck=el('input');confirmCheck.type='checkbox';
  if(human){const label=el('label','','check');label.append(confirmCheck,'I reviewed the human judgement rules.');s.append(label)}
  const approve=button(state.approval?'Revision approved':'Approve revision…',async()=>{
    approve.disabled=true;
    try{await request('approve',{reviewed:confirmCheck.checked});await refresh('Approval recorded.')}finally{approve.disabled=Boolean(state.approval)}
  },'primary');
  const blocked=revision.findings.filter(f=>f.severity==='error').length;
  approve.disabled=Boolean(state.approval)||!state.model.objects.length||Boolean(blocked);
  s.prepend(el('h2',state.approval?'Approved for publication':blocked?'Approval blocked':'Approval'));
  if(state.approval){
    s.append(el('p','Approval applies to this exact working revision.'),button('Continue to Publish',()=>{mode='Publish';return render()},'primary'));
  }else{
    if(human){approve.disabled=true;confirmCheck.onchange=()=>{approve.disabled=!confirmCheck.checked||Boolean(blocked)}}
    s.append(el('p',blocked?'Resolve '+blocked+' validation '+(blocked===1?'error':'errors')+' before approval.':state.model.objects.length?'Review the changes, model checks and product evidence before approving this revision for publication.':'Create an architecture object before approval.'),approve);
  }
}
function publication(){
  const s=sheet('Publish baseline');
  const blocked=state.findings.filter(f=>f.severity==='error').length;
  s.append(el('p','Working copy · '+state.digest.slice(0,10),'muted'));
  s.append(el('p',state.approval?'Approved by '+state.approval.actor+' · '+new Date(state.approval.at).toLocaleString():blocked?'Approval blocked by '+blocked+' validation '+(blocked===1?'error.':'errors.'):'Approve the working copy to publish a baseline.'));
  if(!state.approval)s.append(button('Review working copy',()=>openWorkingCopy(),'primary'));
  else s.append(button('Publish release…',()=>formDialog('Publish baseline',f=>{f('version','Version','v0.1.0').required=true},async v=>{await request('publish',v);dialog.close();await refresh('Baseline published.')},'Publish'),'primary'));
  s.append(el('h3','Releases'));
  if(!state.versions.length)s.append(el('p','No published baselines.','muted'));
  for(const tag of state.versions){
    s.append(row(el('b',tag),button('Export agent context',async()=>{
      const payload=await request('export?tag='+encodeURIComponent(tag)),a=el('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));a.download=tag+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    })));
  }
}
async function render(){
  $('#draft').textContent=mode==='Review'&&decisionId?'Design decision':state.approval?'Approved revision':'Working draft';
  main.replaceChildren();document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-current',b.dataset.mode===mode?'page':'false'));
  if(mode==='Canvas')canvas();else if(mode==='Review')await review();else publication();
}
$('#projects').onchange=async event=>{if(event.target.value==='new-project'){
  event.target.value=project;
  dialog.replaceChildren(el('h2','Create a new project'),el('p','Copy this prompt into your local coding assistant to create and open a project.'));
  const prompt=el('textarea');prompt.setAttribute('aria-label','Project setup prompt');prompt.readOnly=true;
  prompt.value='Use Architecture Studio at '+state.studioRoot+'. Ask me for the new project name and destination. Create a new Git repository there, read the Studio authoring SKILL.md, then run node studio.mjs serve --repo <absolute project path> from the Studio checkout on an available port. Give me the URL and select my project. Ask for my first workflow before adding architecture objects.';
  dialog.append(prompt,row(button('Copy prompt',async()=>{await navigator.clipboard.writeText(prompt.value);notify('Project prompt copied.')}),button('Close',()=>dialog.close())));dialog.showModal();return;
}project=event.target.value;history.replaceState(null,'',location.pathname);decisionId='';reviewTab='Overview';productRevision='';scope=null;comparison=null;selected=null;query='';perspective='Overview';mode='Canvas';zoom=1;await refresh().catch(onError)};
for(const b of document.querySelectorAll('[data-mode]'))b.onclick=()=>{mode=b.dataset.mode;if(mode==='Review')reviewLocation();else history.replaceState(null,'','?'+new URLSearchParams({project}));render().catch(onError)};
setInterval(async()=>{
  if(!state||stale)return;
  const key=project;
  try{const latest=await request('digest');if(key!==project||!state)return;
    if(latest.digest!==state.digest||latest.branch!==state.branch){
      stale=true;$('#notice').replaceChildren('Repository changed. ',button('Reload model',()=>{dialog.close();return refresh()}));
    }}catch(e){onError(e)}
},2500);
refresh().catch(onError);
