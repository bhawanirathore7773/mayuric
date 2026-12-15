export const tabs = ['Home','Explore','Create','Reels','Profile'] as const;
export type Tab = typeof tabs[number];
export type Screen = Tab | 'Chat' | 'Stories' | 'Calls' | 'Settings';
export const screenCopy: Record<Screen, string> = {
  Home:'Native feed, carousels and stories will connect after mobile authentication.',
  Explore:'Search, recommendations and discovery are planned for the native API integration.',
  Create:'Gallery, camera, mixed media and the native editing workspace are planned.',
  Reels:'Native player pooling and the professional editing timeline are planned.',
  Profile:'Account, posts, Reels and privacy settings will use the existing backend.',
  Chat:'Account-bound chat, voice messages and locked conversations are planned.',
  Stories:'Native capture, story overlays, archive and highlights are planned.',
  Calls:'Native WebRTC, call signaling, TURN and platform lifecycle are planned.',
  Settings:'Development configuration and capability diagnostics.'
};
