import { requireOptionalNativeModule } from 'expo';
export type MediaCapabilities = { platform: 'android'|'ios'; sdk: number; galleryBackend: string; editorBackend: string; nativeBridge: boolean };
type NativeMedia = { capabilities(): Promise<MediaCapabilities> };
export async function getMediaCapabilities(): Promise<MediaCapabilities | null> {
  const module = requireOptionalNativeModule<NativeMedia>('MayuricMedia');
  if (!module) return null;
  return module.capabilities();
}
