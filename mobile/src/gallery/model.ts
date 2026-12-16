export type GalleryAsset={handle:string;kind:'image'|'source';bytes:number};
export type GalleryItem=GalleryAsset&{token:string;staged:boolean};
export type GalleryDraft={key:string;caption:string;audience:0|1|2;items:GalleryItem[]};
const key=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
export function validAsset(x:unknown,account:string):x is GalleryAsset{
 if(!obj(x)||!/^[1-9]\d{0,19}$/.test(account))return false;
 return typeof x.handle==='string'&&x.handle.startsWith(account+'_')&&key(x.handle.slice(account.length+1))&&(x.kind==='image'||x.kind==='source')&&typeof x.bytes==='number'&&Number.isSafeInteger(x.bytes)&&x.bytes>0&&x.bytes<=(x.kind==='image'?5000000:24000000)
}
export function validAssets(x:unknown,account:string):x is GalleryAsset[]{
 return Array.isArray(x)&&x.length<=5&&x.every(v=>validAsset(v,account))&&new Set(x.map(v=>v.handle)).size===x.length&&x.reduce((sum,v)=>sum+v.bytes,0)<=50000000
}
export function validGalleryDraft(x:unknown,account:string):x is GalleryDraft{
 if(!obj(x)||!key(x.key)||typeof x.caption!=='string'||[...x.caption].length>1000||![0,1,2].includes(Number(x.audience))||typeof x.audience!=='number'||!validAssets(x.items,account))return false;
 const items=x.items as GalleryItem[];
 return items.length>0&&items.every(v=>key(v.token)&&typeof v.staged==='boolean')&&new Set(items.map(v=>v.token)).size===items.length
}
export function chunkPlan(received:unknown,total:number,chunkSize:number){
 if(!Number.isSafeInteger(total)||total<=0||total>24000000||!Number.isSafeInteger(chunkSize)||chunkSize<65536||chunkSize>524288||typeof received!=='number'||!Number.isSafeInteger(received)||received<0||received>total||received!==total&&received%chunkSize!==0)throw Error('Upload state changed; cancel this attempt before restarting');
 return {offset:received,size:Math.min(chunkSize,total-received),complete:received===total}
}
export function validateUploadStatus(value:Record<string,unknown>,total:number,chunkSize:number){
 if(value.total!==total||typeof value.completed!=='boolean')throw Error('Unexpected upload status');
 const plan=chunkPlan(value.received,total,chunkSize);if(value.completed&&!plan.complete)throw Error('Invalid completed upload');
 return {...plan,staged:value.completed}
}
export function galleryPayload(d:GalleryDraft){return {client_key:d.key,caption:d.caption,audience:d.audience,tokens:d.items.map(x=>x.token).join(',')}}
