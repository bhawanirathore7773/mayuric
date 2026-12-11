# Mayuric final acceptance matrix and release inventory

Source baseline: user's Mayuric Posts Module Master Prompt (sections 5–16). Status below is a source review plus documented CI coverage, not certification that every requirement is complete. MUST means required; a partial MUST is a release blocker unless the user explicitly accepts a revised scope. No merge/deploy.

## 1. Requirement traceability

| Original requirement | Current implementation / evidence | Remaining acceptance or gap |
|---|---|---|
| 6A composer | posts.js composer/details, canvas editor, image/video gallery, poll, crop/filter, draft, optimistic pending card; posts.php p_up/p_create/chunks; browser recovery tests | MUST: styled text backgrounds, full per-file retry/backoff and multi-slide failure/long backgrounding, session expiry/resume, physical camera and keyboard behavior not fully demonstrated |
| 6B media | GD MIME/dimension/memory guard, EXIF, variants, MP4 mvhd validation, gated media/ranges, GC queue; smoke/HTTP cases | V14 stores bounded 12x12 server-reencoded PNG LQIP for new media; old media retains lazy fallback, no sensitive preview bytes. MUST: real MP4/HEIC/EXIF/panorama/10MB+ and codec tests pending; no transcoding guarantee |
| 6C feed | SQL visibility, following/For You/close feed, keyset, windowing, pull refresh, anchor restoration, polling and empty states; benchmark | MUST: exact restored multi-page history and unseen divider/actual cold-start suggestions not complete; no 5k-follow/100k-post acceptance |
| 6D card/viewer | responsive split viewer, swipe, sensitive reveal, carousel, alt, single video, reaction/menu; browser viewport tests | One visible plain-text root comment preview and one followed liker on public non-sensitive posts, gated by blocks/hidden counts. MUST: broader card parity, sticky media preference/real autoplay and haptic behavior need complete testing |
| 6E engagement | reactions/save/poll, threaded comments with top/newest, mentions/GIF, shares, story cards, view dedup, collections; offline desired-state/attempt-key queue for reactions/saves, poll, comment create/like, Story share and share count; visible reply counts/creator-replied badge | MUST: all interactions offline/optimistic not implemented; comment edit/delete/pin, collection operations, voice recording persistence and chat/group share retry semantics incomplete |
| 6F profiles | 3-col grid, private gate, own saved/management, pin/reorder | SHOULD: dedicated Tagged and Repost/Remix tabs missing; grid and counts on all private-profile routes need device acceptance |
| 6G discovery | search/explore/tag and Unicode suggestions, deterministic ranked candidate snapshots | SHOULD: top/recent tag modes, cached trending and caption search not complete; Unicode normalization optional intl |
| 6H notifications | current visibility/actor gates, authorized reaction grouping before list limit, current visible comment deep links, mention/comment/quote/collab and push-safe routes | MUST: exact historical comment event IDs, all requested event types and broader aggregation beyond reactions not implemented; actual push not verified; per-type preferences SHOULD |
| 6I creator | edit caption/settings/music, counts, public-only consent quotes and coauthors, reorder | SHOULD: media alt editing, audience insights split/charts, broader attribution and quote removal UX incomplete |
| 6J safety | privacy, block, mute/hide, report post/comment/account, moderator queue/audit, hidden words, rate limits, scheduled GC and tested deleted-user Posts operator cascade | MUST: automatic account lifecycle cascade remains incomplete (no legacy deletion contract); account sanctions require separate operator review; auto-hide threshold intentionally not implemented (brigading risk; explicit moderator quarantine instead); duplicate-caption/new-account heuristic coverage incomplete |
| 6K differentiators | vibe text, licensed local music reference, quotes, expiration, memories/prompts, voice comments, wellbeing, suggestions, selected keyboard shortcuts | SHOULD: vibe filter, photo dump/per-slide captions, full music playback/edit parity and all shortcuts incomplete. Empty licensed music catalog blocks real song acceptance. DELIGHT: richer algorithm controls, memories/hashtag personalization optional |
| 7 UI and accessibility | responsive CSS, selected axe rules, keyboard carousel, reduced motion and browser viewport coverage | MUST: WCAG contrast/screen reader/full focus and touch paths, light/dark visual review, physical iOS keyboard, 60fps and layout shift acceptance pending |
| 8–12 data/API/security/performance | V14 schema, actual dispatcher, privacy and auth guards, moderation, retries, rate limits, measured synthetic 3k post benchmark, migration rehearsal | MUST: 100k posts/10k users p95, 1M EXPLAIN/no filesort, 500-post scroll stability, real 4G first paint not established. No comprehensive independent penetration test. Some legacy GETs perform maintenance/presence side effects; no global no-write-GET certification |
| 13–16 tests/delivery | PR diff, cumulative SQL, delivery notes, PHP/HTTP/Playwright tests, runbook, inventory tool | MUST: full edge-case matrix and current API reference for every action still incomplete. Original production installer/schema unavailable; no full production migration or backup acceptance |

