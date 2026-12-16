import type {Clip,Project} from './model.ts';
import {duration,MIN_CLIP_MS,MAX_MS} from './model.ts';
export const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
export function timelineSegments(project:Project){
 let offset=0;return project.clips.map(clip=>{const start=offset;offset+=clip.endMs-clip.startMs;return {clip,start,end:offset}})
}
export function locateTimeline(project:Project,position:number){
 if(!Number.isFinite(position)||!project.clips.length)return null;
 const total=duration(project),p=clamp(Math.round(position),0,total);
 const segment=timelineSegments(project).find(s=>p<s.end)??timelineSegments(project).at(-1)!;
 return {id:segment.clip.id,offsetMs:p,sourceMs:segment.clip.startMs+p-segment.start};
}
export function scrubPosition(x:number,width:number,total:number){
 if(!Number.isFinite(x)||!Number.isFinite(width)||width<=0||!Number.isFinite(total)||total<0)return 0;
 return Math.round(clamp(x/width,0,1)*total);
}
export function zoomScale(start:number,ratio:number){
 if(!Number.isFinite(start)||!Number.isFinite(ratio)||ratio<=0)return 1;
 return clamp(start*ratio,1,6);
}
export function trimBounds(project:Project,clip:Clip,edge:'start'|'end',deltaMs:number){
 const source=project.sources.find(s=>s.handle===clip.handle);if(!source||!Number.isFinite(deltaMs))return {startMs:clip.startMs,endMs:clip.endMs};
 const remaining=MAX_MS-duration(project)+(clip.endMs-clip.startMs),delta=Math.round(deltaMs);
 return edge==='start'?{startMs:clamp(clip.startMs+delta,Math.max(0,clip.endMs-remaining),clip.endMs-MIN_CLIP_MS),endMs:clip.endMs}:{startMs:clip.startMs,endMs:clamp(clip.endMs+delta,clip.startMs+MIN_CLIP_MS,Math.min(source.durationMs,clip.startMs+remaining))};
}
export function frameTimes(clip:Clip,count=3){
 const n=clamp(Math.floor(Number.isFinite(count)?count:3),1,4),length=clip.endMs-clip.startMs;
 return Array.from({length:n},(_,i)=>Math.min(clip.endMs-1,clip.startMs+Math.floor(length*(i+.5)/n)));
}
export function previewDescriptor(project:Project,account:string,positionMs:number,ticket:number){
 return JSON.stringify({account,clips:project.clips.map(({handle,startMs,endMs})=>({handle,startMs,endMs})),positionMs:clamp(Math.round(positionMs),0,duration(project)),ticket,...(project.audio?{audio:project.audio}:{}),...(project.effects?{effects:project.effects}:{})})
}
