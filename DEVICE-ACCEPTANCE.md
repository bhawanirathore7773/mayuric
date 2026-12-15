# Mayuric — Phase 9.4 physical-device acceptance

Status: **NOT RUN on physical devices**. Linux Playwright WebKit with iPhone 13 viewport is not iOS Safari; Android project is Chromium with Pixel emulation, not Android hardware. Test only a disposable/staging environment with approved synthetic accounts and media. Never use production data or deploy as part of this phase.

## Evidence record

For every device/run: commit SHA, test date, device model, OS build, browser version, standalone PWA vs browser, network condition, capability tier, feature flags, pass/fail/not supported, screenshots or anonymized logs. Record first-frame timing and memory method; never include credentials or private media. Retest failed cases after fixes. A browser crash is a failure, not unsupported.

| Target | Required manual result |
| --- | --- |
| iPhone 13 Safari, current installed iOS | Pending |
| iPhone Safari on oldest supported iOS | Pending |
| iPhone installed PWA | Pending |
| Low-memory Android Chrome | Pending |
| Android installed PWA | Pending |
| Desktop Chrome, Firefox, macOS Safari | Pending |

## Checklist (each applicable environment)

- [ ] Public Reel opens and decodes H.264/AAC; private/blocked/revoked Reel denied, including cached/Range requests and logout/account switching.
- [ ] Swipe 200 selections (also test 200 distinct Reels where available); check 4 video pool, 7 mounted cards, no frozen audio/video, no duplicate cards, no increasing native memory or thermal crash. Measure JS and native memory separately where available.
- [ ] Single/double tap, hold/release, swipe while held, seek, mute/unmute, volume route changes; only selected video plays. Verify real touch, not mouse emulation.
- [ ] Slow 4G, throttled 3G, offline then reconnect, switch Wi-Fi/cellular, data saver, interrupted Range, failed source retry/skip; no unbounded retries or stale authorized playback.
- [ ] Background for 10s/60s, screen lock/unlock, OS interruption (call/audio), app switch and BFCache back/forward; pause/release while hidden, restore same Reel and user pause state, no duplicate watch credit, recheck current visibility.
- [ ] Camera/mic permissions grant, deny, revoke; front/back camera switch, rotate, countdown, multi-clip, pause/resume, background interruption, close; no active hardware tracks after exit.
- [ ] Import actual iPhone MOV/HEVC, Android MP4/WebM, standard H.264 MP4, oversized/invalid file; capability-specific fallback clear, no lost draft. Tier A standard MP4 path and Tier B server path tested separately when configured.
- [ ] Upload cancel, interrupted chunk, reload/resume, retry after response loss, publish once and verify media and cover. Test iPhone Files and Photos picker, Android gallery.
- [ ] Browser export if AVC/AAC supported: trim, speed, text, audio mix, captions, verify real duration and playback. If unavailable, record explicit fallback, retain draft and verify direct MP4 path; never count fallback as export success.
- [ ] Original audio and catalogue reuse permissions, revocation, mixing volumes/fades, speaker/Bluetooth interruption, no unauthorized reuse or source URLs.
- [ ] Caption toggle for media with tracks, unavailable message for media without tracks, readable burned captions, screen reader VoiceOver/TalkBack, keyboard if available, focus restoration, reduced motion, contrast and text scaling.
- [ ] Comment/share/options sheet, keyboard/viewport change, safe area, scroll restoration, rotation; no keyboard obscures composer.
- [ ] Repeated open/close/refresh and account switch; listener/observer/video cleanup; no private Cache Storage, stale media or drafts from another account.

## Automated evidence and release gate

Run all four CI browser projects and PHP/static tests at the same SHA. CI uses synthetic files, fake camera where supported, simulated lifecycle events and desktop Chromium memory instrumentation. Record exact skip/fallback reasons; do not convert failures to skips. Physical checklist, real weak-network measurements, OS background and real camera/codec validation remain release gates. Do not mark a device passed until its evidence is recorded.

## Remaining manual release gates — CI 49442692330 follow-up

All items below are UNVERIFIED; record candidate full SHA, device/browser/OS, Tier A/B, network, date, result and evidence for each. Do not enable production flags or deploy on the basis of this list.

- [ ] Physical iOS Safari and installed PWA: silent switch, muted autoplay/unmute, swipe, comments/share close and exact playback/seek restoration, background/foreground, camera permission denial and late return, picker, local export or explicit supported fallback.
- [ ] Physical Android Chrome/PWA and low-memory phone: repeat 200 swipes, inspect native memory and heat, no stuck playback, correct video release, interrupted uploads, camera and permission recovery, network offline/reconnect and slow data.
- [ ] VoiceOver/TalkBack and external keyboard: focus after sheet closure and clip reorder, seek slider stays on current Reel, up/down/J/K, play/mute/like/comments, announcements, captions, reduced motion, contrast and readable controls.
- [ ] Hostinger isolated staging: verify exact approved manifest, actual PHP web-SAPI, DB/version/permissions, HTTPS/rewrite and private media paths; rehearse backups and byte restoration, V25 preflight/migrate/check, feature flags default off, rollback and forward recovery; do not reuse production credentials or data without approval.
- [ ] Tier A no-renderer behavior and Tier B isolated FFmpeg/ASR real media/codec capability, disk limits and rights; validate no unlicensed catalogue assets; independent security/secret-history review, legacy deletion lifecycle ownership and privacy acceptance.
- [ ] Final operator sign-off with all six CI jobs green for the exact candidate, explicit disposition of capability skips, manual evidence and approved deployment window. Production remains unchanged.