Runtime remains PHP/PDO, vanilla JS/CSS, no production npm/framework dependency. Playwright/axe npm is test-only tooling (explicit exception to original no-npm runtime constraint). Cron optional; opportunistic cleanup remains. No licensed assets supplied or invented. Do not promise "zero glitches" or Instagram parity.

## 2. Security sign-off scope

CI/source evidence: every Posts dispatch goes through authentication, request method/header and account checks; p_vis/p_available/p_owner/media checks; prepared statements; server output escaping and text nodes; MIME/size/pixel limits; account/attempt locks; bounded rate policies; private no-store; root deny rules; moderation public-review gate; additive migration and file GC. Review current code in posts.php, api.php, auth_security.php, legacy_media.php, rate_limit.php, db_retry.php and tests. No claim these checks exhaust legacy attack surface. Remaining: real host TLS/CSP/proxy/cache, original schema and DB grants, cross-device concurrency/large uploads, dependency/release review, independent application security and privacy assessment, account lifecycle. No automatic approval for unresolved MUSTs.

## 3. Exact deploy delta (tracked runtime changes against original main)

Transfer all together after staging approval and freeze; never copy partial API/helper versions. Runtime new/modified files:
- .htaccess
- api.php
- auth_security.php
- chat_privacy.php
- db_retry.php
- index.html
- legacy_media.php
- posts-schema.sql
- posts.css
- posts.js
- posts.php
- rate_limit.php
- sw.js
- uploads/posts/.htaccess

Unchanged required runtime files include manifest.json, icon-192.png, icon-512.png, apple-touch-icon.png, gifs/catalog.json, music/tracks.json and existing catalog media. Use the inventory generator for exact complete allowlist and SHA-256 of each tracked runtime blob from the chosen immutable commit:
    bash tools/release-inventory.sh FULL_40_CHARACTER_COMMIT_SHA
An unclassified tracked path fails validation; review rather than automatically publishing it. Keep existing production config.php, users, database, existing uploads, catalog media and private storage, and hosting-provided files (.well-known/assetlinks.json or ACME where configured) untouched. Validate actual installed catalog files and licenses. Never sync --delete. Keep documentation, tools, tests, workflows, git history, config backups and dumps out of public_html. The operator tools go in a private non-webroot directory. This is inventory, not an executed deployment or packaged APK.

## 4. Staging acceptance checklist (record actual evidence, owner, date, result)

- [ ] Approve scope changes or implement all partial MUSTs above; no claim of complete original specification otherwise.
- [ ] Verify exact chosen commit push/PR CI; record inventory hashes and transfer verification.
- [ ] Confirm sanitized installed legacy schema and markers, supported PHP/MySQL/MariaDB versions, grants, CLI/web-SAPI limits, document roots, private paths, quotas.
- [ ] Freeze all writes, stop maintenance, back up DB/config/app/legacy uploads/private posts+voice; test matching restore into separate staging with counts/hash/media reads and measure recovery time.
- [ ] Run release preflight, manual V14 migration, installed-schema checks with Posts disabled. Test wrong database refusal and no schema drift.
- [ ] TLS with valid certificate, canonical host, no redirect loop, Secure/HttpOnly/SameSite, CSP/HSTS/nosniff/CORP and no-store on actual Hostinger. Verify denial of raw private paths and old Story gated URL, authenticated 206/416, proxy/CDN cache exclusions.
- [ ] Disable Posts; verify login, account switches, profile/search, follows, chat/group/Story/push/calls (real media), notifications and PWA update. No Posts reads/writes or old shared-media leaks.
- [ ] Enable only on staging; A/B/C/D private/follower/close-friend/block, all post forms and actions, media revocation, moderation, scheduled/expired/restored posts, lost acknowledgements, account isolation, draft and offline retry.
- [ ] Test Android Chrome/PWA, iPhone Safari/PWA, desktop Chrome/Firefox/Safari, light/dark, reduced motion, keyboard/screen reader, slow 3G/4G, offline/reconnect, rotation, virtual keyboard, low-memory/storage pressure. Test camera/mic, large MP4/voice codecs, true WebRTC calls, push delivery and install/update.
- [ ] Load realistic 100k posts/10k users and 5k follows, 1k comments/100 replies, concurrent writes and cleanup; capture p95/EXPLAIN, payload, first paint, scroll frames/memory, disk/DB capacity and queue metrics. Compare original budgets, not synthetic claims.
- [ ] Verify bounded maintenance on correct target, cleanup retries and orphan lifecycle. Test deletion and backup retention policy. Confirm no production cron is configured until approval.
- [ ] Rehearse disabled rollback with exact approved security-hardened bundle; verify legacy smoke, no private reads and no writes; forward recovery restores existing post/receipt/media. Do not enable older bundle with known fixed defects.
- [ ] Document all failures and sign-off from release operator/owner; keep PR draft if gates fail. Deployment is separate explicit approval.

