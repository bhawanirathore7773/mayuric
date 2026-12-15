export function normalizeOrigin(value: string | undefined): string | null {
  if (!value?.trim()) return null;
  const url = new URL(value.trim());
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || url.port) throw new Error('Use a dedicated HTTPS staging origin without a path, port or credentials.');
  if (url.hostname === 'localhost' || !url.hostname.includes('.') || /^\d+(\.\d+){3}$/.test(url.hostname)) throw new Error('Use a DNS hostname for staging.');
  return url.origin;
}
export function readEnvironment(value: string | undefined) {
  try { return { origin: normalizeOrigin(value), error: null }; }
  catch { return { origin: null, error: 'Invalid API origin. Check local environment configuration.' }; }
}
