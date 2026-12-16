# Phase 5.8 — Native Reel Studio verification and release gate

Status: implementation audit and hardening candidate; NOT release-certified. No deployment. Base 9abe177. Phase 5.1–5.7 implementation exists; no device execution or encoded-file evidence was available for this audit.

## Observed CI at audit start
- 49752723009, 49751903922, 49750597396: job lists empty (pending/unreported).
- 49752722955: static and backend passed on recheck; browser jobs running.
- 49750163948: foundation/auth-http/auth-db/Android passed; iOS simulator in progress.
- 49751903964: Firefox, Android browser, static/backend passed; Chromium/WebKit cancelled. Earlier Firefox retry 49750597544 cancelled, newer Firefox passed. Do not infer full green.

## Audit and changes by stage
| Stage | Source audit | Remaining acceptance |
| --- | --- | --- |
| 5.1 | Local opaque sources, account checks, separate native preview, bounded history. | Physical iOS/Android preview and startup. |
| 5.2 | Clip trim/split/reorder, scrub-on-release, global position, pinch zoom, thumbnail extraction; disabled busy gestures, serialized thumbnail decoder requests, stale iOS seek callback generation protection. | Frame accuracy, zoom hit targets, mixed rotation, playback transitions and low-RAM measurement. |
| 5.3 | Timed overlay model, transform, layer order, styling and accessibility actions; export has platform font/layout differences. | Finger replacement, screen-reader editing, safe-area and font/emoji parity. |
| 5.4 | Original synth catalogue, microphone permission, bounded voice tracks, original/per-track mix. Pause Android audio while correcting drift; recover from seek exceptions. | Actual microphone permissions, interruption/route change, speed/pitch, clipping, audio synchronization and voice recording limits. |
| 5.5 | Global filter/speed/cover, fade through black, iOS queue default rate. | GPU and codec support, HDR/SDR, filters, transition continuity and final rendered cover. |
| 5.6 | Two render modes. Upload-ready mode targets 21 MB; iOS AVAssetExportSession fileLengthLimit, Android duration-derived video bitrate + AAC request, output validation and watchdog. AAC validation added when audio exists. | Compression success and quality are not guaranteed by encoder requests; verify actual files. Unsupported encoder or oversized output fails closed. Local quality mode stays 100 MB/240 s. |
| 5.7 | Immutable publish bundle, exact JPEG poster, digest, server receipt-first recovery, gated config, pause/cancel. Reject malformed server limits, report completion for committed receipt. Logout attempts every recovery cleanup even if one fails; both saved retention sets updated before cleanup. | Disposable server integration and physical upload/restart/account/privacy testing. |

## Device acceptance matrix (all outstanding)
Run on real iPhone (including iPhone 13 or equivalent), current iOS and minimum supported iOS where available; low-memory Android and current Android, minimum supported Android where available. Use staging accounts and disposable data only. Capture OS/build/commit/device/RAM, input codec and resolution, reproduction steps, logs without secrets, screenshots and probe output. For each row record pass/fail and evidence.
1. Camera/gallery permissions denied, limited, revoked; video import from cloud, mixed rotation, MOV/HEVC/MP4, unsupported media. No unauthorized access, no partial files.
2. Timeline 1/5 sources and 12 clips; 250 ms clips, 120 s max; trim, split, reorder, scrub, pinch, rapid undo/redo, background and close. Verify timeline boundaries and exact draft restoration.
3. Timed text/emoji across cuts, rotation/scale, finger handoff, deletion, styling, non-Latin fonts; VoiceOver/TalkBack labels/actions, large text, keyboard, contrast and touch targets. Compare rendered frames against preview.
4. Original audio + music + two voice tracks, silent clips, mixed sample rates, clipping, pause/resume, headphones, calls and denied mic; record A/V drift at beginning, cuts and end, target <=100 ms in exported file (not established). Preview target <=200 ms on normal device.
5. All presets, 6 speed options, 6 adjustments, fade and cover; actual H.264/AAC, 720x1280, file duration within validated tolerance; compare visual timing and sound.
6. Upload-ready 1/30/60/120 s outputs <=24 MB and <=120 s; encode quality and time, low storage, thermal state, background/cancel, 10-minute timeout; no silent truncation. High-quality mode separately. Rejection of 240 s slow export in publish mode.
7. Network loss after chunk, finish or commit; process kill/restart, stale/expired server token, resumed receipt, repeated tap, cancel vs commit race. Exactly one Reel, correct poster, caption, hashtags, and audience, no duplicated post or missing source. Staged and committed receipt recovery with local bytes absent.
8. Account switch, logout and sign-in to another account/origin, secure storage errors, private audience, close friends and unauthorized media request. No foreign draft or handles, no credentials/logs, cleanup on failure; server stage retention independently verified.
9. Memory/time benchmark: repeat 10 exports, 10 editor open/close cycles, fast timeline changes, low-RAM kill; compare peak RSS, frame time, decoder count, temp directory quota, file count after cancel/logout. No OOM, stuck decoder, unbounded growth, or stale output.

## Release decision
Native compilation must pass at current HEAD, website all jobs green, actual device and staging acceptance evidence recorded, all confirmed failures resolved. Full source audit does not prove native execution or media parity. Current blockers: queued CI, platform encoder behavior (iOS size request may fail), no physical-device tests, no end-to-end staging publication and no measured performance. No automatic background publishing. Do not deploy or mark Phase 5 release complete until gates are satisfied.

### Follow-up hardening
Pending Reel recovery is now fail-closed for corrupt/foreign records rather than silently deleting the idempotency key; explicit sign-out clears private state. Stale queued thumbnail requests abort before starting native decoding; active native decode cannot be interrupted by this JS guard. Added non-gesture overlay movement and accessible audience selection/status. Older native 49750163948 passed all five jobs. Phase 5.7 foundation 49752723009 failed the stale preview-source test boundary; the first Phase 5.8 commit corrects that exact assertion. Fresh native and website results are still required.

### Phase 5 CI follow-up
Native CI 49753629733: foundation, auth-http, auth-db and Android Debug passed; iOS Simulator failed at MayuricMediaModule.swift:298 (`cannot find playbackSpeed in scope`). Earlier native 49753441825 failed with the same diagnostic. Website CI 49753630649 passed all six jobs. Restored the separate feed player to normal AVPlayer.play() and added a regression contract that keeps Studio-only playbackSpeed scoped to MayuricStudioPreview. Fresh full CI and physical-device acceptance remain required. Phase 6.1 is gated on green CI; no deployment.

### Final automated Phase 5 gate
Native 49765905323 and website 49765905329 passed all 11 jobs at edfb21e. Physical-device and staging acceptance remain outstanding. Phase 6.1 may begin; no deployment.