## 5. Rollback acceptance

Pinned prior hardened code d866c33 is used only for disabled-state compatibility rehearsal on disposable Chromium fixture, with candidate V14 database and existing private bytes. Current fixes are absent in the prior version, so it must never be treated as safe enabled rollback. Candidate restore and re-enable in CI is forward recovery, not database downgrade. Verify actual prior and candidate asset files, flag transition, private media denial, legacy reads, and receipt/media preservation. Original main is not a security-compatible rollback floor. Production exact bundle, PHP opcache/atomic switch, drain and recovery of DB/files at realistic scale remain staging gates. See RELEASE-HOSTINGER.md for procedures.

## 6. V14 iteration scope

New preview metadata is keyed by the generated thumbnail, created in the same database transaction as upload, exposed only under current post visibility and never for sensitive posts, removed with durable file GC. Existing media has no backfill; old images retain normal loading. Payload overhead is bounded at 600 bytes per slide but worst-case full carousel page size still needs production-like benchmarking. Account reporting is available from profiles with anonymous deduplicated cases; account decisions are dismissal/reopen only, not a ban or quarantine. The explicit CLI cascade operates only after the legacy user row is gone and does not implement an application-wide deletion workflow. Queue items are account-local, bounded at 80 with explicit overflow rejection; rejected comments can be retried/discarded, logout clears queue. Comments may have committed before a failed acknowledgement, so discarding a pending retry is not server-side deletion. No blind retry of legacy chat sends. Cross-tab queue races, session-expiry preservation, all remaining actions, exact historical notification event targets, and other MUST/acceptance gaps remain blockers. No scope waiver or production certification.

## 7. Conditional comment and collection membership iteration

Loaded comment threads support queued edits and deletions; edits carry the original body and edited timestamp, reject stale state, and recognize a matching desired body without rewriting metadata. The server's 15-minute edit window still applies to new changes. Authorized deletion retries recognize existing tombstones without recounting twice. Collection membership queues desired state; collection create/rename/delete, pin, voice persistence, chat/group receipts, exact notification event tracking, cross-tab serialization and session-expiry recovery remain MUST gaps. Offline comments require a previously loaded thread; rejected changes require refresh/discard; no claim of durable offline read cache or full conflict resolution. Existing explicit logout cleanup remains unchanged. No migration required for this iteration; staging/device acceptance and both CI runs still required.

### Cross-tab replay scope

When the Web Locks API is present, account-scoped exclusive replay and mutation locks serialize cooperating tabs' queue operations. A stale snapshot entry is checked before replay; storage changes invalidate matching visible cards and comment sheets in other online tabs. Unsupported browsers retain the prior single-tab behavior, and direct online actions and explicit logout/session expiry still require comprehensive cross-tab acceptance. Added a real-browser offline edit/delete reconciliation test and unit lock-contract coverage; no claim that multi-tab browser tests or full collection CRUD are complete.

## 8. Composer UX refresh (main)

Full-screen mobile three-step composer: OS picker, swipeable selected media, individual editing/video cover, then share with caption, music, place, poll, audience and advanced options. Home header hosts create and unread notifications; legacy alerts remain on other routes. Existing media limit, local/cloud drafts, publish receipts and retry retained. Compact thumbnail progress uses byte-weighted approximate media progress; commit acknowledgement separate. PWA cannot enumerate/silently select the phone library; first user-selected item is previewed. Native gallery grid, dedicated per-slide tagging, arbitrary stickers, external-network crossposting and unlicensed music are not implemented. Main push CI now runs; staging/physical devices mandatory; prior offline comment browser failure remains unverified. No deployment performed.

