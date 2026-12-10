# Mayuric final acceptance matrix and release inventory

Source baseline: user's Mayuric Posts Module Master Prompt (sections 5–16). Status below is a source review plus documented CI coverage, not certification that every requirement is complete. MUST means required; a partial MUST is a release blocker unless the user explicitly accepts a revised scope. No merge/deploy.

## 1. Requirement traceability

| Original requirement | Current implementation / evidence | Remaining acceptance or gap |
|---|---|---|
| 6A composer | posts.js composer/details, canvas editor, image/video gallery, poll, crop/filter, draft, optimistic pending card; posts.php p_up/p_create/chunks; browser recovery tests | MUST: styled text backgrounds, full per-file retry/backoff and multi-slide failure/long backgrounding, session expiry/resume, physical camera and keyboard behavior not fully demonstrated |
| 6B media | GD MIME/dimension/memory guard, EXIF, variants, MP4 mvhd validation, gated media/ranges, GC queue; smoke/HTTP cases | MUST: no stored tiny LQIP; real MP4/HEIC/EXIF/panorama/10MB+ and codec tests pending; no transcoding guarantee |
| 6C feed | SQL visibility, following/For You/close feed, keyset, windowing, pull refresh, anchor restoration, polling and empty states; benchmark | MUST: exact restored multi-page history and unseen divider/actual cold-start suggestions not complete; no 5k-follow/100k-post acceptance |
| 6D card/viewer | responsive split viewer, swipe, sensitive reveal, carousel, alt, single video, reaction/menu; browser viewport tests | MUST: mutual-liker summary and comment previews, sticky media preference/real autoplay and haptic behavior need complete parity testing |
| 6E engagement | reactions/save/poll, threaded comments with top/newest, mentions/GIF, shares, story cards, view dedup, collections; offline desired-state queue for reactions/saves | MUST: all interactions offline/optimistic not implemented; comment collapse/creator replied badges and broader retry coverage incomplete; chat share retry semantics not fully idempotent |
| 6F profiles | 3-col grid, private gate, own saved/management, pin/reorder | SHOULD: dedicated Tagged and Repost/Remix tabs missing; grid and counts on all private-profile routes need device acceptance |
| 6G discovery | search/explore/tag and Unicode suggestions, deterministic ranked candidate snapshots | SHOULD: top/recent tag modes, cached trending and caption search not complete; Unicode normalization optional intl |
| 6H notifications | current visibility/actor gates, per-post reaction grouping in loaded list, mention/comment/quote/collab and push-safe routes | MUST: full aggregation beyond loaded results, comment deep links and all requested event types not implemented; actual push not verified; per-type preferences SHOULD |
| 6I creator | edit caption/settings/music, counts, public-only consent quotes and coauthors, reorder | SHOULD: media alt editing, audience insights split/charts, broader attribution and quote removal UX incomplete |
| 6J safety | privacy, block, mute/hide, report post/comment, moderator queue/audit, hidden words, rate limits, scheduled GC and deleted-user operator utility | MUST: account reporting and automatic account lifecycle cascade incomplete; auto-hide threshold intentionally not implemented (brigading risk; explicit moderator quarantine instead); duplicate-caption/new-account heuristic coverage incomplete |
| 6K differentiators | vibe text, licensed local music reference, quotes, expiration, memories/prompts, voice comments, wellbeing, suggestions, selected keyboard shortcuts | SHOULD: vibe filter, photo dump/per-slide captions, full music playback/edit parity and all shortcuts incomplete. Empty licensed music catalog blocks real song acceptance. DELIGHT: richer algorithm controls, memories/hashtag personalization optional |
| 7 UI and accessibility | responsive CSS, selected axe rules, keyboard carousel, reduced motion and browser viewport coverage | MUST: WCAG contrast/screen reader/full focus and touch paths, light/dark visual review, physical iOS keyboard, 60fps and layout shift acceptance pending |
| 8–12 data/API/security/performance | V13 schema, actual dispatcher, privacy and auth guards, moderation, retries, rate limits, measured synthetic 3k post benchmark, migration rehearsal | MUST: 100k posts/10k users p95, 1M EXPLAIN/no filesort, 500-post scroll stability, real 4G first paint not established. No comprehensive independent penetration test. Some legacy GETs perform maintenance/presence side effects; no global no-write-GET certification |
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
- [ ] Run release preflight, manual V13 migration, installed-schema checks with Posts disabled. Test wrong database refusal and no schema drift.
- [ ] TLS with valid certificate, canonical host, no redirect loop, Secure/HttpOnly/SameSite, CSP/HSTS/nosniff/CORP and no-store on actual Hostinger. Verify denial of raw private paths and old Story gated URL, authenticated 206/416, proxy/CDN cache exclusions.
- [ ] Disable Posts; verify login, account switches, profile/search, follows, chat/group/Story/push/calls (real media), notifications and PWA update. No Posts reads/writes or old shared-media leaks.
- [ ] Enable only on staging; A/B/C/D private/follower/close-friend/block, all post forms and actions, media revocation, moderation, scheduled/expired/restored posts, lost acknowledgements, account isolation, draft and offline retry.
- [ ] Test Android Chrome/PWA, iPhone Safari/PWA, desktop Chrome/Firefox/Safari, light/dark, reduced motion, keyboard/screen reader, slow 3G/4G, offline/reconnect, rotation, virtual keyboard, low-memory/storage pressure. Test camera/mic, large MP4/voice codecs, true WebRTC calls, push delivery and install/update.
- [ ] Load realistic 100k posts/10k users and 5k follows, 1k comments/100 replies, concurrent writes and cleanup; capture p95/EXPLAIN, payload, first paint, scroll frames/memory, disk/DB capacity and queue metrics. Compare original budgets, not synthetic claims.
- [ ] Verify bounded maintenance on correct target, cleanup retries and orphan lifecycle. Test deletion and backup retention policy. Confirm no production cron is configured until approval.
- [ ] Rehearse disabled rollback with exact approved security-hardened bundle; verify legacy smoke, no private reads and no writes; forward recovery restores existing post/receipt/media. Do not enable older bundle with known fixed defects.
- [ ] Document all failures and sign-off from release operator/owner; keep PR draft if gates fail. Deployment is separate explicit approval.

## 5. Rollback acceptance

Pinned prior hardened code d866c33 is used only for disabled-state compatibility rehearsal on disposable Chromium fixture, with candidate V13 database and existing private bytes. Current fixes are absent in the prior version, so it must never be treated as safe enabled rollback. Candidate restore and re-enable in CI is forward recovery, not database downgrade. Verify actual prior and candidate asset files, flag transition, private media denial, legacy reads, and receipt/media preservation. Original main is not a security-compatible rollback floor. Production exact bundle, PHP opcache/atomic switch, drain and recovery of DB/files at realistic scale remain staging gates. See RELEASE-HOSTINGER.md for procedures.
