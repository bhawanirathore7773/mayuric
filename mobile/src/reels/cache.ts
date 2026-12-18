import {validHandle,MAX_VIDEO_BYTES,type Reel} from './model.ts';
export const CACHE_BYTES=72_000_000,CACHE_COUNT=3,CACHE_TTL=60_000;
export type Entry={pk:string;handle:string;revision:string;bytes:number;stored:number};
export type Resources={network:'unknown'|'offline'|'constrained'|'metered'|'unmetered';lowMemory:boolean};
export function resources(v:unknown):Resources{
 if(!v||typeof v!=='object'||Array.isArray(v))return {network:'unknown',lowMemory:true};
 const x=v as Partial<Resources>;
 return {network:['offline','constrained','metered','unmetered'].some(n=>n===x.network)?x.network!:'unknown',lowMemory:x.lowMemory!==false};
}
export function preloadDepth(r:Resources,slow:boolean,pressure:boolean){return pressure||r.lowMemory||r.network!=='unmetered'?0:slow?1:2}
export function prediction(rows:Reel[],index:number,direction:number,depth:number){const result:string[]=[];for(let i=1;i<=Math.max(0,Math.min(2,depth));i++){const row=rows[index+i*(direction<0?-1:1)];if(row)result.push(row.pk)}return result}
export function revision(v:unknown):v is {revision:string;bytes:number}{if(!v||typeof v!=='object')return false;const x=v as Record<string,unknown>;return typeof x.revision==='string'&&/^[a-f0-9]{64}$/.test(x.revision)&&typeof x.bytes==='number'&&Number.isSafeInteger(x.bytes)&&x.bytes>0&&x.bytes<=MAX_VIDEO_BYTES}
export function downloadEntry(v:Record<string,unknown>,pk:string,account:string,now:number):Entry{
 const handle=v.videoHandle;
 if(!/^[A-Za-z0-9]{11}$/.test(pk)||!validHandle(handle,account)||!revision(v))throw Error('Invalid cached Reel');
 return {pk,handle:handle as string,revision:v.revision,bytes:v.bytes,stored:now}
}
export function matches(e:Entry,v:unknown){return revision(v)&&e.revision===v.revision&&e.bytes===v.bytes}
export class ReelCache{
 private entries=new Map<string,Entry>();
 private release:(handle:string)=>void;
 constructor(release:(handle:string)=>void){this.release=release}
 get(pk:string,now=Date.now()){const e=this.entries.get(pk);if(e&&(now<e.stored||now-e.stored>=CACHE_TTL)){this.remove(pk);return undefined}return e}
 remove(pk:string){const e=this.entries.get(pk);if(e){this.entries.delete(pk);this.release(e.handle)}}
 retain(keys:readonly string[]){for(const pk of this.entries.keys())if(!keys.includes(pk))this.remove(pk)}
 clear(){this.retain([])}
 put(e:Entry,keep:readonly string[]){
  this.remove(e.pk);this.entries.set(e.pk,e);
  while(this.entries.size>CACHE_COUNT||[...this.entries.values()].reduce((sum,x)=>sum+x.bytes,0)>CACHE_BYTES){
   const candidate=[...this.entries.keys()].find(pk=>pk!==e.pk&&!keep.includes(pk))??[...this.entries.keys()].find(pk=>pk!==e.pk);
   if(!candidate){this.remove(e.pk);break}this.remove(candidate)
  }
 }
}
