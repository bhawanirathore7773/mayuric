import {post,type Post} from '../feed/model.ts';
export const MAX_REELS=120,MAX_VIDEO_BYTES=24_000_000;
export type Reel=Pick<Post,'pk'|'username'|'name'|'caption'>;
export function reelPage(raw:unknown):{items:Reel[];cursor:string|null}{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid Reel page');
 const value=raw as Record<string,unknown>;
 if(!Array.isArray(value.items)||value.items.length>12||!(value.cursor===null||typeof value.cursor==='string'&&/^[0-9]{1,10}:[A-Za-z0-9]{11}$/.test(value.cursor)))throw Error('Invalid Reel page');
 const items:Reel[]=[];const seen=new Set<string>();
 for(const rawItem of value.items){
  const p=post(rawItem);
  // Server discovery authorization is mandatory; never expose sensitive/multi-media items.
  if(p.sensitive||p.media.length!==1||p.media[0]?.kind!==1||p.media[0]?.pos!==0||seen.has(p.pk))continue;
  seen.add(p.pk);items.push({pk:p.pk,username:p.username.slice(0,80),name:p.name.slice(0,120),caption:p.caption.slice(0,4000)});
 }
 return {items,cursor:value.cursor as string|null};
}
export function mergeReels(old:Reel[],next:Reel[]):Reel[]{const map=new Map(old.map(p=>[p.pk,p]));for(const p of next)map.set(p.pk,p);return [...map.values()].slice(0,MAX_REELS)}
export function reelMediaParams(pk:string,account:string){if(!/^[A-Za-z0-9]{11}$/.test(pk)||!/^[1-9][0-9]{0,19}$/.test(account))throw Error('Invalid Reel');return {pk,account,pos:'0',v:'feed',reel:'1'}}
export function validHandle(value:unknown,account:string):value is string{return typeof value==='string'&&/^[1-9][0-9]{0,19}_[a-f0-9]{32}$/.test(value)&&value.startsWith(account+'_')}
export function pageIndex(offset:number,height:number,length:number){if(!Number.isFinite(offset)||!Number.isFinite(height)||height<=0||length<1)return 0;return Math.max(0,Math.min(length-1,Math.round(offset/height)))}
export type PlayerState={ticket:number;state:'idle'|'buffering'|'ready'|'playing'|'paused'|'error';positionMs:number;durationMs:number};
export function playerState(raw:unknown,ticket:number):PlayerState|null{if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;const v=raw as Record<string,unknown>;if(v.ticket!==ticket||!['idle','buffering','ready','playing','paused','error'].some(x=>x===v.state)||typeof v.positionMs!=='number'||!Number.isFinite(v.positionMs)||typeof v.durationMs!=='number'||!Number.isFinite(v.durationMs)||v.positionMs<0||v.durationMs<0||v.durationMs>125000||v.positionMs>v.durationMs+1000)return null;return {ticket,state:v.state as PlayerState['state'],positionMs:v.positionMs,durationMs:v.durationMs}}
