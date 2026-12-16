# Phase 5.1 — Native Reel Studio foundation

Phase 4 automated gate: native 49733081808 (5/5), website 49733081823 (6/6). No deployment. Physical-device acceptance is still required.

## Scope
- Full-screen local-only Studio reached from Create. Existing post composer, gallery publisher and feed player remain separate.
- Native MayuricStudio module: local source metadata and independent AVPlayer/Media3 ExoPlayer preview, trimmed playback bounds, no auto-play, no deletion on player detach, pause/release on background/unmount. Native input is a bounded JSON descriptor with an account-bound opaque handle; no file path or remote URI from JS.
- Ordered timeline, select clip, numeric trim/split, reorder, removal and 24-step bounded undo/redo. Up to five source videos, 12 timeline clips, 120 seconds total, 50 MB aggregate sources (24 MB each). Source retention includes undo/redo and saved draft, so removed clips are not prematurely deleted.
- Single account/origin-bound draft metadata in SecureStore; explicit save and exit, restore with source size/duration revalidation, discard. Source files use existing private cache, can be evicted or pruned; no guaranteed durable media storage yet. Unsaved edits are discarded when closing; previous saved draft remains.
- No network media upload, server writes, export or publishing from Studio. Device gallery and camera permission behavior inherited from Phase 4. No new backend or PWA code.

## Next steps
Timeline frame thumbnails, continuous composition playback, gesture-based trim/scrub and zoom, durable source storage, overlay/audio/effects model, native export parity, cover editing, and explicit publish recovery. Phase 5.1 is a development candidate until new native CI and device tests pass.

## Acceptance
Run all native and website CI. On real devices test video-only/mixed selection, revoked permission, iCloud/MOV/HEIC behavior, trim boundary playback, repeated clip/split/reorder, undo/redo, unavailable source recovery, account logout/switch, background/resume, no playback on hidden view, private cache cleanup, secure draft failure, no upload. Verify PWA unchanged and no network mutations from Studio.
