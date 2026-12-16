import test from 'node:test';
import assert from 'node:assert/strict';
import {validAsset,validAssets,validGalleryDraft,chunkPlan,validateUploadStatus,galleryPayload} from '../src/gallery/model.ts';
import {stageGalleryItem} from '../src/gallery/upload.ts';
import {ApiError} from '../src/api/client.ts';
const asset={handle:'42_'+'a'.repeat(32),kind:'source',bytes:700000},item={...asset,token:'b'.repeat(32),staged:false},size=524288;
test('gallery handles, aggregate bounds and selection ownership',()=>{
 assert(validAsset(asset,'42'));assert(!validAsset(asset,'43'));assert(!validAsset({...asset,handle:'42_../private'},'42'));
 assert(!validAssets([asset,asset],'42'));assert(!validAssets(Array.from({length:3},(_,i)=>({...asset,handle:'42_'+String(i).repeat(32),bytes:24000000})),'42'));
 const draft={key:'c'.repeat(32),caption:'Hello',audience:1,items:[item]};
 assert(validGalleryDraft(draft,'42'));assert(!validGalleryDraft({...draft,items:[item,{...item,handle:'42_'+'d'.repeat(32)}]},'42'));
 assert.equal(galleryPayload(draft).tokens,item.token)
});
test('server chunk offsets, caps and completed flags fail closed',()=>{
 assert.deepEqual(chunkPlan(524288,700000,size),{offset:524288,size:175712,complete:false});
 assert.throws(()=>chunkPlan(2,700000,size));assert.throws(()=>chunkPlan(0,700000,1000));
 assert.throws(()=>validateUploadStatus({total:700000,received:524288,completed:true},700000,size));
 assert.throws(()=>validateUploadStatus({total:700001,received:0,completed:false},700000,size))
});
test('resume after acknowledged chunk without replaying first chunk',async()=>{
 const calls=[];const session={read:async()=>({total:700000,received:524288,completed:false}),write:async(a,b)=>{calls.push([a,b]);return a==='p_chunk_put'?{received:700000}:{token:item.token}}};
 const progress=[];await stageGalleryItem(session,item,size,(n)=>progress.push(n));
 assert.deepEqual(calls.map(x=>x[0]),['p_chunk_put','p_chunk_finish']);assert.equal(calls[0][1].offset,524288);assert.equal(calls[0][1].size,175712);assert.deepEqual(progress,[524288,700000])
});
test('lost finish response resolves from completed receipt without replay',async()=>{
 let writes=0;await stageGalleryItem({read:async()=>({total:700000,received:700000,completed:true}),write:async()=>{writes++;throw Error('unexpected')}},item,size,()=>{});assert.equal(writes,0)
});
test('fresh upload uses status and abort prevents another chunk',async()=>{
 let reads=0;const writes=[];const controller=new AbortController();
 const session={read:async()=>{if(++reads===1)throw new ApiError(404,'missing');return {total:700000,received:0,completed:false}},write:async(a,b)=>{writes.push(a);if(a==='p_chunk_put'){controller.abort();return {received:524288}}return {received:0}}};
 await assert.rejects(stageGalleryItem(session,item,size,()=>{},controller.signal),/paused/);assert.deepEqual(writes,['p_chunk_start','p_chunk_put'])
});