Composer follow-up: added multi-selection/back-navigation browser regression and corrected a dynamic text-based locator in the earlier offline-comment test. Updated publishing unit fixture for byte-weighted progress and blocked changing media while an editor is open. Browser/device verification still required.

Unified creation entry: Home plus immediately follows Mayuric branding; separate header camera removed. Create menu offers Post and Story (existing composer), including pending post status while keeping Story available. Notification bell stays on the right; story-only plus fallback retained when Posts is disabled. Browser regression covers header placement and both destinations. No DB or API changes.

Home-only creation entry: removed fallback global plus injection from navigation; only Home header can open unified Create menu, and N shortcut is Home-only. Retained normal non-Home navigation, alerts and uploads. Added cross-route browser regression. No API/schema changes.

Four-destination navigation: Home, Chats, Search and Profile only. Alerts now reachable via core Home header bell even with Posts disabled; core inline CSS and Posts stylesheet hide stale injected nav buttons. Cache-busted asset references; no API/schema changes. Actual hosted HTML/cache not verified.

Feed card refresh: compact author/location header, inline vector actions and reaction counts, caption hierarchy, smaller carousel controls and edge-to-edge mobile media. Existing followed-liker hydration now includes approved connection avatar/name (following first; public follower fallback) without adding feed queries. Public non-sensitive reaction list is paginated and excludes blocked/private-unfollowed identities; restricted/hidden-count posts do not enumerate names. No schema migration. Existing reaction choices and share actions retained; no separate repost semantics or automatic translation introduced. Browser/host acceptance pending.

Profile and comments UX refresh: compact profile identity/stats, real visible post count, settings and activity screen with existing management controls, profile sharing, three-column grid and continuous forward viewer for grid-origin posts (loaded keys then source pagination, visibility rechecked). Generic Posts dialog header drag dismissal and comments sheet with independently scrolling list, keyboard-sized viewport and pinned input; successful sends switch to newest ordering and preserve input focus. Direct-link viewer and backend permissions retained; no schema changes. Physical iOS keyboard/drag and browser CI remain required. Highlights, tagged/repost tabs and full activity history are not introduced as unsupported placeholders.

Follow-up: sheet handle retains pointer capture on the actual target; input-specific focus controls expanded comments height; settings traps keyboard focus and makes the background inert; vertical viewer observes appended cards and rechecks pagination sentinel. Added drag gesture and visible-post count assertions.

Screenshot-driven refinement: removed legacy story-avatar negative offset, explicitly reset dialog max-width, compact full-width mobile comment/share sheets with no visible X (drag handle remains accessible), inline emoji/GIF composer, searchable multi-recipient sharing without automatic retry of ambiguous delivery, full-screen settings destinations, saved collection management and authorized notification thumbnails. Protected p_media remains enforced and sensitive previews omitted. No migration. Physical device verification pending.

Regression additions: mobile sheet width, no visible close X, settings Saved navigation, protected thumbnail markup and searchable sharing. Production login protection unchanged; browser suite login-stage failures remain to be investigated.

Interaction pass: compact non-stretching comments, actor avatars in feed comment preview, protected shared-post cards, comment icons in activity and best-effort public-only system push previews, archived unread styling while badge/push remain suppressed, retained settings screen, consistent follower labels and list back navigation, history-based comment return, discovery grid on Search, pull refresh across home tabs. Browser/real-device checks still required. Phone notification image/icon rendering is OS-dependent; sensitive/private media excluded from push previews.

Media composer refinement: native file picker on user activation (fallback explicit button), selected-media reorder by direct pointer drag and Alt+Arrow, thumbnail removal, live grouped photo tools with crop positioning/zoom and explicit Done, public visible place-label suggestions, personalized Search discovery with public Explore fallback. Story picker opens directly from Create, selected media canvas supports contain/zoom/pan, text and mentions drag, font/colour editing, video sound toggle, and persisted bounded layout metadata. No new schema. Story Close Friends intentionally not offered until all story audience/media gates can be safely migrated; gallery access remains native user-selected PWA file input. No external geocoding or native permissions bypass.

Follow-up: native post picker launches within original gesture and queues selected files for recovered draft; group post pushes include actor name and public thumbnail; story text size control and comment avatar ring fit. Regression tests cover sensitive/unauthorized preview omission, public location suggestions, compact comments, thumbnail removal and no manual move buttons, Search and viewer updates. UI browser tests reuse authenticated fixture cookies only for non-auth scenarios; explicit authentication/revocation test still performs real fresh login. Production authentication and rate limiting untouched.

