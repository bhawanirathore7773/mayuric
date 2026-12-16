import type {Project} from './model.ts';
export const FILTERS=['none','vivid','warm','cool','mono','vintage'] as const;
export const SPEEDS=[0.5,0.75,1,1.25,1.5,2] as const;
export const TRANSITIONS=['cut','fade-black'] as const;
export type Effects={filter:typeof FILTERS[number];intensity:number;brightness:number;contrast:number;saturation:number;exposure:number;warmth:number;transition:typeof TRANSITIONS[number];transitionMs:number;speed:typeof SPEEDS[number];coverMs:number};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const total=(p:Project)=>p.clips.reduce((n,c)=>n+c.endMs-c.startMs,0);
export const defaultEffects=():Effects=>({filter:'none',intensity:100,brightness:0,contrast:0,saturation:0,exposure:0,warmth:0,transition:'cut',transitionMs:300,speed:1,coverMs:0});
export function validEffects(v:unknown,length:number):v is Effects{
 return object(v)&&Object.keys(v).sort().join(',')==='brightness,contrast,coverMs,exposure,filter,intensity,saturation,speed,transition,transitionMs,warmth'&&FILTERS.some(x=>x===v.filter)&&TRANSITIONS.some(x=>x===v.transition)&&SPEEDS.some(x=>x===v.speed)&&integer(v.intensity,0,100)&&integer(v.brightness,-100,100)&&integer(v.contrast,-100,100)&&integer(v.saturation,-100,100)&&integer(v.exposure,-100,100)&&integer(v.warmth,-100,100)&&integer(v.transitionMs,100,1000)&&integer(v.coverMs,0,Math.max(0,length-1));
}
export function updateEffects(p:Project,patch:Partial<Effects>):Project{
 const effects={...(p.effects??defaultEffects()),...patch};
 if(!validEffects(effects,total(p)))throw Error('Invalid effect setting');
 return {...p,effects};
}
export function reconcileEffects(p:Project):Project{
 return p.effects?{...p,effects:{...p.effects,coverMs:Math.min(p.effects.coverMs,Math.max(0,total(p)-1))}}:p;
}
export function coverAt(p:Project,position:number):Project{
 if(!Number.isFinite(position)||!total(p))throw Error('Select a video first');
 return updateEffects(p,{coverMs:Math.max(0,Math.min(total(p)-1,Math.round(position)))});
}
// Timeline coordinates always use source time; output wall time scales globally.
export function outputDuration(p:Project){return Math.round(total(p)/(p.effects?.speed??1))}
export function fadeOpacity(localMs:number,lengthMs:number,index:number,count:number,effects:Effects){
 if(effects.transition==='cut'||count<2)return 0;
 const edge=Math.min(effects.transitionMs/2,lengthMs/2);
 if(edge<=0)return 0;
 return Math.max(0,Math.min(1,Math.max(index>0?1-localMs/edge:0,index<count-1?1-(lengthMs-localMs)/edge:0)));
}
