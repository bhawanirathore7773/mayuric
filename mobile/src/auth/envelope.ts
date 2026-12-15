import { normalizeOrigin } from '../config.ts';
// Future native token contract only. Never store passwords or PHP cookie strings here.
export type SessionEnvelope = { version: 1; origin: string; accountId: string; refreshToken: string };
export function parseEnvelope(raw: string, origin: string): SessionEnvelope | null {
  try {
    const x = JSON.parse(raw);
    if (!x || x.version !== 1 || normalizeOrigin(origin) !== origin || x.origin !== origin || typeof x.accountId !== 'string' || !/^[1-9]\d{0,19}$/.test(x.accountId) || typeof x.refreshToken !== 'string' || !/^[A-Za-z0-9._~-]{32,1024}$/.test(x.refreshToken)) return null;
    return { version:1, origin, accountId:x.accountId, refreshToken:x.refreshToken };
  } catch { return null; }
}
