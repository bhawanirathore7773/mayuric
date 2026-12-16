import * as SecureStore from 'expo-secure-store';
import type {createSession} from '../auth/session';
import {validGalleryDraft,type GalleryDraft} from '../gallery/model';
import {validProject,type Project} from '../studio/model';
import {purgeStudioSources,purgeAudioFiles,purgeExports,purgePublishMedia} from '../studio/native';
import {validReelPublishDraft,sameDraft,decodeReelRecovery,type ReelPublishDraft} from '../studio/publishModel';
import {parseBound,validateInteraction,validateDraft,sameInteraction,type Draft,type Interaction} from './recovery';
const options={keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY};
const draftKey='mayuric.native.publish.v1',outboxKey='mayuric.native.outbox.v1',galleryKey='mayuric.native.gallery.v1',studioKey='mayuric.native.studio.v1',reelKey='mayuric.native.reel.publish.v1';
type Session=ReturnType<typeof createSession>;
let chain:Promise<unknown>=Promise.resolve();
function serial<T>(fn:()=>Promise<T>){const result=chain.then(fn,fn);chain=result.catch(()=>{});return result}
const ensure=(session:Session,account:string,generation?:number)=>{const s=session.snapshot();if(!s||s.id!==account||generation!==undefined&&s.generation!==generation)throw Error('Account changed');return s.generation};
async function read<T>(key:string,origin:string,account:string,valid:(x:unknown)=>x is T){const raw=await SecureStore.getItemAsync(key,options);const value=parseBound(raw,origin,account,valid);if(raw&&!value)await SecureStore.deleteItemAsync(key,options);return value}
async function save<T>(key:string,origin:string,account:string,value:T){
 // SecureStore has platform-specific limits; fail before any mutation if persistence fails.
 await SecureStore.setItemAsync(key,JSON.stringify({origin,account,value}),options)
}
export const readDraft=(origin:string,account:string)=>serial(()=>read(draftKey,origin,account,(v):v is Draft=>validateDraft(v,account)));
export function writeDraft(session:Session,origin:string,account:string,value:Draft){
 const gen=ensure(session,account);if(!validateDraft(value,account))return Promise.reject(Error('Invalid draft'));
 return serial(async()=>{ensure(session,account,gen);await save(draftKey,origin,account,value);ensure(session,account,gen)});
}
export const clearDraft=(session:Session,account:string)=>{const gen=ensure(session,account);return serial(async()=>{ensure(session,account,gen);await SecureStore.deleteItemAsync(draftKey,options)})};
export const readOutbox=(origin:string,account:string)=>serial(()=>read(outboxKey,origin,account,validateInteraction));
export function submitInteraction(session:Session,origin:string,account:string,interaction:Interaction){
 const gen=ensure(session,account);if(!validateInteraction(interaction))return Promise.reject(Error('Invalid interaction'));
 return serial(async()=>{
  ensure(session,account,gen);const old=await read(outboxKey,origin,account,validateInteraction);
  if(old&&!sameInteraction(old,interaction))throw Error('Previous interaction pending. Retry or discard it in Settings.');
  if(!old)await save(outboxKey,origin,account,interaction);
  ensure(session,account,gen);
  const result=await session.write(interaction.action,interaction.body);
  ensure(session,account,gen);
  await SecureStore.deleteItemAsync(outboxKey,options);
  return result;
 });
}
export const clearOutbox=(session:Session,account:string)=>{const gen=ensure(session,account);return serial(async()=>{ensure(session,account,gen);await SecureStore.deleteItemAsync(outboxKey,options)})};
export const readGalleryDraft=(session:Session,origin:string,account:string)=>{
 const gen=ensure(session,account);return serial(async()=>{ensure(session,account,gen);return read(galleryKey,origin,account,(x):x is GalleryDraft=>validGalleryDraft(x,account))})
};
export const writeGalleryDraft=(session:Session,origin:string,account:string,value:GalleryDraft)=>{
 const gen=ensure(session,account);if(!validGalleryDraft(value,account))return Promise.reject(Error('Invalid gallery draft'));
 return serial(async()=>{ensure(session,account,gen);const previous=await read(galleryKey,origin,account,(x):x is GalleryDraft=>validGalleryDraft(x,account));if(previous&&previous.key!==value.key)throw Error('A different gallery attempt is pending');await save(galleryKey,origin,account,value);ensure(session,account,gen)})
};
export const clearGalleryDraft=(session:Session,origin:string,account:string,expected:string)=>{
 const gen=ensure(session,account);return serial(async()=>{ensure(session,account,gen);const old=await read(galleryKey,origin,account,(x):x is GalleryDraft=>validGalleryDraft(x,account));if(old?.key===expected)await SecureStore.deleteItemAsync(galleryKey,options)})
};
export const readStudioDraft=(session:Session,origin:string,account:string)=>{const gen=ensure(session,account);return serial(async()=>{ensure(session,account,gen);const value=await read(studioKey,origin,account,(x):x is Project=>validProject(x,account));ensure(session,account,gen);return value})};
export const writeStudioDraft=(session:Session,origin:string,account:string,value:Project)=>{const gen=ensure(session,account);if(!validProject(value,account))return Promise.reject(Error('Invalid studio draft'));return serial(async()=>{ensure(session,account,gen);if(value.clips.length)await save(studioKey,origin,account,value);else await SecureStore.deleteItemAsync(studioKey,options);ensure(session,account,gen)})};
async function readPendingReel(origin:string,account:string){return decodeReelRecovery(await SecureStore.getItemAsync(reelKey,options),origin,account)}
export const readReelPublishDraft=(session:Session,origin:string,account:string)=>{const gen=ensure(session,account);return serial(async()=>{ensure(session,account,gen);const value=await readPendingReel(origin,account);ensure(session,account,gen);return value})};
export const writeReelPublishDraft=(session:Session,origin:string,account:string,value:ReelPublishDraft)=>{const gen=ensure(session,account);if(!validReelPublishDraft(value,account))return Promise.reject(Error('Invalid Reel publish draft'));return serial(async()=>{ensure(session,account,gen);const old=await readPendingReel(origin,account);if(old&&!sameDraft(old,value))throw Error('A different Reel attempt is pending');if(!old)await save(reelKey,origin,account,value);ensure(session,account,gen)})};
export const clearReelPublishDraft=(session:Session,origin:string,account:string,expected:string)=>{const gen=ensure(session,account);return serial(async()=>{ensure(session,account,gen);const old=await readPendingReel(origin,account);if(old&&old.key!==expected)throw Error('A different Reel attempt is pending');if(old?.key===expected)await SecureStore.deleteItemAsync(reelKey,options);ensure(session,account,gen)})};
export const clearLocalRecovery=()=>serial(async()=>{const results=await Promise.allSettled([...[draftKey,outboxKey,galleryKey,studioKey,reelKey].map(key=>SecureStore.deleteItemAsync(key,options)),purgeStudioSources(),purgeAudioFiles(),purgeExports(),purgePublishMedia()]);if(results.some(result=>result.status==='rejected'))throw Error('Some private recovery data could not be cleared. Retry sign out.')});
