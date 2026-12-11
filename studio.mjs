#!/usr/bin/env node
import {design,event,listDesigns,packet} from './src/designs.mjs';
import {workflow} from './src/workflow.mjs';
import {dispatch} from './src/dispatch.mjs';
import {layouts,place,inspectLayout} from './src/layout.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {execFileSync,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {Repository,digest,pretty} from './src/repository.mjs';
import {state,compare,approve,publish,context} from './src/application.mjs';
import {recordEvidence,evidenceAt} from './src/evidence.mjs';
import {setupFestival} from './src/festival-evidence.mjs';
import {validate,findings,impact,check,families,relations,layers,statuses} from './src/model.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
const args=process.argv.slice(2);
function option(flag,fallback){const i=args.indexOf(flag);if(i<0)return fallback;check(args[i+1],'Missing value for '+flag);return args.splice(i,2)[1]}
const configuredRepo=option('--repo','');
const repoPath=configuredRepo||process.cwd();
const productPath=option('--product-repo','');
const port=Number(option('--port','8771'));
const version=option('--version',''),tag=option('--baseline',''),focus=option('--object',''),target=option('--target','agent-context');
const [command='serve',arg,other]=args;
const aliases={'open-peer-review':'reveal','save-trade-offs':'choose'};
const execute=promisify(execFile);
async function authenticate(receipt){
  check(process.platform==='darwin','Owner authentication requires the macOS studio host.');
  try{await execute('/usr/bin/swift',[path.join(root,'src/approve.swift'),receipt],{timeout:120000})}
  catch{throw Error('Owner approval was cancelled or unavailable.')}
  return os.userInfo().username;
}
function demo(large=false){
  const base=path.join(os.homedir(),'Library','Application Support','Architecture Studio');
  const dir=large ? path.join(base,'festival-demo') : process.env.STUDIO_DEMO_DIR || path.join(base,'booking-demo');
  if(!fs.existsSync(path.join(dir,'.git'))){
    fs.mkdirSync(dir,{recursive:true});
    execFileSync('git',['init','-q',dir]);
    fs.copyFileSync(path.join(root,'examples',large?'festival.json':'booking.json'),path.join(dir,'architecture.json'),fs.constants.COPYFILE_EXCL);
    const repo=new Repository(dir);
    repo.git(['add','architecture.json']);
    repo.git(['-c','user.name=Studio Demo','-c','user.email=demo@localhost','commit','-qm','Seed fictional architecture example']);
  }
  return new Repository(dir);
}
function proposal(repo){
  const model=repo.read();
  check(model.objects.some(o=>o.id==='workflow.issue')&&!model.objects.some(o=>o.id==='event.delivery'),'This sample proposal requires the original booking workflow.');
  model.objects.push({id:'event.delivery',kind:'event',layer:'domain',name:'Delivery requested',definition:'Requests delivery of an issued ticket.',status:'proposed',tags:[],attributes:{}});
  model.relationships.push({id:'edge.delivery',type:'produces',from:'workflow.issue',to:'event.delivery'});
  return model;
}
function receiptId({current,reasons,...receipt}){return digest(receipt)}
function serve(){
  const repos=new Map([['festival',demo(true)],['demo',demo()]]);
  const projects=[['festival','Festival operations'],['demo','Booking demo']];
  if(configuredRepo){
    repos.set('project',new Repository(repoPath));
    projects.push(['project',path.basename(repoPath)]);
  }
  check(!productPath||repos.has('project'),'Supply --repo PATH when linking a product checkout.');
  const products=new Map([['festival',setupFestival(repos.get('festival'),JSON.parse(fs.readFileSync(path.join(root,'examples/festival.json'))))]]);
  const festival=repos.get('festival'),pilot='festival-outage';
  const arrangement=JSON.parse(fs.readFileSync(path.join(root,'examples/festival-layout.json')));
  const savedLayout=layouts(festival);
  if(!savedLayout.views[arrangement.view]){
    const existing=new Set(festival.read().objects.map(o=>o.id));
    const positions=Object.fromEntries(Object.entries(arrangement.positions).filter(([id])=>existing.has(id)));
    place(festival,{...arrangement,positions,revision:savedLayout.revision});
  }
  if(!listDesigns(festival).includes(pilot)){
    const fixture=JSON.parse(fs.readFileSync(path.join(root,'examples/festival-outage.json')));
    event(festival,'create',pilot,fixture,products.get('festival'));
    for(const submission of fixture.submissions)event(festival,'submit',pilot,submission);
  }
  if(productPath)products.set('project',new Repository(productPath));
  const server=http.createServer(async(req,res)=>{
    function send(data,type='application/json',code=200){res.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(type==='application/json'?pretty(data):data)}
    try{
      const host='127.0.0.1:'+server.address().port;
      check(req.headers.host===host,'Use the loopback address.');
      const url=new URL(req.url,'http://'+host),assets={'/':'index.html','/app.js':'app.js','/guide.js':'guide.js','/projection.js':'projection.js','/style.css':'style.css'};
      if(req.method==='GET'&&Object.hasOwn(assets,url.pathname)){
        const file=assets[url.pathname];send(fs.readFileSync(path.join(root,'web',file)),{'index.html':'text/html','style.css':'text/css','app.js':'text/javascript','guide.js':'text/javascript','projection.js':'text/javascript'}[file]);return;
      }
      const [,prefix,key,op]=url.pathname.split('/');
      const repo=repos.get(key);
      check(prefix==='api'&&repo,'Unknown project.');
      if(req.method==='GET'){
        if(op==='evidence'){
          const ref=url.searchParams.get('architecture');
          const report=evidenceAt(repo,products.get(key),ref?repo.revision(ref):repo.read(),url.searchParams.get('product'),ref);
          return send({...report,records:report.records.map(r=>({...r,previewId:receiptId(r)}))});
        }
        if(op==='artifact'){
          const report=evidenceAt(repo,products.get(key),repo.read());
          const item=report.records.find(r=>receiptId(r)===url.searchParams.get('id'));
          check(item&&item.product===products.get(key)?.name,'Unknown evidence artifact.');
          const spec=item.productCommit+':'+item.artifact;
          check(Number(products.get(key).git(['cat-file','-s',spec]))<=120000,'Artifact exceeds preview limit.');
          return send({text:products.get(key).git(['show',spec])});
        }
        if(op==='designs'){
          const ids=listDesigns(repo);
          if(!url.searchParams.has('summaries'))return send(ids);
          return send(ids.map(id=>{
            const {title,stage,archivedAt}=design(repo,id);
            return {id,title,stage,archivedAt};
          }));
        }
        if(op==='review-revision'){
          const ref=url.searchParams.get('ref');
          const commit=ref?repo.git(['rev-parse','--verify','--end-of-options',ref+'^{commit}']):null;
          const model=commit?repo.revision(commit):repo.read();
          return send({commit,findings:findings(model),names:Object.fromEntries(model.objects.map(o=>[o.id,o.name]))});
        }
        if(op==='design')return send(design(repo,url.searchParams.get('id')));
        if(op==='state')return send({...state(repo),layout:layouts(repo),studioRoot:root,refs:repo.reviewRefs(),projects});
        if(op==='digest')return send({digest:digest(repo.read()),branch:repo.branch()});
        if(op==='diff')return send(compare(repo,url.searchParams.has('from')?url.searchParams.get('from'):repo.versions()[0],url.searchParams.get('to')));
        if(op==='impact')return send(impact(repo.read(),url.searchParams.get('id')));
        if(op==='export')return send(context(repo,url.searchParams.get('tag'),url.searchParams.get('id')));
      }
      check(req.method==='POST'&&req.headers.origin==='http://'+host&&req.headers['content-type']==='application/json','Invalid local request.');
      let body='';for await(const chunk of req){body+=chunk;check(body.length<2e6,'Model too large.')}
      const data=JSON.parse(body);
      check(data.branch===repo.branch(),'Branch changed. Reload first.');
      if(op==='layout')return send(place(repo,data));
      if(op==='design-event')return send(event(repo,data.action,data.id,data,products.get(key)));
      if(op==='save')repo.save(data.model,data.digest);
      else if(op==='proposal'&&key==='demo')repo.save(proposal(repo),data.digest);
      else if(op==='save-proposal')return send({ref:repo.saveProposal(data.name,data.digest)});
      else if(op==='approve')await approve(repo,data.digest,data.reviewed,()=>authenticate(repo.name+' '+data.digest.slice(0,12)));
      else if(op==='publish')publish(repo,data.version,data.digest);
      else throw Error('Unknown operation.');
      send({ok:true});
    }catch(error){send({error:error.message},'application/json',400)}
  });
  server.listen(port,'127.0.0.1',()=>console.log('Architecture Studio http://127.0.0.1:'+server.address().port));
}
try{
  if(command==='serve')serve();
  else{
    const repo=new Repository(repoPath),model=repo.read();
    let result;
    switch(command){
      case 'workflow':process.exitCode=await workflow(repo,root,productPath,arg,other);break;
      case 'design':{
        if(arg==='dispatch'){
          check(args[3],'Supply a worker configuration JSON file.');
          result=await dispatch(repo,other,JSON.parse(fs.readFileSync(args[3])));
          if(result.results.some(item=>item.status==='failed'))process.exitCode=1;
        }
        else if(arg==='list')result=listDesigns(repo);
        else if(arg==='show'||arg==='packet'){const d=design(repo,other);result=arg==='packet'?packet(d):d}
        else {const payload=args[3]?JSON.parse(fs.readFileSync(args[3])):{};const d=event(repo,Object.hasOwn(aliases,arg)?aliases[arg]:arg,other,payload,productPath?new Repository(productPath):null);result={id:d.id,stage:d.stage,rev:d.rev,draftRef:d.draftRef}}
        break}
      case 'layout':result=inspectLayout(repo,arg,other);break;
      case 'place':result=place(repo,JSON.parse(fs.readFileSync(arg)));break;
      case 'index':result=model.objects.map(({id,name,kind,parentId})=>({id,name,kind,parentId}));break;
      case 'schema':result={families,layers,statuses,relations};break;
      case 'draft':result={baseDigest:digest(model),model};break;
      case 'record-evidence':check(productPath,'Supply --product-repo PATH.');result=recordEvidence(repo,new Repository(productPath),JSON.parse(fs.readFileSync(arg)));break;
      case 'validate':result=findings(validate(model));if(result.some(f=>f.severity==='error'))process.exitCode=1;break;
      case 'query':result=model.objects.find(o=>o.id===arg);check(result,'Unknown object.');break;
      case 'impact':result=impact(model,arg);break;
      case 'diff':result=compare(repo,arg||repo.versions()[0],other);break;
      case 'apply':{const p=JSON.parse(fs.readFileSync(arg));repo.save(p.model,p.baseDigest);result={digest:digest(repo.read())};break}
      case 'export':check(target==='agent-context','Supported target: agent-context');result=context(repo,tag||repo.versions()[0],focus);break;
      case 'publish':result=publish(repo,version,digest(model));break;
      default:throw Error('Commands: serve, validate, query, impact, diff, apply, export, publish.');
    }
    if(result!==undefined)console.log(pretty(result));
  }
}catch(error){console.error(error.message);process.exitCode=1}
