import { normalizeOrigin } from '../config.ts';
import { ApiError } from '../api/client.ts';
import type { SessionEnvelope } from './envelope.ts';
export type TokenPair = { account_id:string; access_token:string; refresh_token:string; expires_in:number };
type Vault = { installation?():Promise<string>; read(origin:string):Promise<SessionEnvelope|null>; write(value:SessionEnvelope):Promise<void>; clear():Promise<void> };
export type NativeRequest = (action:string, method:'GET'|'POST', params:Record<string,string>, body:Record<string,string|number|boolean>|null, headers:Record<string,string>,signal?:AbortSignal)=>Promise<Record<string,unknown>>;
const id = (s:unknown):s is string => typeof s==='string'&&/^[1-9]\d{0,19}$/.test(s);
function pair(x:Record<string,unknown>):TokenPair{
 if(!id(x.account_id)||typeof x.access_token!=='string'||!/^a\.[a-f0-9]{64}$/.test(x.access_token)||typeof x.refresh_token!=='string'||!/^r\.[a-f0-9]{64}$/.test(x.refresh_token)||typeof x.expires_in!=='number'||!Number.isInteger(x.expires_in)||x.expires_in<1||x.expires_in>900)throw new Error('Invalid authentication response');
 return x as TokenPair;
}
export function createSession(rawOrigin:string, vault:Vault, request:NativeRequest,discard?:(value:Record<string,unknown>)=>void){
 const origin=normalizeOrigin(rawOrigin);if(!origin)throw new Error('Configure staging API first');
 let current:TokenPair|null=null, generation=0, expiresAt=0, logoutPending=false, serial:Promise<unknown>=Promise.resolve();
 const enqueue=<T>(fn:()=>Promise<T>):Promise<T>=>{const work=serial.then(fn,fn);serial=work.catch(()=>{});return work};
 const headers=(account:string)=>({'X-Mayuric-Account':account});
 const clear=async()=>{current=null;expiresAt=0;generation++;await vault.clear()};
 async function adopt(value:TokenPair,expected?:string){
  if(expected&&value.account_id!==expected){await clear();throw new ApiError(409,'Account changed')}
  try{await vault.write({version:1,origin:origin!,accountId:value.account_id,refreshToken:value.refresh_token})}catch(e){try{await request('m_logout','POST',{}, {refresh_token:value.refresh_token},headers(value.account_id))}catch{}await clear();throw e}
  if(!current||current.account_id!==value.account_id)generation++;
  current=value;expiresAt=Date.now()+value.expires_in*1000;return value.account_id;
 }
 async function rotate(saved:SessionEnvelope){
  try{return await adopt(pair(await request('m_refresh','POST',{}, {refresh_token:saved.refreshToken},headers(saved.accountId))),saved.accountId)}
  catch(e){if(e instanceof ApiError&&e.status===401)await clear();throw e}
 }
 const snapshot=()=>current&&!logoutPending?{id:current.account_id,generation}:null;
 const reads=new Set(['me','p_config','p_feed','p_reels','p_reels_recent','p_reel_get','p_get','p_reel_data_export','m_feed_status','profile','p_user','p_cmt_list','p_media','p_publish_status','p_chunk_status']);
 const writes=new Set(['p_react','p_cmt_add','follow','p_up','p_create','p_publish_cancel','p_chunk_start','p_chunk_put','p_chunk_finish','p_chunk_cancel']);
 const keys:Record<string,string[]>={p_feed:['cursor'],p_reels:['cursor'],p_reels_recent:['cursor'],p_get:['pk'],p_reel_get:['pk'],p_reel_data_export:['section','cursor'],profile:['u'],p_user:['u','kind','cursor'],p_cmt_list:['pk','parent','before'],p_media:['pk','pos','v','account','reel','reel_check'],p_publish_status:['client_key'],p_chunk_status:['token']};
 return {
  snapshot,
  restore:()=>enqueue(async()=>{if(current)return current.account_id;const saved=await vault.read(origin);return saved?rotate(saved):null}),
  authenticate:(signup:boolean,username:string,password:string,name='')=>enqueue(async()=>{if(current||await vault.read(origin))throw new Error('Sign out of the previous account first');const installation=signup?undefined:await vault.installation?.().catch(()=>undefined);return adopt(pair(await request(signup?'m_signup':'m_login','POST',{}, {username,password,...(signup?{name}:{}),...(installation?{installation}:{})},{})))}),
  logout:()=>{
   if(logoutPending)return Promise.reject(new Error('Sign out already in progress'));
   // Invalidate all reads initiated before logout, including in-flight responses.
   logoutPending=true;generation++;
   return enqueue(async()=>{try{const saved=await vault.read(origin);if(saved)await request('m_logout','POST',{}, {refresh_token:saved.refreshToken},headers(saved.accountId));await clear()}finally{logoutPending=false}});
  },
  read:(action:string,params:Record<string,string>={},signal?:AbortSignal)=>execute(action,params,null,signal),
  write:(action:string,body:Record<string,string|number|boolean>,signal?:AbortSignal)=>execute(action,{},body,signal)
 };
 function execute(action:string,params:Record<string,string>,body:Record<string,string|number|boolean>|null,signal?:AbortSignal){const requested=snapshot();return enqueue(async()=>{
   if(body?!writes.has(action):!reads.has(action)||Object.entries(params).some(([k,v])=>!keys[action]?.includes(k)||typeof v!=='string'||v.length>2048))throw new Error('Unsupported read');
   const account=snapshot();if(!requested||!account||!current)throw new ApiError(requested?409:401,requested?'Request no longer current':'Sign in required');if(account.id!==requested.id||account.generation!==requested.generation)throw new ApiError(409,'Request no longer current');
   if(signal?.aborted)throw new ApiError(0,'Request cancelled');
   async function renew(){const saved=await vault.read(origin!);if(!saved||saved.accountId!==account!.id)throw new ApiError(401,'Sign in required');await rotate(saved)}
   if(Date.now()>=expiresAt-30000)await renew();
   if(snapshot()?.generation!==account.generation||signal?.aborted)throw new ApiError(409,'Request no longer current');
   const call=()=>request(action,body?'POST':'GET',params,body,{...headers(account.id),...(action.startsWith('p_')?{'X-Posts-Account':account.id}:{}),Authorization:'Bearer '+current!.access_token},signal);
   let data:Record<string,unknown>;try{data=await call()}catch(e){if(body||!(e instanceof ApiError)||e.status!==401||signal?.aborted)throw e;await renew();if(snapshot()?.generation!==account.generation||signal?.aborted)throw new ApiError(409,'Request no longer current');data=await call()}
   if(signal?.aborted||snapshot()?.generation!==account.generation){discard?.(data);throw new ApiError(409,'Request no longer current');}
   if(action==='me'&&String((data.me as {id?:unknown}|null)?.id)!==account.id){await clear();throw new ApiError(409,'Account changed')}
   return data;
  })}
}
