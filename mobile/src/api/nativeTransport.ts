import { requireOptionalNativeModule } from 'expo';
import {PermissionsAndroid,Platform} from 'react-native';
import {libraryAccess,libraryAlbums,libraryRows,libraryOffset,PAGE_SIZE,type LibraryAccess} from '../gallery/libraryModel';
import { normalizeOrigin } from '../config';
import { ApiError } from './client';
import type { NativeRequest } from '../auth/session';
import {validAssets,type GalleryAsset} from '../gallery/model';
type Reply={status:number;contentType:string;body:string;revision?:string;bytes?:number};
type Bridge={cancelReelRequest(id:string):Promise<void>;reelResources():Promise<unknown>;videoExists(account:string,handle:string,bytes:number,pk:string,revision:string):Promise<boolean>;libraryPermission():Promise<unknown>;requestLibraryPermission():Promise<unknown>;manageLimitedLibrary():Promise<void>;libraryAlbums():Promise<unknown>;libraryPage(album:string,offset:number,limit:number):Promise<unknown>;libraryPreview(id:string):Promise<string>;importLibrary(account:string,operation:string,ids:string[]):Promise<unknown>;cancelLibraryImport(account:string,operation:string):Promise<void>;randomAttemptKey():Promise<string>;pickGallery(account:string):Promise<unknown>;capturePhoto(account:string):Promise<unknown>;captureVideo(account:string):Promise<unknown>;galleryThumbnail(account:string,kind:string,handle:string):Promise<string>;pickImage(account:string):Promise<string|null>;releaseAsset(kind:string,handle:string):Promise<void>;purgeAssets(kind:string):Promise<void>;secureRequest(url:string,method:string,headers:Record<string,string>,body:string|null):Promise<Reply>};
export async function nativeAttemptKey(){
 const module=requireOptionalNativeModule<Bridge>('MayuricMedia');
 const key=await module?.randomAttemptKey();
 if(typeof key!=='string'||!/^[a-f0-9]{32}$/.test(key))throw new Error('Updated native development build required');
 return key;
}
export async function pickNativeImage(account:string){
 const module=requireOptionalNativeModule<Bridge>('MayuricMedia');if(!module?.pickImage)throw new Error('Install updated native development build');
 const handle=await module.pickImage(account);if(handle!==null&&(!/^[1-9]\d{0,19}_[a-f0-9]{32}$/.test(handle)||!handle.startsWith(account+'_')))throw new Error('Invalid image selection');return handle;
}
export function releaseNativeAsset(kind:'image'|'video'|'source',handle:string){void requireOptionalNativeModule<Bridge>('MayuricMedia')?.releaseAsset?.(kind,handle).catch(()=>{})}
export function purgeNativeAssets(kind:'image'|'video'|'source'){void requireOptionalNativeModule<Bridge>('MayuricMedia')?.purgeAssets?.(kind).catch(()=>{})}
export function discardNativeResponse(data:Record<string,unknown>){if(typeof data.videoHandle==='string')releaseNativeAsset('video',data.videoHandle)}
export async function pickNativeGallery(account:string):Promise<GalleryAsset[]>{
 const bridge=requireOptionalNativeModule<Bridge>('MayuricMedia');if(!bridge?.pickGallery)throw Error('Install the updated development build');
 const items=await bridge.pickGallery(account);
 if(!validAssets(items,account))throw Error('Invalid selected media');
 return items
}
export async function captureNativePhoto(account:string):Promise<GalleryAsset|null>{
 const bridge=requireOptionalNativeModule<Bridge>('MayuricMedia');if(!bridge?.capturePhoto)throw Error('Install the updated development build');
 const item=await bridge.capturePhoto(account);if(item===null)return null;
 if(!validAssets([item],account))throw Error('Invalid captured image');return item as GalleryAsset
}
export async function captureNativeVideo(account:string):Promise<GalleryAsset|null>{
 const bridge=requireOptionalNativeModule<Bridge>('MayuricMedia');if(!bridge?.captureVideo)throw Error('Install the updated development build');
 const item=await bridge.captureVideo(account);if(item===null)return null;
 if(!validAssets([item],account)||(item as GalleryAsset).kind!=='source')throw Error('Invalid recorded video');
 return item as GalleryAsset;
}
export async function nativeGalleryThumbnail(account:string,item:GalleryAsset){
 const bridge=requireOptionalNativeModule<Bridge>('MayuricMedia');if(!bridge?.galleryThumbnail)throw Error('Install updated development build');
 const uri=await bridge.galleryThumbnail(account,item.kind,item.handle);
 if(typeof uri!=='string'||uri.length>700000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(uri))throw Error('Invalid thumbnail');return uri
}
export function nativeTransport(rawOrigin:string):NativeRequest{
 const origin=normalizeOrigin(rawOrigin);if(!origin)throw new Error('Configure staging API first');
 return async(action,method,params,body,headers,signal)=>{
  const module=requireOptionalNativeModule<Bridge>('MayuricMedia');
  if(!module?.secureRequest)throw new Error('Install an updated native development build');
  const url=new URL('/api.php',origin);url.searchParams.set('a',action);
  for(const [k,v] of Object.entries(params)){if(k==='a')throw new Error('Invalid parameter');url.searchParams.set(k,v)}
  const reelVideo=action==='p_media'&&params.reel==='1'&&params.v==='feed'&&!params.reel_check;
  const requestId=reelVideo?await nativeAttemptKey():null;
  if(signal?.aborted)throw new ApiError(0,'Request cancelled');
  const cancel=()=>{if(requestId)void module.cancelReelRequest?.(requestId).catch(()=>{})};
  if(requestId)signal?.addEventListener('abort',cancel,{once:true});
  let result:Reply;
  try{result=await module.secureRequest(url.href,method,{Accept:action==='p_media'&&!params.reel_check?(params.v==='feed'?'video/mp4':'image/jpeg, image/webp'):'application/json','Cache-Control':'no-store','X-Req':'1','X-Mayuric-Native':'1',...(body?{'Content-Type':'application/json'}:{}),...headers,...(requestId?{'X-Mayuric-Local-Request':requestId}:{})},body?JSON.stringify(body):null)}
  catch{throw new ApiError(0,signal?.aborted?'Request cancelled':'Secure connection failed. Check your network.')}
  finally{signal?.removeEventListener('abort',cancel)}
  if(result.status<200||result.status>=300)throw new ApiError(result.status,result.status===401?'Invalid credentials or expired session':result.status===409?'Account conflict. Check your account.':result.status===429?'Too many requests. Try later.':result.status===503?'Native API unavailable':'Request failed');
  if(action==='p_media'&&!params.reel_check){
   const mime=result.contentType.split(';')[0]?.toLowerCase().trim();
   if(params.v==='feed'){
    if(mime!=='video/mp4'||!result.body.startsWith(headers['X-Mayuric-Account']+'_')||!/^[1-9]\d{0,19}_[a-f0-9]{32}$/.test(result.body))throw new ApiError(0,'Invalid video');
    if(reelVideo){if(typeof result.revision!=='string'||!/^[a-f0-9]{64}$/.test(result.revision)||typeof result.bytes!=='number'||!Number.isSafeInteger(result.bytes)||result.bytes<1||result.bytes>24_000_000){releaseNativeAsset('video',result.body);throw new ApiError(0,'Invalid Reel revision')}return {videoHandle:result.body,revision:result.revision,bytes:result.bytes};}
    return {videoHandle:result.body};
   }
   if(result.status!==200||!['image/jpeg','image/webp'].includes(mime||'')||result.body.length>700000||! /^[A-Za-z0-9+/]+={0,2}$/.test(result.body))throw new ApiError(0,'Invalid media');
   return {uri:'data:'+mime+';base64,'+result.body};
  }
  if(!result.contentType.toLowerCase().includes('application/json'))throw new ApiError(0,'Unexpected response');
  const data:unknown=JSON.parse(result.body);if(!data||typeof data!=='object'||Array.isArray(data))throw new ApiError(0,'Unexpected response');
  return data as Record<string,unknown>;
 };
}

