import {ApiError} from '../api/client.ts';
import {chunkPlan,validateUploadStatus} from '../gallery/model.ts';
import {receipt} from '../publish/recovery.ts';
import {publishPayload,sameMedia,type PublishMedia,type ReelPublishDraft} from './publishModel.ts';
import type {UploadSession} from '../gallery/upload.ts';
function check(signal?:AbortSignal){if(signal?.aborted)throw Error('Publishing paused')}
export async function publishReel(session:UploadSession,d:ReelPublishDraft,inspect:()=>Promise<PublishMedia>,progress:(percent:number,label:string)=>void,signal?:AbortSignal){
 check(signal);
 // Resolve a lost commit response before touching local files or configuration.
 const before=receipt(await session.read('p_publish_status',{client_key:d.key},signal));check(signal);
 if(before.done){progress(100,'Already published');return before.pk}
 if(before.state==='cancelled')throw Error('Attempt cancelled. Clear it before starting another.');
 const cfg=await session.read('p_config',{},signal);check(signal);
 if(cfg.enabled!==true||cfg.native_gallery!==true||cfg.reels!==true)throw Error('Native Reel publishing disabled on this server');
 const chunkSize=cfg.chunk_bytes;
 if(typeof chunkSize!=='number'||typeof cfg.video_bytes!=='number'||!Number.isSafeInteger(cfg.video_bytes)||cfg.video_bytes<=0||d.media.bytes>cfg.video_bytes||typeof cfg.video_seconds!=='number'||!Number.isSafeInteger(cfg.video_seconds)||cfg.video_seconds<=0||d.media.durationMs>cfg.video_seconds*1000)throw Error('Rendered video exceeds server limits');
 chunkPlan(0,d.media.bytes,chunkSize);
 let status:Record<string,unknown>;
 try{status=await session.read('p_chunk_status',{token:d.token},signal)}
 catch(e){if(!(e instanceof ApiError)||e.status!==404)throw e;check(signal);if(!sameMedia(await inspect(),d.media))throw Error('Saved media changed');check(signal);await session.write('p_chunk_start',{token:d.token,total:d.media.bytes},signal);status=await session.read('p_chunk_status',{token:d.token},signal)}
 check(signal);let state=validateUploadStatus(status,d.media.bytes,chunkSize);
 progress(Math.floor(state.offset/d.media.bytes*90),'Uploading video');
 if(!state.staged){
  if(!sameMedia(await inspect(),d.media))throw Error('Saved media changed');check(signal);
  while(!state.complete){
   check(signal);const result=await session.write('p_chunk_put',{token:d.token,handle:d.media.handle,offset:state.offset,size:state.size,studio:true},signal);
   const next=chunkPlan(result.received,d.media.bytes,chunkSize);
   if(next.offset!==state.offset+state.size)throw Error('Upload acknowledgement changed; resume from server status');
   state={...next,staged:false};progress(Math.floor(state.offset/d.media.bytes*90),'Uploading video');
  }
  check(signal);progress(92,'Uploading rendered cover');
  const staged=await session.write('p_chunk_finish',{token:d.token,handle:d.media.handle,studio:true},signal);
  if(staged.token!==d.token)throw Error('Cover or video staging unconfirmed');
 }
 check(signal);progress(96,'Publishing Reel');
 await session.write('p_create',publishPayload(d),signal);
 check(signal);const final=receipt(await session.read('p_publish_status',{client_key:d.key},signal));check(signal);
 if(!final.done||final.state==='cancelled')throw Error('Publish unconfirmed; resume the same attempt');
 progress(100,'Published');return final.pk;
}
export async function cancelReel(session:UploadSession,d:ReelPublishDraft,signal?:AbortSignal){
 check(signal);const result=receipt(await session.write('p_publish_cancel',{client_key:d.key},signal));check(signal);
 if(!result.done){if(result.state!=='cancelled')throw Error('Cancellation unconfirmed');await session.write('p_chunk_cancel',{token:d.token},signal);check(signal)}
 return result;
}
