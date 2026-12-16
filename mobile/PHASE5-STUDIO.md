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

## Phase 5.2 — advanced timeline candidate
- Baseline f7953ee passed Native CI 49738628341 and website CI 49738628410 (11/11 jobs).
- AVQueuePlayer trimmed compositions and Media3 clipped playlist automatically advance between clips; native progress events drive global timeline playhead. Scrub by dragging the ruler (seek committed on release); pinch the ruler or use zoom buttons; drag source trim handles; numeric and accessibility controls retained. Frame batches (3 per clip, max 4 per native call) are local JPEG previews, sequential per timeline, with bounded dimensions and response size. Device testing is required for transition gaps, frame accuracy and gesture interaction.
- Source videos promoted from private cache to dedicated iOS Application Support (complete file protection, excluded from backup) / Android noBackupFilesDir. Atomic temporary-file promotion, native 5-source/50 MB quota, account-bound handles, legacy cache migration, reconciliation of orphan files on Studio open/save, logout purge. SecureStore draft metadata retained. Device storage is durable across ordinary cache eviction, not uninstall or device reset. No uploads or export.
- Remaining: native compilation, physical-device gesture/seek/transition tests, frame extraction benchmark, background interruption and restore tests, advanced timed overlays/audio/effects/export. No PWA or PHP modifications. No deploy.

## Phase 5.3 — timed overlays candidate
- Fixed prior strict TypeScript errors in timeline touch indexing and percentage width typing.
- Backward-compatible optional layer array in existing project schema, bounded eight layers, 120 Unicode code points per text, fixed offline emoji sticker catalogue, font/color/background allowlists, normalized transforms, 100ms minimum global timeline interval. Layers render above native video in a portrait preview canvas. Text editing, timing, drag, pinch scale, rotation, finger-change rebasing, layer ordering, deletion and shared undo/redo. Timing is global to the composition; shortening the timeline clamps or removes out-of-range layers, reordering clips does not move global layer intervals.
- Same SecureStore account/origin draft envelope; no network calls, arbitrary image URLs or file paths. SecureStore platform size errors remain possible and fail explicitly; no claim of durable save for oversized metadata. No rasterized export yet: preview/export parity, platform fonts, gesture response and native surface layering require physical-device acceptance. No deployment.

## Phase 5.4 — audio and voice-over candidate
- Fixed confirmed Swift CoreMedia missing otherRange: argument label. Prior CI compilation remains subject to fresh builds.
- Audio timeline uses bounded global intervals, original audio gain/mute, per-track gain/mute, source in/out and timeline start. Up to three added tracks including one music track. Three 12-second original synthesized instrumental selections (Dawn, Pulse, Drift) are generated on device from project-authored note sequences; no commercial catalogue, external samples, URLs or licensed third-party recordings. No claim of licensing external music.
- Explicit microphone action, permission, AAC recording, duration bound to remaining timeline, cancellation on background or interruption (iOS), native lifecycle observer (Android), private non-backup recording storage, source validation, history retention and logout cleanup. Preview is paused during recording; this is voice-over placement at playhead, not live video monitoring.
- iOS mixes timed audio tracks into trimmed clip compositions; Android uses separate local MediaPlayers with video-clock correction (100ms polling, 180ms correction threshold). Preview synchronization, latency, clipping, device interruptions, physical-device microphone permission and export parity require testing. No upload/export yet. Audio metadata uses existing account/origin-bound SecureStore draft; platform limits can reject oversized draft metadata explicitly.

## Phase 5.5 — filters and effects candidate
- Global bounded filter presets, intensity, brightness, contrast, saturation, exposure and warmth; native frame effects, global preview speed, hard-cut or fade-through-black transition and selected source-time cover frame. Shared history and account/origin draft validation. Source-time timeline coordinates are unchanged; estimated wall/output duration is divided by speed. Cover metadata survives undo/redo and clamps on shorter edits. No new network paths. Final rendered cover and encoding are deferred to export; preview transitions are fade through black, not overlapping cross-dissolves. Real-device renderer support, effect parity, audio speed and timing must be validated.

## Phase 5.6 — native export candidate
- Local MP4 export from immutable validated project descriptor; account-bound opaque job handle, one in-flight job, native progress polling, cancellation, bounded duration/size, local cover JPEG and validated H.264 portrait output. Editing invalidates previously rendered output; close/logout removes temporary output. No publishing/network changes. See PHASE5-EXPORT.md for implementation and acceptance limits.

## Phase 5.7 — native publishing candidate
See PHASE5-PUBLISH.md for immutable durable upload bundles, receipt-first retry, caption/audience and cancellation. Existing native server limits are 24 MB and 120 seconds. No deployment.

## Phase 5.8 — verification and hardening
See PHASE5-ACCEPTANCE.md. Upload-ready and local quality render modes, busy-state and decoder controls, A/V seek and stale callback hardening, failure-tolerant logout cleanup, server-limit validation, and additional regression coverage. Physical-device and CI gates remain outstanding.
