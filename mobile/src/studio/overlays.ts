import type {Project} from './model.ts';
export const MAX_LAYERS=8,MAX_TEXT=120,MIN_LAYER_MS=100;
export const FONTS=['classic','bold','serif','mono','italic'] as const;
export const COLORS=['#FFFFFF','#000000','#FFDD44','#FF6688','#60D5FF','#75E6A4'] as const;
export const BACKGROUNDS=['transparent','#000000','#FFFFFF','#D62E60','#1856A6'] as const;
export const STICKERS=['❤️','⭐','🔥','✨','🎉','😎','🌈','💯','🦚','🎵'] as const;
export type Layer={id:number;kind:'text'|'sticker';text:string;font:typeof FONTS[number];color:typeof COLORS[number];background:typeof BACKGROUNDS[number];x:number;y:number;scale:number;rotation:number;startMs:number;endMs:number};
export type Transform=Pick<Layer,'x'|'y'|'scale'|'rotation'>;
export type Touch={id:string|number;x:number;y:number};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const num=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const int=(v:unknown,min:number,max:number):v is number=>num(v,min,max)&&Number.isInteger(v);
const has=<T extends string>(items:readonly T[],v:unknown):v is T=>typeof v==='string'&&(items as readonly string[]).includes(v);
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v));
const round=(v:number)=>Math.round(v*10000)/10000;
const total=(p:Project)=>p.clips.reduce((n,c)=>n+c.endMs-c.startMs,0);
const rotation=(n:number)=>((n+180)%360+360)%360-180;
export function validLayer(v:unknown,duration:number):v is Layer{
 if(!object(v)||Object.keys(v).sort().join(',')!=='background,color,endMs,font,id,kind,rotation,scale,startMs,text,x,y')return false;
 if(!int(v.id,1,1000000)||!has(FONTS,v.font)||!has(COLORS,v.color)||!has(BACKGROUNDS,v.background)||!num(v.x,0.05,0.95)||!num(v.y,0.05,0.95)||!num(v.scale,.25,3)||!num(v.rotation,-180,180)||!int(v.startMs,0,duration)||!int(v.endMs,0,duration)||v.endMs-v.startMs<MIN_LAYER_MS)return false;
 return v.kind==='text'?typeof v.text==='string'&&[...v.text].length<=MAX_TEXT&&!!v.text.trim()&&!/[\u0000-\u0008\u000b-\u001f\u007f]/.test(v.text):v.kind==='sticker'&&has(STICKERS,v.text);
}
export function validLayers(v:unknown,duration:number):v is Layer[]{
 return Array.isArray(v)&&v.length<=MAX_LAYERS&&v.every(x=>validLayer(x,duration))&&new Set(v.map(x=>x.id)).size===v.length;
}
export function reconcileLayers(p:Project):Project{
 if(p.layers===undefined)return p;
 const length=total(p);
 const layers=p.layers.flatMap(layer=>{const endMs=Math.min(layer.endMs,length);return endMs-layer.startMs>=MIN_LAYER_MS?[{...layer,endMs}]:[]});
 return {...p,layers};
}
export function createLayer(p:Project,kind:Layer['kind'],text:string,position:number):Project{
 const layers=p.layers??[],length=total(p);
 if(length<MIN_LAYER_MS||layers.length>=MAX_LAYERS||!Number.isFinite(position))throw Error('Add a video and keep at most eight overlay layers');
 const startMs=clamp(Math.round(position),0,length-MIN_LAYER_MS),id=Math.max(0,...layers.map(l=>l.id))+1;
 const layer:Layer={id,kind,text,font:'classic',color:'#FFFFFF',background:'transparent',x:.5,y:.4,scale:1,rotation:0,startMs,endMs:Math.min(length,startMs+3000)};
 if(!validLayer(layer,length))throw Error('Invalid overlay');
 return {...p,layers:[...layers,layer]};
}
export function updateLayer(p:Project,id:number,patch:Partial<Omit<Layer,'id'|'kind'>>):Project{
 const layers=p.layers??[],old=layers.find(l=>l.id===id);
 if(!old)throw Error('Overlay unavailable');
 const next={...old,...patch,id:old.id,kind:old.kind};
 if(!validLayer(next,total(p)))throw Error('Invalid overlay content, transform or timing');
 return {...p,layers:layers.map(l=>l.id===id?next:l)};
}
export function deleteLayer(p:Project,id:number):Project{return {...p,layers:(p.layers??[]).filter(l=>l.id!==id)}}
export function moveLayer(p:Project,id:number,direction:-1|1):Project{
 const layers=[...(p.layers??[])],index=layers.findIndex(l=>l.id===id),to=index+direction;
 if(index<0||to<0||to>=layers.length)return p;
 [layers[index],layers[to]]=[layers[to]!,layers[index]!];return {...p,layers};
}
export function visibleLayers(p:Project,position:number):Layer[]{return (p.layers??[]).filter(l=>position>=l.startMs&&position<l.endMs)}
export function gestureTransform(base:Transform,from:Touch[],to:Touch[],width:number,height:number):Transform{
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0||from.length<1||from.length>2||from.length!==to.length||from.some((p,i)=>p.id!==to[i]?.id)||[...from,...to].some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))return base;
 const center=(points:Touch[])=>({x:points.reduce((n,p)=>n+p.x,0)/points.length,y:points.reduce((n,p)=>n+p.y,0)/points.length});
 const a=center(from),b=center(to);let scale=base.scale,angle=base.rotation;
 if(from.length===2){
  const f=from[0]!,g=from[1]!,h=to[0]!,i=to[1]!,dx=g.x-f.x,dy=g.y-f.y,ex=i.x-h.x,ey=i.y-h.y;
  const d=Math.hypot(dx,dy),e=Math.hypot(ex,ey);
  if(d>=8&&e>=8){scale=clamp(base.scale*e/d,.25,3);angle=rotation(base.rotation+(Math.atan2(ey,ex)-Math.atan2(dy,dx))*180/Math.PI)}
 }
 return {x:round(clamp(base.x+(b.x-a.x)/width,.05,.95)),y:round(clamp(base.y+(b.y-a.y)/height,.05,.95)),scale:round(scale),rotation:round(angle)};
}
