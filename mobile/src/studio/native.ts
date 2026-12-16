import {requireOptionalNativeModule} from 'expo';
import {validSource,type Source,type Project} from './model';
import {exportDescriptor,validExportResult,validExportProgress,type ExportResult,type ExportMode} from './export';
import {outputDuration} from './effects';
import {validPublishMedia,publishableExport,type PublishMedia} from './publishModel';
import {validAudioSource,type AudioSource,type MusicId} from './audio';
import {PermissionsAndroid,Platform} from 'react-native';
type Bridge={preparePublishMedia(account:string,handle:string,cover:string):Promise<unknown>;inspectPublishMedia(account:string,handle:string):Promise<unknown>;releasePublishMedia(account:string,handle:string):Promise<void>;purgePublishMedia():Promise<void>;exportStudio(raw:string):Promise<unknown>;exportProgress(account:string,handle:string):Promise<unknown>;cancelExport(account:string,handle:string):Promise<void>;releaseExport(account:string,handle:string):Promise<void>;purgeExports():Promise<void>;createMusic(account:string,id:string):Promise<unknown>;inspectAudio(account:string,handle:string,kind:string,catalogue:string):Promise<unknown>;startVoice(account:string,handle:string,maxMs:number):Promise<void>;stopVoice(account:string,handle:string):Promise<unknown>;cancelVoice(account:string,handle:string):Promise<void>;releaseAudio(account:string,handle:string):Promise<void>;reconcileAudio(account:string,handles:string[]):Promise<void>;inspectSource(account:string,handle:string):Promise<unknown>;retainSource(account:string,handle:string):Promise<void>;releaseSource(account:string,handle:string):Promise<void>;reconcileSources(account:string,handles:string[]):Promise<void>;frameThumbnails(account:string,handle:string,times:number[]):Promise<unknown>};
function bridge(){const module=requireOptionalNativeModule<Bridge>('MayuricStudio');if(!module?.retainSource)throw Error('Rebuild the native development client');return module}
export async function inspectSource(account:string,handle:string):Promise<Source>{
 const value=await bridge().inspectSource(account,handle);
 if(!validSource(value,account)||value.handle!==handle)throw Error('Invalid video metadata');
 return value;
}
export async function retainStudioSource(account:string,handle:string){await bridge().retainSource(account,handle)}
export async function releaseStudioSource(account:string,handle:string){await bridge().releaseSource(account,handle)}
export async function reconcileStudioSources(account:string,handles:string[]){await bridge().reconcileSources(account,handles)}
export async function purgeStudioSources(){const module=requireOptionalNativeModule<Bridge>('MayuricStudio');if(module?.reconcileSources)await module.reconcileSources('1',[])}
let thumbnailQueue:Promise<unknown>=Promise.resolve();
export async function frameThumbnails(account:string,handle:string,times:number[],signal?:AbortSignal):Promise<string[]>{
 const task=thumbnailQueue.then(()=>{if(signal?.aborted)throw Error('Thumbnail request cancelled');return bridge().frameThumbnails(account,handle,times)});thumbnailQueue=task.catch(()=>{});
 const value=await task;if(signal?.aborted)throw Error('Thumbnail request cancelled');
 if(!Array.isArray(value)||value.length!==times.length||!value.every(v=>typeof v==='string'&&(v===''||v.length<=134000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(v))))throw Error('Invalid frame response');
 return value;
}

function audioBridge(){const module=bridge();if(!module.startVoice)throw Error('Rebuild the native development client for audio');return module}
export async function createMusic(account:string,id:MusicId):Promise<AudioSource>{const value=await audioBridge().createMusic(account,id);if(!validAudioSource(value,account)||value.kind!=='music'||value.catalogue!==id)throw Error('Invalid music source');return value}
export async function inspectAudio(account:string,source:AudioSource):Promise<AudioSource>{const value=await audioBridge().inspectAudio(account,source.handle,source.kind,source.catalogue??'');if(!validAudioSource(value,account)||value.handle!==source.handle||value.kind!==source.kind||value.catalogue!==source.catalogue||value.bytes!==source.bytes||value.durationMs!==source.durationMs)throw Error('Audio source unavailable');return value}
export async function microphonePermission(){if(Platform.OS==='android'){const result=await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);if(result!==PermissionsAndroid.RESULTS.GRANTED)throw Error('Microphone permission denied')}}
export async function startVoice(account:string,handle:string,maxMs:number){await audioBridge().startVoice(account,handle,maxMs)}
export async function stopVoice(account:string,handle:string):Promise<AudioSource>{const value=await audioBridge().stopVoice(account,handle);if(!validAudioSource(value,account)||value.kind!=='voice'||value.handle!==handle)throw Error('Invalid voice recording');return value}
export async function cancelVoice(account:string,handle:string){await audioBridge().cancelVoice(account,handle)}
export async function releaseAudio(account:string,handle:string){await audioBridge().releaseAudio(account,handle)}
export async function reconcileAudioFiles(account:string,handles:string[]){await audioBridge().reconcileAudio(account,handles)}
export async function purgeAudioFiles(){const module=requireOptionalNativeModule<Bridge>('MayuricStudio');if(module?.reconcileAudio)await module.reconcileAudio('1',[])}

function exportBridge(){const module=bridge();if(!module.exportStudio)throw Error('Rebuild the native development client for export');return module}
export async function exportStudio(p:Project,account:string,handle:string,mode:ExportMode='local'):Promise<ExportResult>{const value=await exportBridge().exportStudio(exportDescriptor(p,account,handle,mode));if(!validExportResult(value,account,handle,outputDuration(p),mode)){await releaseExport(account,handle).catch(()=>{});throw Error('Export output did not pass validation')}return value}
export async function exportProgress(account:string,handle:string){const value=await exportBridge().exportProgress(account,handle);return validExportProgress(value)?value:0}
export async function cancelExport(account:string,handle:string){await exportBridge().cancelExport(account,handle)}
export async function releaseExport(account:string,handle:string){await exportBridge().releaseExport(account,handle)}
export async function purgeExports(){const module=requireOptionalNativeModule<Bridge>('MayuricStudio');if(module?.purgeExports)await module.purgeExports()}

function publishBridge(){const module=bridge();if(!module.preparePublishMedia)throw Error('Rebuild the native development client for publishing');return module}
export async function preparePublishMedia(account:string,result:ExportResult):Promise<PublishMedia>{if(!publishableExport(result,account))throw Error('Render a Reel up to 24 MB and 120 seconds');const v=await publishBridge().preparePublishMedia(account,result.handle,result.cover);if(!validPublishMedia(v,account)||v.handle!==result.handle||v.bytes!==result.bytes||Math.abs(v.durationMs-result.durationMs)>50)throw Error('Rendered media changed');return v}
export async function inspectPublishMedia(account:string,handle:string):Promise<PublishMedia>{const v=await publishBridge().inspectPublishMedia(account,handle);if(!validPublishMedia(v,account)||v.handle!==handle)throw Error('Saved media unavailable');return v}
export async function releasePublishMedia(account:string,handle:string){await publishBridge().releasePublishMedia(account,handle)}
export async function purgePublishMedia(){const module=requireOptionalNativeModule<Bridge>('MayuricStudio');if(module?.purgePublishMedia)await module.purgePublishMedia()}
