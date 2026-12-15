# Mayuric / Hostinger release runbook — V15 candidate

**Not authorization to deploy.** Draft PR #3; no merge, release, cron installation or production changes performed. This runbook supersedes the historical deployment instructions in POSTS-DELIVERY.md. All commands below are for an isolated staging copy first. Do not execute against live users without a separately approved maintenance window, verified backups and release decision.

## 1. Release inventory and blockers

Use one reviewed commit as a complete bundle: index.html, api.php, r.php, posts.php, posts-schema.sql, posts.js, posts.css, auth_security.php, rate_limit.php, db_retry.php, legacy_media.php, chat_privacy.php, sw.js, manifest/icons and root .htaccess; retain existing GIF/music assets and uploads. Preserve the installed config.php and database credentials. Upload SQL only if required by runtime posts_init, with direct HTTP access denied. Keep .git, CI, tests, tools, this runbook, delivery notes, dumps, archives, credentials, and logs outside every public document root. Do not use a destructive sync with --delete against public_html. Verify hashes of the approved bundle before/after transfer, including hidden .htaccess. No mixed-version clients/servers during migrations; use a maintenance gate at the hosting layer, not an app-only flag.

Mandatory gates:
- Inventory exact Hostinger plan, PHP web and CLI versions, actual document roots for all domains/subdomains, MySQL/MariaDB engine/version, database size, storage quota, upload limits, open_basedir, TLS termination, rewrite and header support. Do not assume CI MySQL 8 equals the host engine.
- Obtain a sanitized schema-only export and compare all legacy table columns/keys/engines and installed migration markers. The repository lacks the original installer/production schema and credentials. Reconstructed V1–V14 CI fixtures are not proof against production schema drift.
- Verify restore on separate DB and private media directory; measure actual restoration time, agree RPO/RTO and freeze window. Test realistic data volume and disk/index build overhead. No destructive restore over a database containing newer writes.
- Complete physical iPhone/Android PWA, actual WebRTC audio/video/TURN, voice/MP4, real push, staging HTTPS/rewrite, private cache, and concurrent load acceptance. CI tests do not certify these.

## 2. Configuration (never commit secrets)

Retain DB_HOST, DB_NAME, DB_USER and DB_PASS in the existing protected config.php. Use explicit absolute POST_PRIVATE_DIR and VOICE_PRIVATE_DIR under a private path outside **all** webroots, not symlinks to public directories. Separate them; provision owned by the PHP process with 0700 directories and restrictive file permissions. Check parent traversal rights and open_basedir, quota, and PHP read/write access from web SAPI, not only SSH user. Existing uploads/chat and uploads/stories are legacy on-disk locations; do not move them without a separately tested migration. Their static routes must remain blocked/gated.

Recommended optional config (replace paths with verified absolute paths):
- define('POST_MANUAL_MIGRATION', true);
- define('POST_PRIVATE_DIR', '/absolute/private/mayuric/posts');
- define('VOICE_PRIVATE_DIR', '/absolute/private/mayuric/voice');

Keep POST_MODERATOR_IDS unset until explicit trusted moderator IDs are approved. Never grant a role via client input. GIPHY_PUBLIC_KEY is optional and public-facing; verify licensing. TURN_URL, TURN_USER and TURN_PASS should refer to an approved dedicated TURN service; fallback public relay is not a production SLA. Existing static TURN credentials are returned to authenticated clients; use a separately designed short-lived credential mechanism before scaling. Web Push VAPID material lives in settings: protect backups and do not regenerate casually.

Use a supported PHP version (release preflight requires >=8.1; choose a currently supported release), PDO MySQL, mbstring, fileinfo, GD, OpenSSL, curl; optional EXIF/WebP/intl. Recommended web-SAPI upload_max_filesize=24M or higher, post_max_size=32M or higher, memory_limit=256M or higher, tuned based on measured limits; ensure effective p_config values and upload temp directory. Do not set unlimited memory to evade image validation. Set display_errors=Off, log_errors=On and private error log. Validate session.save_path is private, secure cookie attributes over HTTPS, and time synchronization (DB and PHP). Existing SQL uses double-quoted string literals: ANSI_QUOTES incompatible. Review least-privilege DB grants: DDL required for legacy lazy migrations and initial schema; after rehearsing all migration paths, determine runtime privileges and monitor any missing-table failures. Never expose phpMyAdmin or backups to anonymous visitors.

## 3. Backup, restore and recovery

1. Schedule a write freeze covering web/worker requests, uploads, scheduled cleanup, account deletion, and any direct database writes; drain in-flight publish/cancel jobs. Feature flag alone does not stop legacy writes or in-flight requests. Record exact deployed commit, DB/schema versions, settings feature state, and private media paths. Pause cron.
2. Create protected, encrypted offsite backups: full database (including users, settings, tokens, chat grants, all legacy and Posts tables), public app and uploads, outside-webroot posts/voice storage, config and hosting rewrite settings. Treat all as sensitive; restrict access, retention and deletion. Never upload to public_html or GitHub.
3. Use a database-consistent export (e.g. mysqldump --single-transaction --no-tablespaces with supported client options, using a protected defaults-extra-file or provider backup). Confirm all tables are InnoDB; single-transaction alone does not cover concurrent DDL, filesystem consistency or nontransactional tables. Freeze writes while taking matching file snapshot. Check dump nonempty, export warnings, file inventory, SHA-256 checksums, permissions, and free space. Do not pass DB passwords in shell history or logs. Hostinger panel export/import may be needed if CLI unavailable.
4. Restore to a separately named empty staging database and distinct private storage. Validate counts and representative account/chat/post/media/receipt/report references, permissions and hashes. Compare restored records and actual authorized media reads. Confirm credentials point only to restored staging. Do not overwrite production to test restore. A backup that has not been restored is not a verified recovery plan.

## 4. Migration version inventory

| Marker | Cumulative additive schema intent |
|---|---|
| V1 | Core posts, stages, media, interactions, comments, polls, tags, privacy, reports/prefs/share |
| V2 | Collections and music |
| V3 | Discovery |
| V4 | Remix preferences and quotes |
| V5 | Collaborations |
| V6 | Chunk uploads and drafts |
| V7 | Wellbeing |
| V8 | Voice comment policy and audio |
| V9 | Mentions, profile grid, review and review log; report backfill |
| V10 | Comment mentions |
| V11 | Durable file-GC queue |
| V12 | Publish receipts and cancellation fences |
| V13 | Twelve performance indexes |
| V14 | Bounded 12×12 PNG media preview metadata, current-visibility gate and durable GC |
| V15 | Account-scoped Reel watch sessions and recommendation reset generations |

