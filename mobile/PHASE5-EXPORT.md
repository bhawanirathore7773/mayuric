# Phase 5.6 — Native local MP4 export

## Scope and architecture

The existing native Studio submits an immutable, bounded, account-scoped project descriptor to the platform exporter. It does not send source paths, URLs, credentials or media to a server. A native random opaque job handle identifies one export. Source videos and recordings remain in existing private Studio storage; output and intermediate video files are in a separate private cache directory. No deployment, upload, public sharing or automatic publishing occurs in this phase.

- iOS: AVFoundation/AVAssetExportSession, per-clip trimmed portrait CI render with global filter settings, fade through black and timed text/emoji bitmaps. Rendered clips join into an AVMutableComposition with original audio and trimmed music/voice-over tracks at global offsets and per-track gains. Final timeline is scaled for selected playback speed.
- Android: Media3 1.5.1 Transformer Composition, sequential clipped video items, portrait Presentation, global color and fade effects, timed BitmapOverlay, separate audio sequences with gaps, mono/stereo channel mixing and resampling, speed-changing audio/video effect, SDR output. Existing Media3 dependency is retained.
- Output target: 720 x 1280 H.264 MP4; AAC when audio is encoded. Native validation checks video codec, oriented dimensions, file size and duration. Cover JPEG comes from rendered output at scaled cover timestamp, not the raw source. Unsupported input/encoder combinations fail rather than mark an invalid file successful.
- One active export, native progress polling, cancellation from the UI or lifecycle, ten-minute watchdog, 100 MB final limit, 180 MB iOS intermediate budget. Cache file paths are derived only from validated account/handle patterns. Outputs expire with cache eviction and are deleted on editor changes, close or logout; draft metadata and source media remain separate. The next export removes orphan temporary output. Neither draft nor rendered output is a publish-ready server transaction.

## Verification requirements

Pure project/descriptor/validation regression tests and source contracts are included. They do not prove codec or visual parity. Native CI must compile both targets; real-device tests are mandatory before release, including:
- portrait, landscape, mixed rotation, silent clips and variable-frame-rate sources; min/max duration, 12 clips and low storage;
- 6 filters, adjustments, fade edges, 6 speeds, timed layers with Unicode/stickers and transforms, source vs rendered cover and font/emoji differences across devices;
- multiple audio sequences, gaps, clipping/mute/gains, mono/stereo, mixed sample rates, long silence and audio/video sync; check actual output via media probe and decoded sample inspection;
- background, interruption, cancellation during encoding and finalization, repeated exports, account switch, logout, missing source and expired private cache;
- verify output contains expected media tracks, no partial successful outputs, and original sources/drafts remain intact.

Known constraints: preview and render use native platform fonts and effects; pixel parity is not yet certified. Android Media3 version-specific mixer/encoder support and iOS AVAssetExportSession codec choice require device validation. Very short or unsupported clips may fail native validation; no fallback silently drops edits. The iOS pipeline uses intermediate transcodes. Exported output is not yet exposed to the uploader or public photo gallery. Phase 5.7 will integrate durable publish/recovery and upload constraints. PWA and PHP remain unchanged.

Phase 5.8: optional upload-ready mode targets 21 MB and requires <=24 MB/120 s final output. iOS requests a final AVAssetExportSession fileLengthLimit; Android requests duration-budgeted H.264 bitrate and 128 kbps AAC. This is best-effort encoding with strict validation, not a guarantee of successful compression on every device. High-quality local mode retains original limits. See PHASE5-ACCEPTANCE.md.
