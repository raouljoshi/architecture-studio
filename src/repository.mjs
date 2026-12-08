import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {empty,validate,check} from './model.mjs';

export {digest,pretty} from './format.mjs';
import {digest,pretty,specification} from './format.mjs';
export class Repository {
  constructor(root){
    this.root=fs.realpathSync(root);
    check(fs.realpathSync(this.git(['rev-parse','--show-toplevel']))===this.root,'Choose a Git repository root.');
    this.file=path.join(this.root,'architecture.json');
    this.name=path.basename(this.root);
  }
  git(args,input){
    return execFileSync('git',['-C',this.root,...args],{input,encoding:'utf8',stdio:['pipe','pipe','pipe'],maxBuffer:24e6}).trimEnd();
  }
  read(){
    if(!fs.existsSync(this.file))return empty(this.name);
    check(fs.lstatSync(this.file).isFile(),'Model must be a regular file.');
    return validate(JSON.parse(fs.readFileSync(this.file,'utf8')));
  }
  branch(){try{return this.git(['symbolic-ref','--short','HEAD'])}catch{return this.git(['rev-parse','--short','HEAD'])}}
  save(model,expected){
    validate(model);
    const lock=this.file+'.lock';
    const fd=fs.openSync(lock,'wx');
    const tmp=this.file+'.'+randomUUID()+'.tmp';
    try{
      check(digest(this.read())===expected,'Working model changed. Reload before saving.');
      fs.writeFileSync(tmp,pretty(model),{flag:'wx'});fs.renameSync(tmp,this.file);
    }finally{fs.closeSync(fd);fs.rmSync(tmp,{force:true});fs.unlinkSync(lock)}
  }
  versions(){
    return this.git(['for-each-ref','--sort=-version:refname','--format=%(refname:strip=2)','refs/tags/architecture-v*']).split('\n').filter(Boolean);
  }
  reviewRefs(){
    const refs=this.git(['for-each-ref','--format=%(refname)','refs/heads','refs/remotes','refs/tags/architecture-v*']);
    return refs.split('\n').filter(Boolean);
  }
  saveProposal(name,expected,model=this.read()){
    check(typeof name==='string' && /^[a-z0-9][a-z0-9-]{0,62}$/.test(name),'Use a short lowercase proposal name with hyphens.');
    check(digest(this.read())===expected,'Working model changed. Reload before saving a proposal.');
    validate(model);
    const ref='refs/heads/proposals/'+name;
    // Keep the entire parent tree, replacing only the canonical model blob.
    let parent;
    try{parent=this.git(['rev-parse','--verify','HEAD'])}catch{parent=null}
    const entries=parent?this.git(['ls-tree','-z',parent]).split('\0').filter(Boolean):[];
    const blob=this.git(['hash-object','-w','--stdin'],pretty(model));
    const tree=this.git(['mktree','-z'],[...entries.filter(e=>e.split('\t').slice(1).join('\t')!=='architecture.json'),'100644 blob '+blob+'\tarchitecture.json'].join('\0')+'\0');
    const commit=this.git(['-c','user.name=Architecture Studio','-c','user.email=studio@localhost','commit-tree',tree,...(parent?['-p',parent]:[]),'-m','Proposal: '+name]);
    this.git(['update-ref',ref,commit,'0'.repeat(commit.length)]);
    return ref;
  }
  revision(ref){
    const commit=this.git(['rev-parse','--verify','--end-of-options',ref+'^{commit}']);
    const files=this.git(['ls-tree','--name-only',commit,'architecture.json']);
    return files?validate(JSON.parse(this.git(['show',commit+':architecture.json']))):empty(this.name);
  }
  snapshot(files,message,parent){
    const lines=Object.entries(files).map(([name,value])=>{
      const hash=this.git(['hash-object','-w','--stdin'],value);
      return '100644 blob '+hash+'\t'+name+'\n';
    }).join('');
    const tree=this.git(['mktree'],lines);
    return this.git(['-c','user.name=Architecture Studio','-c','user.email=studio@localhost','commit-tree',tree,...(parent?['-p',parent]:[]),'-m',message]);
  }
  approval(hash){
    try{return JSON.parse(this.git(['show','refs/studio/approvals/'+hash+':approval.json']))}catch{return null}
  }
  recordApproval(record){
    const commit=this.snapshot({'approval.json':pretty(record)},'Approve '+record.digest);
    this.git(['update-ref','refs/studio/approvals/'+record.digest,commit]);
  }
  publish(version,model,record){
    check(/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version),'Use a release version such as v0.1.0.');
    const tag='architecture-'+version;
    const commit=this.snapshot({'architecture.json':pretty(model),'approval.json':pretty(record),
      'specification.md':specification(model)},'Publish '+tag,this.versions()[0]);
    this.git(['update-ref','refs/tags/'+tag,commit,'0'.repeat(commit.length)]);
    return {tag,commit,digest:digest(model)};
  }
}
