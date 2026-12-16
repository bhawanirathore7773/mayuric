# Phase 4: native library, capture and resumable upload candidate

Status: automated baseline verified at commit 61e14d3 (Native CI 49733081808: 5/5; website CI 49733081823: 6/6). Physical-device acceptance and permission policy review remain mandatory. No deployment.

## Library
- Existing PHPicker / Android system picker remains as a selected-URI fallback. The new in-app browser uses PhotoKit on iOS and MediaStore on Android, with explicit OS library permission, limited-library handling, album enumeration, 30-item pages, bounded JPEG thumbnails, ordered selection (up to five), and no persistent library identifiers. Browsing does not download iCloud originals. Import only occurs when the user confirms selection; iOS may fetch the selected iCloud asset.
- iOS requests read/write authorization (no library write operation), supports limited selection management. Android requests READ_MEDIA_IMAGES/VIDEO on API 33+, READ_MEDIA_VISUAL_USER_SELECTED on API 34+, and READ_EXTERNAL_STORAGE only through API 32. Android partial grants are treated as limited; queries use only the OS-accessible subset. System picker remains available without broad permission.
- Explicit imports convert iOS stills (including HEIC) to bounded JPEG, and iOS videos (including MOV) to MP4 via AVAssetExportSession. Android API 28+ uses ImageDecoder for JPEG conversion including device-supported HEIC; older Android accepts compatible JPEG/PNG/WebP. Media3 Transformer 1.5.1 exports selected MOV/MP4 to H.264/AAC MP4 subject to available device decoders/encoders. Conversion can fail safely on unsupported codecs, excessive resolution, timeout or size. System-picker fallback keeps prior format restrictions.
- Images <=5 MB, video <=24 MB and 120 seconds, aggregate <=50 MB; 5 selected items. App-private account-bound handles; no original paths or bearer credentials in media URLs. Thumbnail decoding and upload validation retain the existing server safeguards.

## Capture
- Native CameraX 1.4.2 / AVFoundation photo and video capture, rear/front switch, flash or video torch when hardware supports it, pinch zoom and tap focus. Microphone is requested only for video; denied microphone results in silent clips. No automatic save to the device gallery.
- Video duration and size caps, output validation and private cache handoff. Background/cancel closes camera and discards incomplete recording; stale React selection results are released. Physical device validation is still necessary, especially interruption, permission revocation, rotation, audio sync, output codecs, camera hardware support and recording limits.

## Existing publish path
- Existing p_up image stage receipts; p_chunk_start/status/put/finish video chunking, exact acknowledged offset, retry token, server digest and owner checks. Stable mixed-media publish receipt, explicit pause/cancel, one pending SecureStore draft (account/origin-bound). No automatic background upload. Server feature flag MAYURIC_NATIVE_GALLERY remains default off and depends on existing native flags. PWA and PHP API unchanged by these native-only changes.
- OS can evict cache; cancel safely before creating another attempt if source is missing.

## Acceptance (not yet executed on devices)
- iPhone: full, limited, denied and changed photo-library access; empty and large libraries; iCloud-only thumbnails; albums, paging, deselection, mixed ordered imports; HEIC orientation and MOV conversion, unsupported codec and over-limit clips.
- Android API 28/32/33/34+: denied, full, image-only/video-only, selected-only and revoked permissions; empty/large libraries and albums; HEIC decode on supported devices; MOV/MP4 conversion, timeout, oversized output and unsupported codec.
- Both: no gallery permission prompt before user action, system-picker fallback; account switch/logout while selecting/importing, background during thumbnail load or conversion, cancel/failure cleanup, no unselected asset copied, no library identifiers in network requests; ensure upload retries and PWA browser behavior remain unchanged.
- Camera: both lenses, flash/torch hardware availability, zoom limits, focus, photo orientation, video start/stop, permission denial, silent video, audio sync, app background/lock, cancellation, file/duration cap, playback and upload.
- CI: npm test, TypeScript, Expo bundle/prebuild, Android assembleDebug, unsigned iOS simulator build, disposable HTTP/database and website browser regressions. Static source assertions complement but do not replace native runtime tests. No production deployment.

References: https://developer.android.com/media/media3/transformer/getting-started ; https://developer.android.com/jetpack/androidx/releases/camera ; https://developer.apple.com/documentation/photokit .

### Final audit follow-up
- Operation-scoped native import cancellation is wired to gallery close, unmount and background; iOS also observes native background notifications and cancels Photos/export work, with a 180-second overall timeout. Android permits one active library import and polls cancellation during video conversion. Both revalidate the selected identifiers before returning a batch. Device interruption tests remain required.
