import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline/promises';
import {design,listDesigns} from './designs.mjs';
import {check} from './model.mjs';

const stops=[
  'After preparing the brief, before creating the decision.',
  'After collecting independent proposals, before opening peer review.',
  'After collecting peer reviews and presenting a recommendation, before saving trade-offs.',
  'After collecting feedback on the synthesis, before creating a draft.',
  'After creating a named draft, before applying it to the working copy.'
];

export async function workflow(repo,studio,product,id,workerFile){
  check(process.stdin.isTTY,'Run workflow in an interactive terminal such as a cmux pane.');
  const input=createInterface({input:process.stdin,output:process.stdout});
  const ask=async label=>(await input.question(label)).trim();
  async function menu(title,items,defaultIndex=1){
    console.log('\n'+title);
    items.forEach((item,index)=>console.log('  '+(index+1)+'. '+item));
    for(;;){
      const choice=await ask('Choose ['+defaultIndex+']: ');
      if(!choice)return defaultIndex-1;
      if(/^[1-9]\d*$/.test(choice)&&Number(choice)<=items.length)return Number(choice)-1;
      console.log('Enter a number from 1 to '+items.length+'.');
    }
  }
  let lead,prompt,leadArgs;
  try{
    if(!id){
      const ids=listDesigns(repo);
      if(ids.length)console.log('Existing decisions: '+ids.join(', '));
      id=await ask('Decision ID (new or existing): ');
    }
    check(/^[a-z0-9][a-z0-9-]{0,47}$/.test(id),'Use a short lowercase ID with hyphens.');
    const saved=listDesigns(repo).includes(id)?design(repo,id):null;
    check(!saved?.archivedAt,'Restore this decision before resuming.');
    const workers=path.resolve(workerFile||path.join(studio,'examples/dispatch-workers.json'));
    const config=JSON.parse(await fs.readFile(workers,'utf8'));
    check(Array.isArray(config.workers)&&config.workers.length,'No workers configured.');
    let kickoff;
    if(saved){
      console.log(id+' · '+saved.stage+' · '+saved.proposals.length+' proposals · '+saved.reviews.length+' peer reviews');
      const align=await menu('How should the lead resume?',[
        'Proceed from the saved stage',
        'Review what changed and wait for my alignment before proceeding'
      ]);
      kickoff='Resume the decision from its current saved stage. Read design show first. '+(align?
        'Summarize what exists, what changed, and any inconsistency. Wait for my confirmation before moving it forward.':
        'Continue without a separate alignment checkpoint. Preserve decisions and work already recorded.');
    }else{
      const brief=await ask('Decision brief (one paragraph): ');
      check(brief,'Enter a decision brief.');
      const skip=await menu('How should the lead handle gaps in the brief?',[
        'Ask only questions that materially affect the comparison',
        'Proceed with stated assumptions and keep the design direction open'
      ]);
      kickoff='Prepare a shared brief from the user input below. '+(skip?
        'Skip clarification. Explicitly record unresolved points and use neutral assumptions.':
        'If a material ambiguity prevents a useful comparison, ask the user before creating the decision; otherwise proceed.');
      kickoff+=' The user brief is '+JSON.stringify(brief)+'. Use these participant IDs: '+JSON.stringify(config.workers.map(w=>w.id))+'.';
    }
    const first=saved?1:0;
    const stop=stops[first+await menu('Where should the lead pause?',stops.slice(first),2)];
    lead=['codex','claude','agy'][await menu('Which lead should open?',[
      'Codex','Claude Code','Antigravity CLI'
    ])];
    let modelArgs=[];
    if(lead==='agy'){
      const model=await ask('Antigravity model slug (blank uses its default): ');
      if(model)modelArgs=['--model',model];
    }
    prompt=[
      'Act as the Architecture Studio lead in this interactive session.',
      'Read .agents/skills/architecture-studio/SKILL.md in the Studio checkout first.',
      'Studio checkout: '+studio,
      'Architecture repo: '+repo.root,
      ...(product?['Product repo to pin when creating the decision: '+product]:[]),
      'Decision ID: '+id,
      'Worker configuration: '+workers,
      kickoff,
      'Pause '+stop.charAt(0).toLowerCase()+stop.slice(1),
      'If you asked clarifying questions, offer to keep or change the selected checkpoint after the answers. Follow any checkpoint change the user gives you.',
      'If the requested checkpoint is already reached or passed, report the saved state and wait. Do not rewind.',
      'Dispatch only configured workers whose use the user authorized. Opening peer review is authorized if reaching the selected checkpoint requires it. Report missing workers and preserve saved submissions.',
      'Always ask for and record the owner’s actual trade-offs before synthesis unless they are already saved. Surface new material objections before drafting. Do not invent choices. Never apply, approve or publish from this workflow.',
      'After pausing, accept follow-up direction in this chat. The user can also exit and rerun workflow with the same decision ID.'
    ].join('\n');
    leadArgs=lead==='agy'?[...modelArgs,'--prompt-interactive',prompt]:[prompt];
  }finally{input.close()}
  // Give the lead the terminal after the wizard releases it.
  process.stdin.pause();
  return await new Promise((resolve,reject)=>{
    const child=spawn(lead,leadArgs,{cwd:studio,stdio:'inherit'});
    child.on('error',error=>reject(new Error('Could not launch '+lead+': '+error.message)));
    child.on('exit',(code,signal)=>resolve(code??(signal==='SIGINT'?130:1)));
  });
}
