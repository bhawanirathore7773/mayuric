import * as SecureStore from 'expo-secure-store';
import { parseEnvelope, type SessionEnvelope } from './envelope';
const key = 'mayuric.native.session.v1';
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
import { nativeAttemptKey } from '../api/nativeTransport';
export const sessionVault = {
  async installation(){
    const idKey='mayuric.installation.v1';
    const previous=await SecureStore.getItemAsync(idKey,options);
    if(previous && /^[a-f0-9]{32}$/.test(previous)) return previous;
    const id=await nativeAttemptKey();
    await SecureStore.setItemAsync(idKey,id,options);
    return id;
  },
  async read(origin: string): Promise<SessionEnvelope | null> {
    const raw=await SecureStore.getItemAsync(key,options);
    if (!raw) return null;
    const item=parseEnvelope(raw,origin);
    if (!item) await SecureStore.deleteItemAsync(key,options);
    return item;
  },
  async write(value: SessionEnvelope) {
    const raw=JSON.stringify(value);
    if (!parseEnvelope(raw,value.origin)) throw new Error('Invalid session envelope');
    await SecureStore.setItemAsync(key,raw,options);
  },
  async clear() { await SecureStore.deleteItemAsync(key,options); }
};
// All session lifecycle operations are serialized by createSession.
