'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','posts.js'),'utf8');
const start=source.indexOf('/* Author-only publishing job'),end=source.indexOf('const defaultEdit=',start);
assert(start>=0&&end>start);
const sandbox=vm.createContext({console,assert});
vm.runInContext("let me={id:1},accountGeneration=1,cfg={chunk_bytes:0,enabled:true},draft=null,dialog=null,home=null,lm='chats';\nlet serial=0,requests=[],checkpoints=[],cleared=[],notices=[],disposed=0,restored=null,receipt={committed:false,state:'missing'},createError=null,uploadHook=null,events={};\nconst navigator={onLine:true},window={addEventListener:(k,f)=>events[k]=f};\nconst Q=()=>null,A=()=>[],toast=m=>notices.push(m),error=e=>{throw e},close=()=>{},renderHome=()=>{throw Error('must not navigate to home')};\nconst key=()=>String(++serial).padStart(32,'0'),valid=v=>typeof v==='string'&&/^[A-Za-z0-9]{11}$/.test(v);\nconst localStorage={getItem:()=>null},store=()=>{};\nconst offlineError=e=>!navigator.onLine||/network/i.test(e.message);\nasync function get(a,p){requests.push([a,p.client_key]);return receipt}\nasync function write(a,p){requests.push([a,p.client_key]);if(a==='p_publish_cancel')return receipt.committed?receipt:{committed:false,state:'cancelled'};if(createError)throw createError;assert(checkpoints.some(x=>x.key===p.client_key&&x.committing));return {pk:'AbCdEf12345',state:'published'}}\nasync function persistDraft(id,m){assert.equal(id,me.id);checkpoints.push({key:m.key,committing:m.intent?.committing,token:m.slides[0]?.token})}\nasync function clearDraft(id,k){cleared.push([id,k])}\nasync function restoreDraft(){return restored}\nfunction disposeDraft(){disposed++}\nasync function upload(s,progress){progress(.5);if(uploadHook)await uploadHook();return 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'}\nconst resumeVideo=upload;\n"+source.slice(source.indexOf("function uploadToken("),source.indexOf("async function resumeVideo("))+source.slice(start,end),sandbox);
vm.runInContext("(async function tests(){\n function model(media=false){return {key:key(),details:{caption:'Test'},poll:[],days:0,schedule:'',slides:media?[{video:false,blob:{size:128},token:null,alt:''}]:[],intent:{publishAt:0,committing:false}}}\n function setup(m){draft=m;publishJob=newPublishJob(m,me.id,accountGeneration);return publishJob}\n let m=model(true),j=setup(m);navigator.onLine=false;await runPublishing(j);assert.equal(j.state,'offline');assert.equal(requests.length,0);assert.equal(cleared.length,0);\n navigator.onLine=true;await runPublishing(j);assert.equal(publishJob,null);assert.equal(cleared[0][1],m.key);assert(checkpoints.some(x=>x.token==='aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'));assert.equal(requests.filter(x=>x[0]==='p_create').length,1);\n console.log('PASS offline pending post resumes with staged checkpoint and original key');\n m=model();j=setup(m);createError=Error('Network error');await runPublishing(j);assert.equal(j.state,'offline');assert(m.intent.committing);const sameKey=m.key;\n receipt={committed:true,pk:'AbCdEf12345',state:'published'};createError=null;const prior=requests.filter(x=>x[0]==='p_create').length;await runPublishing(j);assert.equal(requests.filter(x=>x[0]==='p_create').length,prior);assert.equal(cleared.at(-1)[1],sameKey);\n console.log('PASS lost publish acknowledgement reconciles receipt without replay');\n receipt={committed:false,state:'missing'};m=model(true);j=setup(m);const original=m.key;await returnPublishDraft(j);assert.equal(publishJob,null);assert.notEqual(m.key,original);assert.equal(m.intent,null);assert.equal(m.slides.length,1);assert.equal(draft,m);assert(requests.some(x=>x[0]==='p_publish_cancel'&&x[1]===original));\n console.log('PASS confirmed cancellation preserves media and rotates fenced key');\n m=model();j=setup(m);navigator.onLine=false;await returnPublishDraft(j);assert.equal(publishJob,j);assert(m.intent);assert.equal(j.state,'failed');navigator.onLine=true;\n console.log('PASS offline cancellation cannot claim unconfirmed success');\n m=model(true);j=setup(m);const before=requests.filter(x=>x[0]==='p_create').length;uploadHook=async()=>{accountGeneration++;stopPublishing();me={id:2}};await runPublishing(j);assert.equal(publishJob,null);assert.equal(requests.filter(x=>x[0]==='p_create').length,before);assert.equal(m.slides[0].token,null);uploadHook=null;\n console.log('PASS account change rejects late upload without publishing');\n draft=null;restored=model();const recovered=await recoverPublishing();assert.equal(recovered.state,'recovered');assert.equal(recovered.account,2);assert.equal(requests.filter(x=>x[0]==='p_create').length,before);\n console.log('PASS recovered publishing intent requires explicit retry');\n})()",sandbox).catch(e=>{console.error(e);process.exitCode=1});
const storage=vm.createContext({console,assert,Blob,ArrayBuffer});
const storageStart=source.indexOf('async function draftEncodeBlob('),storageEnd=source.indexOf('function persistDraft(',storageStart);
assert(storageStart>=0&&storageEnd>storageStart);
vm.runInContext(`
let draftBinary=false, calls=[], mode='fallback';
async function draftOp(type,id,value){
 calls.push({type,id,value});
 if(mode==='unavailable'||(mode==='fallback'&&value.slides[0].blob instanceof Blob))throw Error('Storage write rejected');
 if(mode==='quota'){const e=Error('Quota exceeded');e.name='QuotaExceededError';throw e}
 return true;
}
`+source.slice(storageStart,storageEnd)+`
(async()=>{
 const photo=new Blob(['image-bytes'],{type:'image/jpeg'}),cover=new Blob(['cover'],{type:'image/png'});
 const snapshot={key:'attempt',intent:{committing:false,publishAt:0},slides:[{blob:photo,original:photo,poster:cover,alt:'sample',token:'stage'}]};
 await putDraftSnapshot(19,snapshot);
 assert.equal(calls.length,2);assert(calls.every(c=>c.id===19));
 const stored=calls[1].value;assert(stored.slides[0].blob.bytes instanceof ArrayBuffer);
 assert.equal(stored.slides[0].blob,stored.slides[0].original);assert.equal(stored.key,'attempt');
 assert.equal(stored.slides[0].token,'stage');assert.equal(await draftDecodeBlob(stored.slides[0].blob).text(),'image-bytes');
 assert.equal(await draftDecodeBlob(stored.slides[0].poster).text(),'cover');
 assert.equal(draftDecodeBlob(photo),photo);assert.equal(snapshot.slides[0].blob,photo);
 console.log('PASS binary draft fallback retains original media, poster, attempt and account key');
 mode='unavailable';await assert.rejects(putDraftSnapshot(19,snapshot),/Storage write rejected/);
 console.log('PASS failed binary storage never claims durable checkpoint');
 mode='quota';draftBinary=false;const n=calls.length;await assert.rejects(putDraftSnapshot(19,snapshot),/Quota exceeded/);assert.equal(calls.length,n+1);
 console.log('PASS quota failure is not bypassed by alternate encoding');
})()
`,storage).catch(e=>{console.error(e);process.exitCode=1});
