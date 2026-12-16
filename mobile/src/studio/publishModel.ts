import {validExportHandle,type ExportResult} from './export.ts';
export const MAX_PUBLISH_BYTES=24_000_000,MAX_PUBLISH_MS=120000;
export type PublishMedia={handle:string;bytes:number;durationMs:number;sha256:string;coverSha256:string};
export type ReelPublishDraft={version:1;key:string;token:string;caption:string;audience:0|1|2;media:PublishMedia;created:number};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const key=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export function validCaption(v:unknown):v is string{
 return typeof v==='string'&&[...v].length<=1000&&!/[\u0000-\u0008\u000b-\u001f\u007f]/.test(v)&&(v.match(/#[\p{L}\p{M}\p{N}_]+/gu)?.length??0)<=30&&(v.match(/@[A-Za-z0-9_]+/g)?.length??0)<=20&&(v.match(/https?:\/\//gi)?.length??0)<=8;
}
export function validPublishMedia(v:unknown,account:string):v is PublishMedia{
 return object(v)&&Object.keys(v).sort().join(',')==='bytes,coverSha256,durationMs,handle,sha256'&&typeof v.handle==='string'&&validExportHandle(account,v.handle)&&integer(v.bytes,1,MAX_PUBLISH_BYTES)&&integer(v.durationMs,125,MAX_PUBLISH_MS)&&digest(v.sha256)&&digest(v.coverSha256)
}
export function validReelPublishDraft(v:unknown,account:string):v is ReelPublishDraft{
 return object(v)&&Object.keys(v).sort().join(',')==='audience,caption,created,key,media,token,version'&&v.version===1&&key(v.key)&&key(v.token)&&v.key!==v.token&&validCaption(v.caption)&&(v.audience===0||v.audience===1||v.audience===2)&&validPublishMedia(v.media,account)&&integer(v.created,1,Number.MAX_SAFE_INTEGER)
}
export function publishableExport(v:ExportResult,account:string){return validExportHandle(account,v.handle)&&integer(v.bytes,1,MAX_PUBLISH_BYTES)&&integer(v.durationMs,125,MAX_PUBLISH_MS)&&v.width===720&&v.height===1280&&v.cover.length<=682700&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(v.cover)}
export function sameMedia(a:PublishMedia,b:PublishMedia){return a.handle===b.handle&&a.bytes===b.bytes&&a.durationMs===b.durationMs&&a.sha256===b.sha256&&a.coverSha256===b.coverSha256}
export function publishPayload(d:ReelPublishDraft){return {client_key:d.key,caption:d.caption,audience:d.audience,token:d.token}}
export function sameDraft(a:ReelPublishDraft,b:ReelPublishDraft){return a.key===b.key&&a.token===b.token&&a.caption===b.caption&&a.audience===b.audience&&a.created===b.created&&sameMedia(a.media,b.media)}

// Never silently replace an unreadable or differently scoped pending attempt.
export function decodeReelRecovery(raw:string|null,origin:string,account:string):ReelPublishDraft|null{
 if(raw===null)return null;
 let value:unknown;try{value=JSON.parse(raw)}catch{throw Error('Pending Reel recovery is unavailable. Sign out to clear private data.')}
 if(!object(value)||value.origin!==origin||value.account!==account||!validReelPublishDraft(value.value,account))throw Error('Pending Reel recovery is unavailable. Sign out to clear private data.');
 return value.value;
}
