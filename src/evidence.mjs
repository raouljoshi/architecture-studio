import fs from 'node:fs';
import path from 'node:path';
import {check} from './model.mjs';
import {digest,pretty} from './format.mjs';

export function recordEvidence(repo,product,input){
  check(product,'Supply --product-repo PATH.');
  const {baseline,architectureCommit,productCommit,subject,result,artifact,checkName}=input;
  const isHash=s=>typeof s==='string'&&/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(s);
  check(isHash(architectureCommit)&&isHash(productCommit),'Supply full Git commit IDs.');
  check(typeof baseline==='string'&&baseline.length>0,'Name the architecture baseline.');
  check(repo.git(['rev-parse','--verify','--end-of-options',baseline+'^{commit}'])===architectureCommit,'Baseline does not resolve to the recorded commit.');
  const model=repo.revision(architectureCommit);
  check([...model.objects,...model.rules].some(o=>o.id===subject),'Unknown subject in recorded revision.');
  check(product.git(['rev-parse','--verify','--end-of-options',productCommit+'^{commit}'])===productCommit,'Unknown product revision.');
  check(typeof artifact==='string'&&artifact.length>0&&!artifact.startsWith('/')&&!artifact.split('/').includes('..'),'Provide a repository-relative artifact path.');
  check(product.git(['cat-file','-t',productCommit+':'+artifact])==='blob','Artifact must identify a file at the product revision.');
  check(['passed','failed'].includes(result)&&typeof checkName==='string'&&checkName.trim(),'Provide a check name and reported result.');
  const receipt={baseline,architectureCommit,architectureDigest:digest(model),productCommit,product:product.name,subject,result,artifact,checkName};
  const dir=path.join(repo.root,'evidence');fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,digest(receipt)+'.json');
  try{fs.writeFileSync(file,pretty(receipt),{flag:'wx'})}catch(e){if(e.code!=='EEXIST')throw e}
  return receipt;
}
export function evidenceAt(repo,product,model,revision,architectureRef){
  const dir=path.join(repo.root,'evidence');
  const records=fs.existsSync(dir)?fs.readdirSync(dir).filter(n=>/^[a-f0-9]{64}\.json$/.test(n)).map(n=>{
    const receipt=JSON.parse(fs.readFileSync(path.join(dir,n),'utf8'));
    check(n===digest(receipt)+'.json','Modified evidence receipt: '+n);
    return receipt;
  }):[];
  let head;
  if(product){try{head=product.git(['rev-parse','--verify','HEAD^{commit}'])}catch{/* Unborn product branch. */}}
  const architectureTarget=architectureRef && repo.git(['rev-parse','--verify','--end-of-options',architectureRef+'^{commit}']);
  const available=[...new Set([head,...records.filter(r=>r.product===product?.name).map(r=>r.productCommit)].filter(Boolean))];
  const target=revision||head;
  check(!revision||available.includes(revision),'Unknown comparison revision.');
  const hash=digest(model);
  return {head,target,available,records:records.map(r=>{
    const reasons=[];
    if(r.architectureDigest!==hash||(architectureTarget&&architectureTarget!==r.architectureCommit))reasons.push('Architecture changed');
    if(!product||product.name!==r.product)reasons.push('Product unlinked');
    else if(r.productCommit!==target)reasons.push('Product revision changed');
    return {...r,reasons,current:reasons.length===0};
  })};
}
