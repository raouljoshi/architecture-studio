import {createHash} from 'node:crypto';
import {canonical} from './model.mjs';
export const digest=value=>createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
export const pretty=value=>JSON.stringify(value,null,2)+'\n';
export function specification(model){
  return '# '+model.name+'\n\n'+model.objects.map(o=>'## '+o.name+'\n\n'+o.definition+'\n\n'+
    model.relationships.filter(e=>e.from===o.id||e.to===o.id).map(e=>'- '+e.from+' '+e.type+' '+e.to).join('\n')).join('\n\n')+'\n';
}