Current schema is cumulative CREATE TABLE IF NOT EXISTS plus index additions. It does not automatically reconcile arbitrary incompatible existing definitions. MySQL DDL implicitly commits; a failed migration can leave partial tables/indexes. Readiness is written only after schema/critical uniqueness checks and idempotent report backfill. A DB-scoped advisory lock serializes Posts migrations. Existing enable flag preserved by initialization; fresh default is disabled. Never manually fake version markers or blindly drop/recreate a table. Existing legacy automatic migrations v3–v8 now serialize under a separate advisory lock and write markers only after successful DDL; duplicate-column errors alone are tolerated. Other lazy tables are distinct; warm and verify them on the staging copy with actual authenticated flows. Manual Posts mode does not suppress legacy DDL.

## 5. Preflight and staging migration

Install tools/posts-release.php outside public_html, set MV_APP_DIR to the staging app directory. Explicitly name the staging DB and absolute document root, which must contain the app. The preflight is read-only. It checks required release files, PHP extensions, storage boundary and permissions, DB target, legacy minimum columns/engines, SQL mode and flag. --check additionally validates V1–V15 markers, cumulative column/table contract and critical indexes and warmed legacy columns/markers. It cannot fully validate all production schema constraints, host settings or FPM behavior.

Example, replace placeholders (never run against live DB by mistake):
    MV_APP_DIR=/absolute/staging/public_html php /absolute/private/tools/posts-release.php --preflight staging_db /absolute/staging/public_html

After backup and write freeze, disable Posts using the exact settings key mv_posts_enabled (update v to '0'; check result). Set POST_MANUAL_MIGRATION=true in staging config, then transfer the complete new bundle. The API returns disabled config/503 for Posts until V15 readiness exists; ordinary legacy routes are not gated by this flag.

    MV_APP_DIR=/absolute/staging/public_html php /absolute/private/tools/posts-release.php --migrate staging_db /absolute/staging/public_html --confirm-maintenance
    MV_APP_DIR=/absolute/staging/public_html php /absolute/private/tools/posts-release.php --check staging_db /absolute/staging/public_html

Migration refuses if enabled or DB target mismatches. If index/column drift or DDL error occurs, stop, inspect protected logs/metadata, correct only the verified discrepancy on staging and rerun. Do not mark ready manually. Monitor free storage, lock waits and elapsed DDL. Test disabled app: login, chat, stories, profiles, groups, notifications, calls, legacy media, PWA; verify no Posts write/read or static file leak. Then enable only in staging with a deliberate operator SQL update to mv_posts_enabled='1' after successful --check; verify p_config and repeat acceptance. Disable if any failure. No automated enable in release utility.

## 6. HTTPS, rewrite and HTTP checks

Use valid TLS certificate, canonical allowed hostname in Hostinger/vhost configuration; existing HTTP redirect uses HTTP_HOST, so reject unknown Host headers at trusted server boundary. Verify no redirect loop behind reverse proxy, never trust an arbitrary X-Forwarded-Proto from public clients. Confirm PHP sees HTTPS on real TLS requests (Secure cookies on remember/session and chat grants; HttpOnly and appropriate SameSite). Confirm HSTS, nosniff, SAMEORIGIN, Referrer-Policy, Permissions-Policy and CSP on success/error routes. CSP retains unsafe-inline for legacy inline JS/CSS; do not claim strict CSP. Verify mod_headers/mod_rewrite or LiteSpeed-compatible behavior and AllowOverride; Apache test fixture is not actual Hostinger.

Verify protected URLs return 403/404, not bytes: config.php, posts-schema.sql, .git, tests/tools, backups/logs, uploads/chat and uploads/posts. Valid old Story path must route through authenticated API, invalid raw paths denied; test with real disposable files, signed-in authorized/unauthorized users, public-to-private changes and Range 206/416. Verify API private/no-store and CORP same-origin; CDN/reverse proxy must not cache authenticated JSON/media or cookies, service worker push-only with no private cache. Verify logout and token revocation. Test real install and update, and ACME renewal path. Never use curl -k on staging/production.

## 7. Maintenance and monitoring

Use tools/posts-maintenance.php outside webroot, with exact app path and CLI config. After migration and restore acceptance, operator may schedule bounded batches at a conservative cadence (example every 5 min, adjust to observed queue growth):
    */5 * * * * MV_APP_DIR=/absolute/staging/public_html MV_EXPECT_DB=staging_db /usr/bin/php /absolute/private/tools/posts-maintenance.php --run-cleanup 2
Use actual Hostinger cron interface/paths; private logs with rotation. Verify ownership, PHP SAPI, correct DB, private storage and lock handling before enabling. Never install cron automatically from this branch. Track GC backlog/oldest pending, file/disk quota, DB size, error rates, 401/403/409/429/503, lock waits, latency and failed uploads. Inspect rate limiter growth, durable receipt retention and moderation logs. Both maintenance and deleted-user utilities require MV_EXPECT_DB matching the configured and connected database. Update any previous cron invocation before release. Explicit deleted-user script is destructive and operator-only; quiesce account lifecycle and confirm absent user; no blind orphan directory sweeps. Pause cron during backup, migration, rollback.

## 8. Rollback decision tree

First disable Posts (v='0'), stop cron and freeze writes at host; reconcile pending jobs via receipts before changing code. Preserve all new tables (including mv_post_lqip), indexes, receipt fences, GC queue and media. Prefer forward-fix or a previously verified compatible **security-hardened** bundle while disabled. A rollback to original main/old api.php may reintroduce private media, auth, CSRF and cancellation vulnerabilities; do not restore it as an automatic safe fallback. Preserve hardened rewrite/headers and private media deny rules, ensure bundled API/helpers compatible. Rehearse the exact approved rollback code on isolated copy, test legacy routes, auth and privacy. Do not drop tables/markers to emulate rollback; DDL is additive, not a reversible transaction. Restore DB + files only as coordinated recovery from verified matching snapshot, with explicit business approval of data loss since snapshot. Preserve newer writes via recovery plan, never silently restore stale tokens/private data. Keep maintenance if safety cannot be established. Resume traffic only after documented validation and explicit approval.

## 9. Sign-off

Record exact commit, backup ID/checksums, restored DB/media evidence, preflight/migration results, PHP/MySQL versions, TLS/headers/rewrite probes, physical devices, load/cron metrics, rollback test, operator and release approver. Reject release on any unauthorized bytes, data mismatch, CI failure, incomplete backups or unclear recovery. No merge or deploy authorized by this document.

V14 does not backfill existing media placeholders. Do not run older maintenance tooling while rolled back: older code is disabled-state compatible only and does not own V14 preview cleanup. Explicit deleted-user cleanup remains CLI-only after the account row is removed; freeze writes and account lifecycle, never reuse IDs. No automatic deletion of a live user or legacy account data is introduced.

### Optional advanced Reel renderer
Off unless both MV_REEL_FFMPEG and MV_REEL_FFPROBE are explicitly configured as trusted absolute executable paths in private config.php, Posts/Reels are enabled, and proc_open is allowed. Do not enable on shared hosting without verifying patched FFmpeg, H.264/AAC encoders, non-root execution, private storage, memory/CPU/process limits, request timeouts above 75 seconds, and OS sandboxing (network denied, filesystem restricted to required input/temp files). Fixed argument vectors, no shell, no remote source URLs, bounded clips/bytes/duration, global local render lock and private temporary files. Host crashes may require manual cleanup of stale .render-* directories while no render is running. Output is private MP4, not a published post. No migration.

