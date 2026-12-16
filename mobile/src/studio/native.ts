import {requireOptionalNativeModule} from 'expo';
import {validSource,type Source} from './model';
type Bridge={inspectSource(account:string,handle:string):Promise<unknown>};
export async function inspectSource(account:string,handle:string):Promise<Source>{
 const module=requireOptionalNativeModule<Bridge>('MayuricStudio');
 if(!module?.inspectSource)throw Error('Rebuild the native development client');
 const value=await module.inspectSource(account,handle);
 if(!validSource(value,account)||value.handle!==handle)throw Error('Invalid video metadata');
 return value;
}
