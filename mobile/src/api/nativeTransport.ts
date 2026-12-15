import { requireOptionalNativeModule } from 'expo';
import { normalizeOrigin } from '../config';
import { ApiError } from './client';
import type { NativeRequest } from '../auth/session';
type Reply={status:number;contentType:string;body:string};
type Bridge={randomAttemptKey():Promise<string>;secureRequest(url:string,method:string,headers:Record<string,string>,body:string|null):Promise<Reply>};
export async function nativeAttemptKey(){
 const module=requireOptionalNativeModule<Bridge>('MayuricMedia');
 const key=await module?.randomAttemptKey();
 if(typeof key!=='string'||!/^[a-f0-9]{32}$/.test(key))throw new Error('Updated native development build required');
 return key;
}
export function nativeTransport(rawOrigin:string):NativeRequest{
 const origin=normalizeOrigin(rawOrigin);if(!origin)throw new Error('Configure staging API first');
 return async(action,method,params,body,headers)=>{
  const module=requireOptionalNativeModule<Bridge>('MayuricMedia');
  if(!module?.secureRequest)throw new Error('Install an updated native development build');
  const url=new URL('/api.php',origin);url.searchParams.set('a',action);
  for(const [k,v] of Object.entries(params)){if(k==='a')throw new Error('Invalid parameter');url.searchParams.set(k,v)}
  let result:Reply;
  try{result=await module.secureRequest(url.href,method,{Accept:action==='p_media'?'image/jpeg, image/webp':'application/json','Cache-Control':'no-store','X-Req':'1','X-Mayuric-Native':'1',...(body?{'Content-Type':'application/json'}:{}),...headers},body?JSON.stringify(body):null)}
  catch{throw new ApiError(0,'Secure connection failed. Check your network.')}
  if(result.status<200||result.status>=300)throw new ApiError(result.status,result.status===401?'Invalid credentials or expired session':result.status===409?'Account conflict. Check your account.':result.status===429?'Too many requests. Try later.':result.status===503?'Native API unavailable':'Request failed');
  if(action==='p_media'){
   const mime=result.contentType.split(';')[0]?.toLowerCase().trim();
   if(result.status!==200||!['image/jpeg','image/webp'].includes(mime||'')||result.body.length>700000||! /^[A-Za-z0-9+/]+={0,2}$/.test(result.body))throw new ApiError(0,'Invalid media');
   return {uri:'data:'+mime+';base64,'+result.body};
  }
  if(!result.contentType.toLowerCase().includes('application/json'))throw new ApiError(0,'Unexpected response');
  const data:unknown=JSON.parse(result.body);if(!data||typeof data!=='object'||Array.isArray(data))throw new ApiError(0,'Unexpected response');
  return data as Record<string,unknown>;
 };
}