### Optional timed captions and offline speech recognition
Manual caption burn-in requires a trusted absolute `MV_REEL_CAPTION_FONT` path and FFmpeg drawtext support. Automatic captions additionally require an executable `MV_REEL_TRANSCRIBE` adapter. It receives only a private temporary mono 16 kHz WAV and returns a JSON array of up to 40 non-overlapping `{start,end,text}` cues, max 100 characters per cue. No shell or network provider is called. The sample `tools/reel-transcribe.py` uses a preinstalled faster-whisper CPU model with `MV_REEL_ASR_MODEL` pointing to a local model directory; configure a dedicated isolated process environment with no network and no access to application secrets. The model, dependencies, language/font coverage and real transcription quality require independent staging verification. CI uses a deterministic fake ASR adapter, not real speech. Keep both config flags absent until these conditions are verified. Caption text is written to fixed private files with expansion disabled; no user-generated filter syntax. Captions are burned into the exported video and are not selectable subtitle tracks. No database migration.

V15 adds two InnoDB tables only. Require the same disabled migration/backup/rollback rehearsal; prior V14 bundle remains disabled during rollback. Watch samples retain a rolling 30-day window, pruned in bounded batches by the current maintenance task. Reset ignores old watch sessions for recommendations but does not erase owner aggregate history; existing likes/saves, follows and hidden posts remain unchanged. Shared discovery cursors are invalidated. Do not run old maintenance during rollback.

### Optional progressive adaptive Reel variants
Set `MV_REEL_VARIANTS=true` only after verifying the existing isolated FFmpeg renderer requirements. The CLI-only `tools/reel-variants.php --generate REEL_PK` requires `MV_APP_DIR` and exact `MV_EXPECT_DB`; it generates at most two smaller private MP4 variants (up to 360×640 / 540×960, 24fps) of one eligible public Reel. It never upscales or retains outputs that save less than 10% of original bytes. No HTTP request triggers conversion. Store outside web root in `.reel-variants-v1`, shared renderer lock, atomic publish and current-eligibility recheck. Each range request reauthorizes current visibility and source; no public URLs or persistent browser caching. Source GC removes variants before original. No new migration. Schedule generation via an approved bounded external job, not automatic web traffic; source crashes may leave `.tmp-*` files, remove only with renderer stopped. Disk capacity, generation throughput and host sandbox remain acceptance gates. This is progressive MP4 switching, not HLS/DASH segmented ABR.

### Scheduled rendition worker
The operator CLI supports `--run-batch 1` (up to 3 permitted); it scans up to 50 post IDs per run using a durable cursor, rechecks current public eligibility and skips a completed source marker even when no smaller rendition was beneficial. A database advisory lock prevents overlapping batches; the existing renderer lock serializes encodes. Failures advance the scan and retry on a later sweep, with nonzero exit status. Example approved cron (replace paths and DB name; do not install until staging): `*/5 * * * * MV_APP_DIR=/private/app MV_EXPECT_DB=approved_db /usr/bin/php /private/tools/reel-variants.php --run-batch 1`. No production cron has been installed. Scheduled/public transitions are picked up on subsequent sweeps, not instantly. Manual --generate remains available. Observe disk, runtime and errors before increasing capacity.

### V16 Posts media metadata and upload recovery
Three additive InnoDB tables store per-media notes, structured account tags and staging-attempt digests. No existing column is changed. Apply only using the disabled release migration rehearsal. Captions and account tags are bounded, never grant access, and are suppressed for sensitive/unavailable content; private, inactive and blocked tagged accounts are omitted. Tag removal is available to the post owner or tagged user for visible posts. Upload receipts are tied to the staged file and automatically removed with it. Direct upload retries reuse an immutable attempt key and SHA-256 content digest; conflicting bytes or account are rejected. Previous V15 code may run disabled on the new schema. No production migration.

V17 adds two tables for normalized photo tag positions, approval state and account tag policy. Existing tags are grandfathered as approved, with centered fallback positions. New tags respect auto/approval/disabled policy, and tagged profiles remain subject to current post and account visibility. Pending tags are disclosed only to their recipient via an authorized inbox. No existing columns changed. Apply disabled migration and rollback rehearsal first; no production deployment.

Nested comment rollout: `mv_nested_comments` defaults to off. Do not set it to 1 until this exact bundle passes staging security and browser gates. If any depth-two or depth-three comments exist, disabling creation does not remove them. Keep Posts disabled during rollback; no older reader may be enabled until all deep rows (including private voice and notification relations) are safely removed or migrated under an independently verified maintenance plan. Prefer forward fixes. No production setting changed.

Step 5.5 release decision: do not deploy the current main while CI is red or unavailable. All new runtime JS/CSS and index assets must be deployed together only after verified staging acceptance. Physical device records and CI artifact evidence are mandatory; synthetic viewport and gesture tests are not physical iOS/Android verification. No production access or configuration change performed.

Deleted-user operator workflow (staging first): with the existing approved account removal process complete, exact database and private CLI path set, run `MV_APP_DIR=/absolute/webroot MV_EXPECT_DB=approved_db php /absolute/private/tools/posts-deleted-user.php --preview-deleted-user USER_ID`. Verify counts, backup/restore and identity. Freeze all application/worker/database writes and prevent account-ID reuse, then explicitly acknowledge via `MV_ACCOUNT_WRITES_FROZEN=YES` alongside the same environment and `--confirm-deleted-user USER_ID`. The flag is an operator assertion, not a lock or automatic freeze. Keep audit logs according to approved retention policy. Re-run preview and verify affected records, other accounts and pending GC. Never apply to an existing account. This is Posts-only, not legacy account deletion. Do not run against production while release blocked.

Anti-abuse staging flag: `mv_spam_guard` in settings defaults off. Enable only in disposable/staging DB after baseline acceptance and test legitimate retries; set to `0` to disable the new heuristic without removing existing rate limits. No new migration. Signup creation limit is shared by explicit and implicit account creation regardless of flag. Avoid treating duplicate-content signals as evidence of wrongdoing.

Story archive v10 is additive legacy migration, separate from Posts V17. Keep `mv_story_archive` feature flag off until disposable migration rehearsal and actual device tests pass. Existing expired content already deleted cannot be recovered. Archive retention markers must be respected by any rollback version of Story cleanup; do not revert cleanup to the old unconditional expiry deletion while retained stories exist. Verify private story upload directory deny rules, disk budget, backups, archive expiration and explicit deletion before enabling. No production changes performed.

