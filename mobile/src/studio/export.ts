import {duration,validProject,type Project} from './model.ts';
import {defaultEffects,outputDuration} from './effects.ts';
import {defaultMix} from './audio.ts';
export const EXPORT_MAX_BYTES=100_000_000,EXPORT_MAX_MS=240000,EXPORT_WIDTH=720,EXPORT_HEIGHT=1280;
export type ExportResult={handle:string;bytes:number;durationMs:number;width:number;height:number;cover:string};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const integer=(v:unknown,a:number,b:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=a&&v<=b;
export function exportDescriptor(p:Project,account:string,handle:string){
 if(!validProject(p,account)||!p.clips.length||!validExportHandle(account,handle))throw Error('Invalid export project');
 const json=JSON.stringify({account,handle,clips:p.clips.map(({handle,startMs,endMs})=>({handle,startMs,endMs})),layers:p.layers??[],audio:p.audio??defaultMix(),effects:p.effects??defaultEffects(),durationMs:duration(p),outputMs:outputDuration(p)});
 if(json.length>16000)throw Error('Export descriptor too large');
 return json;
}
export function validExportHandle(account:string,handle:string){return /^[1-9]\d{0,19}$/.test(account)&&handle.startsWith(account+'_')&&/^[a-f0-9]{32}$/.test(handle.slice(account.length+1))}
export function validExportResult(value:unknown,account:string,handle:string,expectedMs:number):value is ExportResult{
 return object(value)&&validExportHandle(account,handle)&&value.handle===handle&&integer(value.bytes,1,EXPORT_MAX_BYTES)&&integer(value.durationMs,1,EXPORT_MAX_MS+500)&&Math.abs(value.durationMs-expectedMs)<=Math.max(500,expectedMs*.015)&&value.width===EXPORT_WIDTH&&value.height===EXPORT_HEIGHT&&typeof value.cover==='string'&&value.cover.length<=700000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value.cover)
}
export function validExportProgress(v:unknown):v is number{return integer(v,0,100)}
