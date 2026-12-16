import {reconcileEffects,validEffects,type Effects} from './effects.ts';
import {reconcileAudio,validMix,type AudioMix} from './audio.ts';
import {reconcileLayers,validLayers,type Layer} from './overlays.ts';
export const MAX_SOURCES=5,MAX_CLIPS=12,MAX_MS=120000,MIN_CLIP_MS=250,MAX_BYTES=50000000,MAX_HISTORY=24;
export type Source={handle:string;durationMs:number;bytes:number};
export type Clip={id:number;handle:string;startMs:number;endMs:number};
export type Project={version:1;sources:Source[];clips:Clip[];nextId:number;layers?:Layer[];audio?:AudioMix;effects?:Effects};
export type History={past:Project[];present:Project;future:Project[]};
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const integer=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
export function validSource(x:unknown,account:string):x is Source{
 return /^[1-9]\d{0,19}$/.test(account)&&object(x)&&typeof x.handle==='string'&&x.handle.startsWith(account+'_')&&/^[a-f0-9]{32}$/.test(x.handle.slice(account.length+1))&&integer(x.durationMs,MIN_CLIP_MS,MAX_MS)&&integer(x.bytes,1,24000000);
}
export const emptyProject=():Project=>({version:1,sources:[],clips:[],nextId:1});
export const duration=(p:Project)=>p.clips.reduce((n,c)=>n+c.endMs-c.startMs,0);
export function validProject(x:unknown,account:string):x is Project{
 if(!object(x)||x.version!==1||!Array.isArray(x.sources)||!Array.isArray(x.clips)||!integer(x.nextId,1,1000000))return false;
 const sources=x.sources,clips=x.clips;
 if(sources.length>MAX_SOURCES||clips.length>MAX_CLIPS||!sources.every(s=>validSource(s,account))||new Set(sources.map(s=>s.handle)).size!==sources.length||sources.reduce((n,s)=>n+s.bytes,0)>MAX_BYTES)return false;
 const byHandle=new Map(sources.map(s=>[s.handle,s]));
 const ids=new Set<number>(),used=new Set<string>();let total=0;
 for(const c of clips){
  if(!object(c)||!integer(c.id,1,x.nextId-1)||ids.has(c.id)||typeof c.handle!=='string'||!integer(c.startMs,0,MAX_MS)||!integer(c.endMs,MIN_CLIP_MS,MAX_MS))return false;
  const source=byHandle.get(c.handle);if(!source||c.endMs-c.startMs<MIN_CLIP_MS||c.endMs>source.durationMs)return false;
  ids.add(c.id);used.add(c.handle);total+=c.endMs-c.startMs;
 }
 return total<=MAX_MS&&used.size===sources.length&&(x.layers===undefined||validLayers(x.layers,total))&&(x.audio===undefined||validMix(x.audio,account,total))&&(x.effects===undefined||validEffects(x.effects,total));
}
function checked(p:Project,account:string){if(!validProject(p,account))throw Error('Edit exceeds studio limits');return p}
export function addSources(p:Project,sources:Source[],account:string):Project{
 if(!sources.length)return p;
 const seen=new Set(p.sources.map(s=>s.handle));
 if(sources.some(s=>!validSource(s,account)||seen.has(s.handle)))throw Error('Invalid or duplicate source');
 const clips=sources.map((s,i)=>({id:p.nextId+i,handle:s.handle,startMs:0,endMs:s.durationMs}));
 return checked({...p,sources:[...p.sources,...sources],clips:[...p.clips,...clips],nextId:p.nextId+clips.length},account);
}
export function trimClip(p:Project,id:number,startMs:number,endMs:number,account:string):Project{
 if(!p.clips.some(c=>c.id===id))throw Error('Clip unavailable');
 return checked(reconcileEffects(reconcileAudio(reconcileLayers({...p,clips:p.clips.map(c=>c.id===id?{...c,startMs,endMs}:c)}))),account);
}
export function splitClip(p:Project,id:number,atMs:number,account:string):Project{
 const clip=p.clips.find(c=>c.id===id);
 if(!clip||!integer(atMs,clip.startMs+MIN_CLIP_MS,clip.endMs-MIN_CLIP_MS))throw Error('Split needs at least 0.25 seconds on each side');
 return checked({...p,nextId:p.nextId+1,clips:p.clips.flatMap(c=>c.id===id?[{...c,endMs:atMs},{...c,id:p.nextId,startMs:atMs}]:[c])},account);
}
export function moveClip(p:Project,id:number,delta:-1|1):Project{
 const index=p.clips.findIndex(c=>c.id===id),to=index+delta;
 if(index<0||to<0||to>=p.clips.length)return p;
 const clips=[...p.clips];[clips[index],clips[to]]=[clips[to]!,clips[index]!];return {...p,clips};
}
export function removeClip(p:Project,id:number):Project{
 const clips=p.clips.filter(c=>c.id!==id);if(clips.length===p.clips.length)return p;
 return reconcileEffects(reconcileAudio(reconcileLayers({...p,clips,sources:p.sources.filter(s=>clips.some(c=>c.handle===s.handle))})));
}
export const history=(p:Project=emptyProject()):History=>({past:[],present:p,future:[]});
export function edit(h:History,p:Project):History{return p===h.present?h:{past:[...h.past,h.present].slice(-MAX_HISTORY),present:p,future:[]}}
export function undo(h:History):History{const last=h.past.at(-1);return last?{past:h.past.slice(0,-1),present:last,future:[h.present,...h.future]}:h}
export function redo(h:History):History{const next=h.future[0];return next?{past:[...h.past,h.present].slice(-MAX_HISTORY),present:next,future:h.future.slice(1)}:h}
export function retainedSources(h:History):Set<string>{return new Set([...h.past,h.present,...h.future].flatMap(p=>p.sources.map(s=>s.handle)))}
export function canRetain(sources:Source[]):boolean{return sources.length<=MAX_SOURCES&&new Set(sources.map(s=>s.handle)).size===sources.length&&sources.reduce((n,s)=>n+s.bytes,0)<=MAX_BYTES}