Legacy v11 Story cleanup: retain `mv_story_gc` across forward recovery and backups. Queue is populated transactionally by current deletion code and processed in bounded tray maintenance; no production cron added. Aged queue entries need operator review for permissions/symlinks/storage outage; do not manually unlink referenced media or drop receipts. Staging must test real unlink failure/recovery and low-traffic retention; do not roll back to cleanup code that ignores archive retention.

Story auto-archive (6.7c.1): `mv_story_archive=1` enables the archive UI; each account must explicitly opt in. Existing 90-day/100-story policy remains. Test global disable, cap, opt-out, cross-account switch and retained media before enabling in staging. No new schema or production configuration change. Public Highlights remain unimplemented.

Legacy v12 highlights: keep both `mv_story_hl` and `mv_story_archive` disabled until staging approval. Preserve both collection tables and archive/GC receipts in backup and restore. Test profile privacy, blocks, expiry, archive removal, stale versions and private source denial before enabling. Highlight visibility ends with the archive receipt; no extension of retention. Rollback to older cleanup code is not safe while saved archives exist. No production configuration changed.

Highlight viewer update 6.7c.3a: staging must verify per-slide reauthorization and uploaded music privacy, actual playback and buffering on iOS/Android, sound activation, reduced motion, pause on background and gesture cancellation. Catalog content must already be licensed and present. No new schema or feature flags; keep highlight flags disabled pending acceptance.

Legacy v13 highlight customization: back up the cover BLOB table along with collections and memberships. Custom covers are bounded re-encoded JPEGs stored in DB, not uploaded directly to public_html. Verify GD, request limits, private media headers, storage quotas, cover reset/deletion and full order conflict behavior in staging before enabling highlights. No production migration or deployment.

Story optimization 6.7c.4a: validate playback recovery on throttled mobile connections, offline/online and background transitions, and archive month/caption filters. No private persistent cache, no schema change. Continue to keep feature flags disabled until CI and staging acceptance.

Legacy v14 Story publish recovery: keep receipts in DB backup/restore and deploy matching index/API/helper atomically. Device clock must be within allowed timestamp window. Verify lost response and concurrent same-attempt upload, layout/mention atomicity, progress, account switching and retained receipt after Story deletion on disposable staging. No production deployment.

Story draft recovery: test opt-in save/restart, pending same-attempt recovery, concurrent tabs, quota failures, logout/account switching, and discard on iOS/Android. Local IndexedDB is not encrypted, sync is device-only, and users should not opt in on shared browsers. No production configuration change or schema migration.

Legacy v15 resumable transport: leave `mv_story_up` absent/0 in production. Staging only; database chunks are private and capped but can increase DB/binlog/backup size. Verify MySQL packet limits, resource budgets and expired/cancel cascade. Do not treat transport completion as publication; whole-file verification and normal media validation integration required. No production deployment.

Resumable assembly 6.7c.4b.3b.1: requires private PHP temp directory outside document root, enough disk for assembled media and GD/image limits. Keep `mv_story_up` off until actual finalization, duplicate receipt, concurrent cancel, MIME rejection and cleanup tests pass. Frontend still uses legacy multipart. No new migration beyond v15.

Client resumable integration: enable `mv_story_up` only in disposable staging after matching API and UI release. Verify 45 MB video on low-memory Android, WebCrypto availability over HTTPS, network/timeout retry and original attempt recovery, cancellation before publication, and final receipt after lost response. Do not enable production pending CI. No new schema.

Story interaction 6.7c.5a: verify private/blocked mention identity suppression and sticker navigation on both active Stories and Highlights; manual multi-finger handoff, pointer cancellation, extra finger promotion and touch interaction on actual devices. No schema change; keep gated features disabled pending verification.

Active Story lifecycle 6.7c.5b.1: staging verify fresh slide authorization, foreground revalidation, current view/like polling, deleted/blocked/private access, route/auth cleanup and slow networks. Polling is not push-based realtime. No schema change.

Story maintenance 6.7c.5b.2: keep `tools/story-maintenance.php` outside public_html, set MV_APP_DIR and exact MV_EXPECT_DB. Rehearse `--run-cleanup 1` on disposable DB, and `--deleted-preview USER_ID` before `--deleted-apply USER_ID --confirm-frozen-deleted-account`; repeat explicitly until complete then run queued GC. Never apply to an existing account or recycle user IDs. Back up before approved production operations. No cron installed. Separate Posts and other legacy data cleanup still required.

Release audit 6.7c.6a: `posts-release.php --check` and `--migrate` now require legacy v3–v15 markers and Story schema/index/cascade readiness. `--preflight` still checks legacy base only. Disable resumable Story uploads, freeze writes, bootstrap additive legacy migration in isolated staging before Posts CLI migration, then run read-only check; CLI does not run legacy migration itself. Do not deploy until CI/staging passes.

Security audit 6.7c.6b.1: verify account-bound active media URLs and legacy direct URL compatibility, cross-account mismatch, private/blocked music trend exclusion, self-like denial, desired-state retry and concurrent Story deletion/view. No schema change. CI remains release blocker.

Story upload hardening 6.7c.6b.2a: staging must verify real nonfragmented iPhone MOV/MP4, Android MP4, M4A, malformed containers, overlength video and older supported formats. Structural metadata checks are not codec decoding or malware scanning; fragmented movies rejected. WebM and non-BMFF audio deep inspection pending. No schema change; do not deploy while CI red.

Audio hardening 6.7c.6b.2b.1: staging test real PCM/float WAV (including extensible), ADTS AAC with/without ID3, truncated/invalid frames, and supported MIME variants via direct and resumable paths. Compressed WAV and non-ADTS AAC are not supported by the new validator; MP3/Ogg/WebM structural checks still pending. Do not deploy until CI and real-format acceptance.

Audio security 6.7c.6b.2b.2: verify real MPEG Layer III CBR/VBR, ID3 tags, Opus and Vorbis Ogg files, malformed frame/page/CRC errors and both upload transports in staging. No full codec decoding; unsupported uncommon formats may fail. WebM structural validation remains pending. No schema change; keep production unchanged until CI passes.

WebM hardening 6.7c.6b.2b.3: rehearse real browser-recorded WebM VP8/VP9/AV1, audio tracks, duration-less captures, malformed data, and direct/resumable uploads. Unknown-size clusters and laced video blocks are not supported. Structural checks do not substitute for decoder validation; keep production unchanged until CI and staging pass.

Bug-fix release: transfer API, legacy helper and index together. Attempt-key Close Friends publication requires current confirmation; old clients refresh before retry. Preserve installed music/tracks.json and licensed music files (repository catalog empty); do not overwrite with empty catalog. Staging must test same-account re-login draft recovery, explicit logout cleanup, changed Close Friends retry and low-network Highlight playback. No migration.

Active Story stability fix: deploy matching index only as part of the approved bundle; staging check sheet/reply/hold/background pause and resumed media, slow or failed video, rapid slide navigation and delayed like/poll responses. No schema change; CI remains a release gate.

