import {requireOptionalNativeModule} from 'expo';
import {validSource,type Source} from './model';
type Bridge={inspectSource(account:string,handle:string):Promise<unknown>;retainSource(account:string,handle:string):Promise<void>;releaseSource(account:string,handle:string):Promise<void>;reconcileSources(account:string,handles:string[]):Promise<void>;frameThumbnails(account:string,handle:string,times:number[]):Promise<unknown>};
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
export async function frameThumbnails(account:string,handle:string,times:number[]):Promise<string[]>{
 const value=await bridge().frameThumbnails(account,handle,times);
 if(!Array.isArray(value)||value.length!==times.length||!value.every(v=>typeof v==='string'&&(v===''||v.length<=134000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(v))))throw Error('Invalid frame response');
 return value;
}