Story audience v9 migration: adds stories.audience, story_close_friends and per-story recipient snapshots. Story-specific close list; removal revokes existing grants, adding later does not expand previous stories. Existing stories retain prior visibility. New Public stories respect private-account restrictions. Close Friends never grants via mentions. Deploy API and legacy_media together before UI under maintenance; NEVER roll back to pre-v9 readers while a Close Friends story exists (old readers ignore audience). Delete or expire restricted stories before downgrade; verify backups and staging E2E privacy before production. No unlicensed music files included.

Added browser regressions for inline replies and Story audience privacy, including direct media, mentions, recipient removal/re-addition and public account privacy changes. JavaScript parser verified; browser CI pending.

## Reels experimental rollout
Disabled by default. On staging only, set settings `mv_reels_enabled=1` after tests. Reels reuses single MP4 Posts (max 120 s, existing host limit/24 MB resumable pipeline, original video retained). Public, non-sensitive, visible videos only; personalized existing tag/engagement discovery then recent eligible videos, deduplicated. Native snap scrolling, active video, one next-video preload hint (disabled on constrained networks), original audio mute, interactions and shared post routes. No independent Reels data type, multi-clip mixing, licensed commercial audio, ABR/HLS, server transcode, watch-time ranking or native device-wide gallery integration. These remain release gaps; do not advertise Instagram parity. Verify on physical iOS/Android and actual network throughput. Story audio selector uses legitimately hosted catalog/user audio, stores bounded offset. Story transforms use shared canvas pointer capture and rebase; test touch handoff and playback alignment.

Added Story text outside-tap and notification split destination browser checks, plus the default-off Reels API gate regression. Real multi-touch, audio, ranked Reels playback and enabled-state validation remain staging acceptance requirements. Existing browser CI was red before this pass; do not deploy until repaired and retested.

Story library regression: declare catalog arrays before fetch, prevent duplicate concurrent opening, allow direct title selection, retain original Vibes fallback. Reels now exposes existing server-authorized Not interested and report actions from its options sheet, shows playback progress, and selects the active reel via snap-scroll position. Browser and device QA remain required. Public feature research references: https://about.fb.com/news/2023/04/instagram-reels-trending-audio-and-gifts-updates/ and https://about.fb.com/news/2024/11/introducing-recommendations-reset-instagram/. Full timeline, multi-clip recording, remix, templates, captions, recommendation reset, and creator retention analytics are gaps, not claims of parity.

## Browser regression repair
The 13e0194 push failed all four browser jobs (core checks passed). Fixed the step-two selection thumbnail rule that resized the remove button over the entire selectable slide, and captured the clicked grid's own pagination context rather than relying on the global feed after visiting Saved. Corrected the public-sensitive preview regression fixture to avoid unintentionally switching its audience back to Only me; retained cross-account denial assertions. No PHP/schema changes. Re-run all CI suites; not a production sign-off. Existing release gaps and physical device/host acceptance remain.

### Session-expiry recovery
Both legacy and Posts request handlers now distinguish a 401 expiry from explicit logout and account mismatch. The expired in-memory generation is invalidated and publishing is stopped, while existing account-local queue and persisted draft checkpoints remain for the same account's reauthentication. Explicit logout and account-mismatch handling retain destructive local cleanup; no queued operation is sent as a different account. Browser regression revokes the session with a queued save, confirms the queue survives login screen, reauthenticates and checks successful server reconciliation. Local checkpoints are device storage, not encryption or a shared-device privacy guarantee; unsaved edits and simultaneous logout across tabs still need acceptance. No migration.

## Story editor rotation and handoff pass
Added bounded, backwards-compatible rotation metadata for text, mention group, song sticker and background media. Composer and viewer apply matching transforms; two-finger angles wrap across ±180°, release rebases the remaining pointer without changing rotation, and media reset also resets angle. Browser regression drives synthetic pointer handoff and tests server sanitization round-trip. Music playback now seeks before starting and releases the previous audio source. Existing licensed catalog is still empty; physical touch and real music playback remain acceptance gates. Mentions remain a grouped layer, not individually movable. No new database migration. The preceding run 48773843201 passed the checks and all four real-browser test steps but failed disabled rollback rehearsal; do not claim deployment readiness.