Upload recovery phase 3: verify direct-upload post_max_size/upload_max_filesize behavior and HTML proxy 413/429 responses, chunk request cap, expired reservation reclaim and owner isolation in staging. No schema change. Do not deploy while CI remains failed.

Stability 4a: staging test account switch while queued or compressing images, logout/login while sync pending, rapid retry taps, route changes and slow sync. Direct-message network ambiguity and group/voice flows remain separate acceptance work. No schema change; no production deployment.

Stability 4b: test delayed notification list/sync responses during mark-read, failed acknowledgement, overlapping mark-read operations, account switch and background/foreground Alerts. No migration or deployment; complete browser verification still required.

Stability 5a requires additive legacy V16 (two nullable message columns and unique sender/client_key index). Back up database, freeze writes, assess index build time/storage and rehearse authenticated bootstrap on isolated staging before release check. Older clients without attempt keys continue to work; only updated queued text/GIF/effect sends use retry keys. No automatic production migration performed; do not deploy while CI red.

Stability 5a.1: corrected CI-only V16 fixture initialization; no new production files or migration beyond existing V16. Repeat the disposable database smoke suite before adding photo/voice retry behavior. CI logs remain unavailable.

## Reels V2 Phase 0 — read-only hosting capability report

Install `tools/reel-capabilities.php` alongside the existing CLI tools **outside every public document root**. Use the approved staging application path and exact expected DB name; it loads the existing protected config, never writes settings or runs migrations, and queries the database inside a read-only transaction that is rolled back. It prints only allowlisted capability values (no DB name, username, password, configured executable path, or exception details). No cron is required for this one-off report.

    /usr/bin/env MV_APP_DIR=/absolute/staging/public_html MV_EXPECT_DB=approved_db /usr/bin/php /absolute/private/tools/reel-capabilities.php
    /usr/bin/env MV_APP_DIR=/absolute/staging/public_html MV_EXPECT_DB=approved_db /usr/bin/php /absolute/private/tools/reel-capabilities.php --json

Use `--local-only --json` without config or a database for PHP CLI/extension/limit/PATH inspection. A local-only report has null tier and DB flags. Full report distinguishes executables on PATH from configured absolute executable files. Effective Tier B requires the actual configured renderer predicate plus executable files; otherwise use Tier A. A binary check is not a transcoding or codec smoke test. Even with Tier B capability, Reels, variants, captions and ASR remain separately gated by current configuration and DB flags. A nonzero exit is an incomplete or failed report; do not interpret null as false. Report the actual CLI environment and confirm web-SAPI PHP limits, process restrictions and executable access independently. Do not expose this tool as a web endpoint. If SSH is unavailable, an approved operator can run it once with a private CLI cron job and then remove that job, keeping output protected.

### Reels V2 staged feed fallback (Phase 1.3)
`mv_reel_feed_widen` defaults off. After staging checks, enable it alongside the existing Posts/Reels flags. Updated clients pass `stage` and a server-issued frozen `anchor` to existing `p_reels_recent`; old clients continue to use the unchanged legacy endpoint. Disjoint 0–7, 7–14, 14–30 and older bands exclude meaningful watches in the current generation; aged high-completion watches appear in a labeled rewatch pool. The existing reactions table has no like timestamp, so likes alone cannot establish three-day age yet. The end card offers Explore, Create and Reset; recent/low-completion watches are intentionally not forced back into the feed. Disable the setting to roll back the staged feed, refresh clients to reload config. No migration or private media change.

### Posts V18 — Reel metadata (Phase 1.4)
V18 adds `mv_post_reel_meta` with a post-ID primary key and cascading deletion, using the existing cumulative migration tool. Back up first, disable Posts and quiesce writes, install matching V18 runtime/schema and private tools, then run `posts-release.php --migrate` and `--check` on staging. Do not deploy until migration and rollback rehearsal pass. `mv_reel_meta_enabled` defaults OFF; when enabled, new single-video posts record metadata at publication; feed cards include only authorized metadata and available renditions. Existing direct and chunked upload paths converge on publication. Unknown/unsupported MP4 headers leave metadata absent and use the existing source API. Track-header dimensions are display header dimensions, not a rotation-normalized decode. Run private `tools/reel-backfill-meta.php 0` with verified MV_APP_DIR and MV_EXPECT_DB; repeat using returned next_after until done, checkpoint after each successful batch. Skipped/invalid files retain the existing source flow. No FFmpeg requirement. First unbuffered request may use feed metadata and strict account-bound Reel media authorization; buffered revisits still revalidate. Disable flag and reload client to roll back this optimization; retain additive table and markers. Production remains unchanged.

### Reels watch retry queue (Phase 1.5)
No new migration or cron. Existing Reels flag controls watch collection. Client coalesces cumulative samples, sends account-bound keepalive requests and retries transient errors using Retry-After. Pending checkpoints are tab/account-local and expire after 30 minutes; explicit logout and recommendation reset discard obsolete events. Server retains elapsed-time, per-post and daily caps. Browser suspension or storage failure can still prevent delivery; not an offline analytics guarantee. Verify 429 recovery and account isolation in staging before release.

### Reel direct links (Phase 1.8)
Install matching api.php, posts.php, posts.js, posts.css and index.html only as part of validated V18 release. Existing Reels flag controls authorized deep links. Generic Reel chat references remain stored as text and older clients may show their raw token until upgraded. No new database schema. Verify direct/group delivery, denied private/blocked/hidden links, browser history restoration and old post shares on staging before enabling. No production changes.

### Posts V19 — Reel QoE (Phase 2.9)
Back up and rehearse cumulative migration before installing matching runtime/schema. Keep `mv_reel_qoe_enabled` off until staging checks pass. Aggregate-only UTC daily table; rollback by disabling flag and restoring prior matched runtime, leaving additive table intact. Existing CLI maintenance supports `--reel-qoe 7` with explicit database target. No production changes.

Phase 2.10 legacy settings compatibility: use `mv_reel_cache_on`, `mv_reel_cache_ttl`, and `mv_reel_faststart`; all fit VARCHAR(20). Keep disabled until staging passes. Do not widen settings or enable live acceleration.

Phase 3.1: optional `mv_reel_tabs_on=1` enables public For You/Following/Friends tabs after staging. Set to 0 for rollback; no new migration.

Phase 3.2: keep `mv_reel_sources_on=0` until staging/CI acceptance. Requires existing tabs flag; evergreen also requires existing widening flag. Roll back by disabling the source flag. No migration.

Posts V20: additive `mv_post_reel_events`. Keep `mv_reel_events_on=0`, disable Posts and rehearse migration/rollback before enabling on staging. Matching V20 maintenance required; 60-day event expiry via existing bounded cleanup. Existing watch retention remains 30 days. No production migration or cron changes.

V20 follow-up: use matching JS 116, migration rehearsal and release tools. Keep event collection disabled until CI and staging pass; no additional migration or production setting changes.