function libraryBridge(){
 const bridge=requireOptionalNativeModule<Bridge>('MayuricMedia');
 if(!bridge?.libraryPermission)throw Error('Install the updated development build');
 return bridge;
}
export async function getLibraryPermission():Promise<LibraryAccess>{return libraryAccess(await libraryBridge().libraryPermission())}
export async function requestLibraryPermission():Promise<LibraryAccess>{
 const bridge=libraryBridge();
 if(Platform.OS==='ios')return libraryAccess(await bridge.requestLibraryPermission());
 const sdk=Number(Platform.Version);
 const names=sdk>=33?['android.permission.READ_MEDIA_IMAGES','android.permission.READ_MEDIA_VIDEO',...(sdk>=34?['android.permission.READ_MEDIA_VISUAL_USER_SELECTED']:[])]:['android.permission.READ_EXTERNAL_STORAGE'];
 await PermissionsAndroid.requestMultiple(names as Parameters<typeof PermissionsAndroid.requestMultiple>[0]);
 return libraryAccess(await bridge.libraryPermission());
}
export async function manageLibraryPermission(){
 if(Platform.OS==='ios')await libraryBridge().manageLimitedLibrary();else await requestLibraryPermission();
}
export async function listLibraryAlbums(){return libraryAlbums(await libraryBridge().libraryAlbums())}
export async function listLibraryPage(album:string,page:number){return libraryRows(await libraryBridge().libraryPage(album,libraryOffset(page),PAGE_SIZE))}
export async function getLibraryPreview(id:string){
 const uri=await libraryBridge().libraryPreview(id);
 if(typeof uri!=='string'||uri.length>700000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(uri))throw Error('Invalid thumbnail');return uri;
}
export function cancelLibraryImport(account:string,operation:string){void requireOptionalNativeModule<Bridge>('MayuricMedia')?.cancelLibraryImport?.(account,operation).catch(()=>{})}
export async function importLibrarySelection(account:string,operation:string,ids:string[]){
 const assets=await libraryBridge().importLibrary(account,operation,ids);
 if(!validAssets(assets,account)||assets.length!==ids.length)throw Error('Invalid imported media');
 return assets;
}

export async function reelResources():Promise<unknown>{const bridge=requireOptionalNativeModule<Bridge>('MayuricMedia');return await bridge?.reelResources?.()??null}
export async function reelVideoExists(account:string,handle:string,bytes:number,pk:string,revision:string){const bridge=requireOptionalNativeModule<Bridge>('MayuricMedia');try{return await bridge?.videoExists?.(account,handle,bytes,pk,revision)===true}catch{return false}}