### Independent Story mentions and isolated rollback identity
New stories store up to five independent mention transforms, sanitized on the server and returned only for actual stored mention recipients. Legacy grouped stories retain their old layout. The clip range announces its selected time interval. The disposable Chromium rollback script creates a dedicated short-lived fixture token through the CLI-only CI fixture, then exercises real cookie authentication and existing disable/restore checks; no runtime auth/rate-limit change. Physical touch and licensed audio acceptance remain external gates.

## Reels player interaction pass
Added accessible timeline seeking, explicit play/pause, preservation of manual pause across modal/visibility transitions, active-reel playback guards, and corrected pagination continuation after ranked pages. Enabled-state browser regression creates a real two-second synthetic MP4 and poster, verifies public eligibility and private denial, and checks playback controls. The flag remains off by default. FFmpeg is test-only; no production dependency. Full multi-clip capture/edit/export, mixed music, remix, captions, retention ranking and device acceptance are still outstanding.

### Enabled Reels navigation regression
CI run 48776292958 passed core checks but all four browser jobs failed at the enabled Reels nav visibility assertion. Both the inline legacy and Posts stylesheet allowlists now permit the feature-gated Reels link; disabled state still does not render the link. Rollback was not reached in that run.

### Advanced Reels timeline (optional renderer)
Account-local drafts retain up to five original clips, trim points, order and user-provided audio/volume controls, including binary IndexedDB fallback. Native camera capture is per clip, not an embedded camera recorder. Opt-in FFmpeg renderer produces one 540x960 H.264/AAC MP4 up to 60 seconds; existing post upload, privacy and publish receipts remain authoritative. Original clip and music previews are separate; final mix is exported. Cloud drafts contain the rendered video, not source timeline. No licensed catalog. Physical camera, long renders, sandboxing and full CI verification remain gates.

### Reel recording and music offset backend
Renderer accepts a validated music start offset and pads silence when the selected track ends. Browser-recorded WebM without a duration header is inspected using bounded video packet timestamps; normal source validation and private MP4 output remain unchanged. Regression adds a live-muxed WebM and nonzero music offset plus invalid segment rejection.

### Embedded camera, drag timeline and music preview
Camera/microphone requested only after Record clip; a separate start/stop control records bounded clips via MediaRecorder, with native device capture fallback. Tracks are stopped on close, hidden page or account change; in-progress clips are discarded on interruption. Timeline supports pointer reordering plus keyboard buttons and draggable trim ranges. Music start offset persists in account-local draft and is applied to render. Timeline preview uses clip-relative position plus prior clip durations to seek music and correct drift; clip transitions and browser autoplay/volume constraints are not sample-accurate. Physical camera, permission and iOS audio tests remain acceptance gates.

Regression additions: synthetic pointer reorder and trim-range events, music offset recovery after reload, rendered PCM energy after skipping initial silence, and synthetic camera permission/track-release checks. Hardware and real recording codec coverage are separate acceptance gates.

Camera stop now has a three-second finalization watchdog and stops input playback during capture. The desktop Chromium test uses a moving synthetic canvas stream and real MediaRecorder to save two clips; capability-based skips are explicit. No physical camera access is needed in CI.

### Reel templates and effects
Three editable templates apply clip trim lengths, color looks and cut/fade presets to existing clips. Six allowlisted looks and cut/fade-through-black effects are applied during private MP4 render; CSS preview is approximate (not color-calibrated). Fade preserves duration, not overlapping crossfade. Regression verifies monochrome output bytes, rejects unknown filter values and checks local draft persistence. No arbitrary FFmpeg expressions accepted.

### Permission-controlled response remix
Reels can link an independently recorded response video to a public, non-sensitive, single-video original whose author explicitly enables quoting/remixing. Existing quote relations and revocation rules are reused; the source is never copied or composited, and the server rechecks eligibility at publish. Original link disappears when disabled or no longer authorized. Private, blocked, archived and deleted originals remain inaccessible. This is response remix, not split-screen visual remix. Cloud and local drafts preserve only the reference key. Regression covers publishing and author revocation.

### Timed captions and optional automatic transcription
After rendering or choosing a Reel, the composer offers timed caption editing, playback overlay, local ASR generation when explicitly configured, review/correction, and MP4 burn-in. Unapplied edits block publish and cloud saving; local drafts retain cues and original uncaptioned video so captions can be changed without stacking. CI exercises a deterministic ASR adapter and literal text burn-in with rendered pixel checks; real model accuracy, language coverage, font shaping and device performance remain deployment gates. Captions are burned-in, not toggleable subtitle tracks.