Posts V21: additive `mv_post_reel_stats` and `mv_post_reel_stat_watches`; disable Posts and rehearse migration and rollback with matching tools and schema. Keep `mv_reel_stats_on=0` until staging acceptance. Stats depend on event flag and are prospective cumulative anonymous counters; no backfill, no cron changes. No production deployment.

Phase 3.5: keep `mv_reel_rank_on=0` until staging acceptance; prerequisites are tabs, sources, events and stats. Optional settings key `mv_reel_ranker_v2` holds validated versioned JSON weights (see p_reel_ranker_config). Change version when changing weights. Disable rank flag for rollback; existing schema V21 unchanged, old frozen sessions expire naturally. No production setting or deployment change.

Phase 3.6 optional rollout: `mv_reel_session_on=0` by default, enable only after CI/staging validation with ranker prerequisites. Eight-item adaptive page boundaries stored in existing discovery JSON; no migration. Rollback by disabling flag; existing adaptive sessions retain frozen page boundaries until expiry. No deployment performed.

Phase 3.7 exploration pilot: `mv_reel_explore_on=0` by default; enable only after prerequisite flags, CI and staging verification. No migration or deployment. Disable flag to stop new reserved exploration allocations; existing frozen pages remain replayable under visibility gates.

Phase 3.8: `mv_reel_diverse_on=0` by default. Enable only with adaptive ranker and validated CI/staging. No migration; frozen discovery JSON stores internal per-item diversity metadata until normal expiry. Disable flag for rollback. No deployment.

Phase 3.9: `mv_reel_controls_on=0` default, requires Ranker V2; bounded per-user `mra:` preferences in settings. No migration. Enable after CI and staging; rollback by disabling flag, preserve data. JS 119; no deployment.

Phase 3.10 tooling: `tools/reel-ranker-eval.php` is CLI-only, requires explicit disposable `mayuric_ci` DSN and confirmation; use sanitized snapshots, not production. Tests/tools are not runtime upload files. No new schema or JS revision. Run CI before any feature enablement.

Phase 3.11 pass 1: JS 121 cache bump; no schema migration. Keep recommendation feature flags off until full green CI and staging/physical-device acceptance. No deployment.

Phase 3.11 pass 2: JS 122; sampled recent-event trending and audio/sound observation wiring. Earlier benchmark passed on JS 121 commit, rerun full CI against this head. Do not enable flags or deploy before staging acceptance.

Phase 3.11 pass 3: upload inventory includes api.php if eventually approved; JS 123, V21 unchanged. Keep flags off until full CI and staging/physical iOS acceptance. No deployment.

Phase 4.1: JS 124 and CSS 69 cache bumps, matching posts.php payload. No migration. Run full CI before upload; Phase 3 final release blockers remain open. No deployment.

Phase 4.2: matching posts.js V125, posts.css V70 and index.html cache refs; no migration or production deployment. Validate comments playback, keyboard and reading position on real iOS/Android before release.

Phase 4.3: JS 126 and matching index.html, posts.php. No schema migration. Verify private/public Reel share/story transitions, chat and real-device native sharing before upload. No deployment.

Phase 4.4: JS 127 and matching index.html only runtime changes; schema and CSS unchanged. Validate save long-press and offline replay on devices; outstanding WebKit clock failure blocks release. No deployment.

Phase 4.5: posts.js V128, posts.css V71 and matching index.html. No migration. Verify creator permission changes, draft reference and device navigation; outstanding WebKit playback release blocker. No deployment.

Phase 4.6: posts.js V129, posts.css V72, index.html and posts.php (collection SQL alias). No migration. Verify collaborator visibility, caption controls and collection picker across browser CI; unresolved WebKit release blockers. No deployment.

Phase 4.7: posts.js V130, posts.css V73 and matching index.html. No schema changes. Verify creator mute/block, caption track behavior and all browser tests before upload; WebKit playback and Firefox Remix remain unverified. No deployment.

Phase 4.8: add r.php to public_html alongside index.html and posts.php. In existing private config.php set MV_PUBLIC_BASE_URL to the exact HTTPS public app base including subdirectory if applicable, e.g. https://app.example.com/ (do not overwrite credentials); without it preview images are omitted and canonical metadata is relative. No database migration; JS V131, CSS V73, V21. Validate anonymous previews, revocation, actual WhatsApp crawler behavior and full CI in staging. Public poster access is intentionally limited to public eligible Reels, and third-party caches may retain previously fetched previews. No deployment.

Phase 4.8 follow-up: release-inventory.sh explicitly requires and allowlists r.php, with unchanged refusal of unclassified files. Runtime changes r.php, posts.js V132, index.html; full reviewed bundle still recommended. Verify actual public base config and fresh CI before deploying. No deployment.

Phase 4.9: update api.php, posts.js V133, index.html and sw.js V16 together. No migration or new notification type. Test real browser notification clicks, account switches and revocation in staging; do not deploy until full CI passes.

Phase 4.9 follow-up: posts.php, posts.js V134 and matching index.html also changed. Existing transaction retry preserves committed side-effect order. No schema change. Pending browser verification; no deployment.

Phase 4.10: acceptance audit and additional independent browser regression tests only. No runtime version or schema change. Do not deploy until full CI and staging device checks pass.

Phase 5.1: runtime posts.js V135, posts.css V74 and matching index.html. No schema change. Existing Tier B editor retained; Phase 5.2–5.4 capture/export/editing upgrades not included. Verify full browser CI, route and drafts on real devices before deployment. No deployment.

Phase 5.2: posts.js V136, posts.css V75, index.html. No migration. Camera capture uses local raw drafts; browser encoding remains Phase 5.3. Verify CI and physical camera permissions, front/rear and microphone behavior in staging before deployment. No deployment.

Phase 5.2 follow-up: posts.js V137 and index.html; no schema changes. Browser CI, native device capture and Phase 5.3 export remain outstanding. No deployment.

Phase 5.3: posts.js V138 and index.html; no dependency or schema change. Verify actual AVC/AAC output, server parser, Tier B regression, unsupported codec fallback and cancellation before deployment.

Phase 5.3 follow-up: posts.js V139 and index.html; additional regression tests require passing CI. No deployment.

Phase 5.3 verification follow-up: posts.js V140, index.html. No schema change. Verify new CI and real devices before deployment.

Phase 5.4 incremental local editor: posts.js V141, posts.css V76, index.html. No schema changes. CI and physical device acceptance pending; no deployment.

Phase 5.4 follow-up: posts.js V142, posts.css V77, index.html. No migration; CI and physical device verification pending.

Phase 5.4 verification: posts.js V143 and index.html, CSS V77 unchanged; no migration or deployment.

Phase 5.4 verification follow-up: posts.js V144 and index.html; no schema change or added dependencies. Verify new CI, edited output and real devices before deploying.

Phase 5.5: posts.js V145 and index.html. No schema change or new dependency. Verify caption suggestions, tag persistence, public/private guards, cover, remix and supported post-publish collaboration workflow before deploying.

