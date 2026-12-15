import * as SecureStore from 'expo-secure-store';
import { parseEnvelope, type SessionEnvelope } from './envelope';
const key = 'mayuric.native.session.v1';
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
export const sessionVault = {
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
// Not wired to login in Phase 1; implement serialized session lifecycle in Phase 2.
