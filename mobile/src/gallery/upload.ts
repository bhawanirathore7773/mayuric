import {ApiError} from '../api/client.ts';
import {chunkPlan,validateUploadStatus,type GalleryItem} from './model.ts';
export type UploadSession={
 read:(action:string,params:Record<string,string>,signal?:AbortSignal)=>Promise<Record<string,unknown>>;
 write:(action:string,body:Record<string,string|number|boolean>,signal?:AbortSignal)=>Promise<Record<string,unknown>>;
};
function check(signal?:AbortSignal){if(signal?.aborted)throw Error('Upload paused')}
export async function stageGalleryItem(session:UploadSession,item:GalleryItem,chunkSize:number,onProgress:(n:number,total:number)=>void,signal?:AbortSignal){
 check(signal);
 if(item.staged){onProgress(item.bytes,item.bytes);return}
 if(item.kind==='image'){
  const r=await session.write('p_up',{attempt:item.token,handle:item.handle},signal);
  if(r.token!==item.token)throw Error('Image upload receipt mismatch');
  check(signal);onProgress(item.bytes,item.bytes);return
 }
 chunkPlan(0,item.bytes,chunkSize);
 let status:Record<string,unknown>;
 try{status=await session.read('p_chunk_status',{token:item.token},signal)}
 catch(e){
  if(!(e instanceof ApiError)||e.status!==404)throw e;
  check(signal);await session.write('p_chunk_start',{token:item.token,total:item.bytes},signal);
  status=await session.read('p_chunk_status',{token:item.token},signal)
 }
 let state=validateUploadStatus(status,item.bytes,chunkSize);onProgress(state.offset,item.bytes);
 if(state.staged)return;
 while(!state.complete){
  check(signal);
  const result=await session.write('p_chunk_put',{token:item.token,handle:item.handle,offset:state.offset,size:state.size},signal);
  const next=chunkPlan(result.received,item.bytes,chunkSize);
  if(next.offset!==state.offset+state.size)throw Error('Server did not acknowledge the expected chunk. Retry from status.');
  state={...next,staged:false};onProgress(state.offset,item.bytes)
 }
 check(signal);
 const result=await session.write('p_chunk_finish',{token:item.token,handle:item.handle},signal);
 if(result.token!==item.token)throw Error('Video upload receipt mismatch');
 check(signal)
}