Phase 5.5 lifecycle follow-up: posts.js V146 and index.html; no schema changes or deployment.

Phase 5.6: posts.js V147 and index.html; existing PHP upload/draft APIs and schema unchanged. Verify interrupted multi-chunk upload, cloud checkpoint, own-profile pending card, cancellation and receipt replay before deploying.

Phase 5.7: optional private CLI `php tools/reel-variants.php --check-capabilities` with approved MV_APP_DIR/MV_EXPECT_DB; reports real synthetic AVC/AAC encode and faststart, drawtext availability and ASR configured state (not model health). Nonzero exit means failed encode capability. Batch deadline now shared by rendition jobs. Updated posts.php, private CLI and ASR adapter; no automatic cron installation or deployment. Keep FFmpeg/ASR flags disabled until isolated host acceptance.

Phase 5.8: posts.js V148 and index.html, additional tests and real-device checklist in RELEASE-ACCEPTANCE.md. No schema change, new dependency or deployment. New CI and device gates pending.

Phase 6.1: additive V22 mv_post_audio table; deploy only as matched reviewed bundle after backup and V22 migration rehearsal using private posts-release.php. Retain existing music catalogue and credentials. posts.php, posts-schema.sql, posts.js V149, index.html. No audio reuse media endpoint or licensed tracks added; no migration run on production and no deployment.

Phase 6.2: V23 additive audio-use and saved-audio tables. Matching posts.php, posts-schema.sql, posts.js V150, index.html, private release/maintenance tools. Rehearse V1–V23 migration and restore before deploying. No new external dependency, no licensed tracks, no deployment.

## Phase 9.5 — exact Hostinger release inventory and gates

Do not deploy during development. Generate the immutable manifest at the final reviewed green SHA: `bash tools/release-inventory.sh FULL_COMMIT_SHA`. Verify SHA256 on a staged candidate. Public runtime allowlist:
- Root: .htaccess, api.php, r.php, auth_security.php, chat_privacy.php, chat_schedule.php, db_retry.php, index.html, legacy_media.php, posts-schema.sql, posts.css, posts.js, posts.php, rate_limit.php, sw.js, manifest.json, icon-192.png, icon-512.png, apple-touch-icon.png.
- Preserve directory layout: uploads/posts/.htaccess (denial guard only; never replace uploads), gifs/catalog.json, gifs/{heart,laugh,party,sad,spark,yes}.gif, music/tracks.json (empty catalogue; never overwrite separately approved live licensed catalogue without review).
- Private operator directory outside every webroot: tools/posts-release.php, posts-maintenance.php, posts-deleted-user.php, reels-admin.php, reel-capabilities.php, reel-variants.php, reel-backfill-meta.php, reel-ranker-eval.php, reel-transcribe.py (optional isolated ASR), music-validate.php, story-maintenance.php, chat-schedule-worker.php, release-inventory.sh (requires Git checkout; run from reviewed repo). Preserve existing config.php, credentials, uploads, private media and sessions; do not upload tests, .git, .github, local fixtures or docs to public_html. Keep operator files protected. POST_PRIVATE_DIR and VOICE_PRIVATE_DIR real separate absolute dirs outside public_html, permission 0700.

Later approved staging/release: snapshot database and private files, rehearse restore on disposable copy, disable raw mv_posts_enabled and mv_reels_enabled (and resumable Story uploads), quiesce writers/cron, verify web-SAPI and TLS/denials, install matched candidate, run protected posts-release.php --preflight EXPECTED_DB ABSOLUTE_WEBROOT, --migrate EXPECTED_DB ABSOLUTE_WEBROOT --confirm-maintenance only after approved backup and maintenance, --check EXPECTED_DB ABSOLUTE_WEBROOT. V25 only; future marker rejected. Do not downgrade DDL. Inspect actual capability report with explicit MV_APP_DIR/MV_EXPECT_DB; Tier A direct validated standard MP4 plus capable browser export, Tier B requires isolated configured executables and separate real encode/ASR acceptance. Enable Posts then Reels in staging, verify rollout flags and physical-device checklist, release only with approval. On failure disable Reels/Posts and stop writes, restore reviewed compatible bundle; do not enable older code on newer schema or restore old DB over new writes. If restore needed, preserve incident snapshot and reconcile data first. No production command executed.

## Reels V25 release flags and rollout

Use the immutable runtime manifest from `bash tools/release-inventory.sh FULL_COMMIT_SHA`; older short file lists are insufficient. See RELEASE-HOSTINGER.md for public/private placement and DEVICE-ACCEPTANCE.md for manual gates. Preserve live config.php, uploads, private storage and any approved catalogue.

Database settings default OFF if missing: mv_posts_enabled, mv_reels_enabled, mv_reel_meta_enabled, mv_reel_faststart, mv_reel_cache_on, mv_reel_feed_widen, mv_reel_tabs_on, mv_reel_events_on, mv_reel_stats_on, mv_reel_sources_on, mv_reel_rank_on, mv_reel_session_on, mv_reel_explore_on, mv_reel_diverse_on, mv_reel_controls_on, mv_reel_qoe_enabled. Cache remains no-store unless explicitly enabled; mv_reel_cache_ttl defaults to 120 seconds only when opted in and is capped at 120. Revoked public media may persist in an already-authorized private browser cache until expiry. Rank weights use validated built-in heuristic defaults; mv_reel_ranker_v2 is optional validated JSON. Milestone notifications and original audio reuse are separate user preferences. Tier B constants default unconfigured.

Approved staging sequence: snapshot DB/media, disable raw Posts/Reels and Story resumable uploads, quiesce writes, install matched bundle, private posts-release.php --preflight, --migrate with explicit confirmation, --check. Enable Posts then Reels then meta/widen/tabs; events before stats, tabs before sources, stats and sources before ranker; session before Explore/diversity, controls after ranker. QoE and faststart separately; cache, renderer and offload only after host acceptance. Rollback: disable Reels/Posts, stop writes, restore compatible prior V25 runtime without schema downgrade; preserve incident snapshot and reconcile new data before any DB restore. No production deployment.

## Final gap closure (after CI 49437721865)

Baseline 4ec6b58: all six jobs passed, 256 browser passes/28 skips; actual Tier A/B capability checks and V25 rollback/forward recovery passed. Seven targeted axe surfaces passed on all four projects, plus prior pager/comments/keyboard. Warm P95 45ms, cold P95 115.6ms over 200 selections (8 fixtures), four videos/seven cards. No production deployment.

- All HTTP Posts mutations (p_* POST) require exact X-Posts-Account; missing, empty or stale header returns 409 after session auth. GET media/navigation remains compatible, no header substitutes for session authorization. Existing Posts client sends header; browser HTTP fixtures and rollback adapted. Legacy non-Posts actions retain optional consistency assertion, not a global auth change.
- No legacy user deletion route or DELETE FROM users exists in runtime api.php. Do not add an unsafe partial account deletion. Private CLI now has --scan-deleted-users AFTER_ID (read-only) and --reconcile-deleted-users AFTER_ID (write-freeze + explicit database target required), at most 25 missing identities per page. Existing individual cleanup hook remains. This reconciles Posts after external deletion; full legacy account lifecycle, cross-service deletion and scheduling remain operator responsibilities. Candidate discovery covers direct user-linked rows/preferences, not a proof of every historical orphan or full anonymization.
- Extract pure Reel player geometry/input policy into reels.js (frozen API, loaded after posts.js), move late Reel CSS extensions into reels.css preserving cascade. Viewer fails visibly if module missing. Core stateful viewer/studio still share Posts closure: partial safe separation, not full original split. Runtime manifest, preflight, syntax and combined budgets updated. No schema migration, new dependencies or media assets.
- Explicit regression for follow/save announcements, prior all-screen targeted axe remains; contrast/full WCAG and physical assistive technology not certified.
- Fresh CI required; actual Hostinger, device, licensing and independent security QA remain release gates.

Public bundle now includes reels.js and reels.css alongside posts.js/css and index.html. Use immutable inventory; preserve existing private config and files. Update all matched assets together. Run orphan scan only on approved private CLI with MV_APP_DIR/MV_EXPECT_DB; apply only under maintenance write freeze and verified non-recycled IDs. No deployment performed.

Stateful component follow-up: matched public assets posts.js V176, reels.js V2, reels-studio.js V1 and index.html, plus posts.php. reels.css unchanged. New studio module is included in immutable inventory and preflight. Keep private tools private. No schema change; no deployment. Verify all CI and staging gates before uploading.

Viewer/timeline follow-up: matched public bundle posts.js V177, reels.js V2, reels-studio.js V2, reels-viewer.js V1, index.html and posts.php. Inventory and preflight include viewer module. No schema migration. Keep private CLI scripts private; no deployment until CI and staging gates pass.

Final acceptance follow-up: posts.js V178, reels-studio.js V3, index.html and api.php; other extracted module versions unchanged. Reel data export GET requires the exact X-Posts-Account header sent by the matched client. Upload matched immutable inventory only after all acceptance gates; no schema change or deployment.

## Exact runtime inventory — CI 49441488115

Successful static job 152191919163 generated the following SHA256 inventory for `aa405eb1880cc186282217509e79c2fac42dd254`. This follow-up edits only browser test and documentation; all 32 runtime blobs remain identical. Generate a fresh manifest with `bash tools/release-inventory.sh FULL_APPROVED_COMMIT_SHA` and compare before/after any approved staging transfer. Do not use this as deployment authorization.

```text
01f4c5a4fc35fa4aaa84c1173e6d8444d79221f4431024571c57734fe3acd33d  .htaccess
742bbad40a47a55d43d9b92ecbf83db4445d85c73dbdfbba4b42ea9e0c65acaa  api.php
5c6db6486f133a3e0a093600f1bc4164d3a97d6cee365022e2e4eaa0f4020d73  apple-touch-icon.png
7208aace5d84fc631824c063a9483a3def1bd449549365726972b20f06f04fe8  auth_security.php
bdab8dc9605fd9b1a9fc34275055b1639dc1f641071f62f3210bd1bdc07d390a  chat_privacy.php
1d33b032762393391afb1ff4313b3ad9ebfdfd474621dc25f5718d431e51ba29  chat_schedule.php
0543af79f6cb119c29b1816d296c8e064f8e5ea3ef407ff23366b3e6bbee4493  db_retry.php
2b25177ea87aba8762f96d8cff0eda58c5c11dfd02bb7f7bc6dd646ad4479004  gifs/catalog.json
35bda6d0301112baa6b0be8b138bea5d3eb78a2340c81712deabffeb8a4063e0  gifs/heart.gif
333e2efdd437b25a235204d120800b6a76262ac367d48d9db04cc9a3a46d63eb  gifs/laugh.gif
2a56352c32aa2a518a8ff881bbfd56a80c342c0f74e246c52697ae4ed793c562  gifs/party.gif
559fec84dae43e3d803c9308d63717c37b5107ece8f3512e4e47114894b45c53  gifs/sad.gif
21a1ec65b3b2f7580d9feb4e101b31468d0851e82a5135056ef1982670414125  gifs/spark.gif
7e89e7f44d9847310570606e3ea1bdc996fdb941fa28abd642e815db9252db0b  gifs/yes.gif
5a52a61ad131063dbed4631295682404df68ae44fdb06a24d5a62eea9291ab42  icon-192.png
c2e929ffb253eeb0ae1a045f75105ffcd26ea51230267ae42db0c975167756ea  icon-512.png
409a0896decf0f0d3b6978741ff53a8dff7931d452c387101139e7b08c4ed6d1  index.html
fa6466fdb5ce86823abe65580078eb1bed60245180e2ef4ec0053c52ea783038  legacy_media.php
aeac0b5bbe0cd015b3857adc65da262da66ab23188a6fa214f37e6432f254565  manifest.json
37517e5f3dc66819f61f5a7bb8ace1921282415f10551d2defa5c3eb0985b570  music/tracks.json
2ef5c6e0c43a7a97e09c88491e0891eadc0610c0556f97691f95fb0deeda197d  posts-schema.sql
6b4b78943c6ba38b7928bc179272138d6275cb1a521c6268116399397e9f4ff2  posts.css
f2ed7f6e1189cd483ec26ed8ea7e18b89fbcb4f371f047229ed372943c19d353  posts.js
8c533782298180b44b9eaafaefd935e55167fc05e02745219c9fba79aef39f88  posts.php
54c1d129f2e68e5e58ce14f2adf3915f595e35eecb214359c91fd8d393952cf4  r.php
d4a552b2d6f5118add8748b7d299aacad9675308e2aa06bd9af5f64903e73226  rate_limit.php
0a7b58bdea5c5bf996f2c944bf1ef1e3ac4f9038b81afa71997b8c9f349a5bac  reels-studio.js
da225bc79b1f45a0088debf0808d419691de1d59976a6e28dfe821a2a5eaf7cf  reels-viewer.js
1e40afab002770c7ec153be829ca35a2433db5a6097bce1e279e20072c3b8274  reels.css
e48b100614be64f4128fa2202442873689e9664e4995d1e3e01e10a0d5504653  reels.js
3d42ae1c4462b4265e5c1b4b465e0f468122fccbc3c262ec0664afd871be5a1a  sw.js
dbdf47f62a27badc00789cd9369768de4d210117e6b04d534677154701c19435  uploads/posts/.htaccess
```

Keep the existing config.php and uploads/private storage; SQL direct HTTP access must be denied. CLI scripts stay in protected non-webroot operator directory, as enumerated above; no tests, docs, CI, Git, backups or secrets in public_html. Release HOLD, no production deployment.
