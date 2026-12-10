# Mayuric Posts V1 — staging candidate
## Status
This is a working-code candidate for review, **not a production-certified release**. The feature flag is disabled by default. The existing main branch and live Hostinger installation were not modified. No database credentials were accessed. No browser, PHP/MySQL, load or physical-device tests have been executed in this environment. JavaScript parse checks were run through the connector. Do not infer production readiness from a successful commit.
## Phase 0: repository audit
Base: 14c3da396203498954b6645bb2a37832ae5d3d15. The repository contains index.html, api.php, chat_privacy.php, sw.js, .htaccess, gifs/catalog.json, music/tracks.json, manifest and icons. There is no config.php, installer or full database schema in the repository. The music catalog is empty. The brief's architecture is consistent with the source, except the existing app already has recent mobile gesture and archive fixes; its media handling and some GETs have side effects. No wholesale refactor of legacy code is attempted.
Integration: renderNav adds create entry; route handles p/tag/explore after normal chat cleanup; drawHome preserves the existing story tray and detached feed; profile and searchList append the posts UI; bh/gbody/pv handle shared references; nrow and api.php notif/notifs/nunread integrate post events. posts.php follows chat_privacy.php's guarded module pattern. No CSP expansion or service worker cache changes. All post media is gated even when currently public: public static URLs would defeat retroactive privacy. Existing account removal is not implemented by the app; this module has opportunistic orphan-post cleanup but not a full account-deletion workflow.
Design input: Instagram's August 2025 repost/friends announcements and November 2026 India recommendations-controls update support user-controlled discovery; this release uses predictable chronological Following and a separate public Explore rather than opaque ranking. MDN autoplay guidance supports muted playsinline media. The rest of the supplied competitor table was treated as design inspiration, not independently verified feature-by-feature.
## Scope and acceptance status
| Requirement | Tier | Candidate scope |
|---|---|---|
| Composer | MUST | Photo/text/MP4/mixed 10-slide carousel, poll, gallery/camera, alt, reorder buttons, caption counter, mentions/hashtag suggestions, place, audience and settings; progress and retry retained while page lives |
| Media | MUST | MIME verification, image dimensions/pixel/memory caps, orientation, GD variants, outside-web-root private storage, MP4 movie-duration check and poster, byte ranges, staging TTL/quota |
| Feed | MUST | Own + accepted follows, SQL block/privacy/audience/mute/hide filters, keyset pagination, lazy images, observer pagination, new-post polling, empty-state Explore |
| Cards/viewer | MUST | Story ring for loaded tray users, carousel, reaction/save/comment/share, sensitive reveal, hash routes, muted single-video feed playback |
| Engagement | MUST | Six reactions, one-level comment threads, edit/delete/like/pin/report, poll vote, save, share links/direct/group, batched unique views |
| Profile | MUST | Three-column grid, pinned-first ordering, own saved, archive/deleted management |
| Alerts and push | MUST | Deduplicated author reaction/comment activity, mute/block filter, generic privacy-safe push and deep links |
| Safety | MUST | Current visibility gates, four audiences, close friends, report/hide/mute, hidden words, soft delete and cleanup |
| Discovery, insights, scheduled publishing, vibe | SHOULD | Basic public Explore, Unicode tags, numeric insights, scheduled publication, vibe text |
| Local drafts | SHOULD | Text/details persisted per account; media remains in memory in the current page |
| Full MUST parity | MUST | **Not complete**: media crop/filter editor, optimistic publishing card, robust persistent media drafts, backoff/cross-tab resume, full windowing/back restoration/pull refresh, advanced card summaries and viewer, comment top sort/GIF/creator badges/autocomplete, offline action queue, notification grouping/mention events, account deletion cascades and moderation threshold workflow remain outstanding. |
| Advanced SHOULD | SHOULD | Deferred: ranked For You, collections, music on posts, story sticker share, collab, remix/quote, draggable profile grid, richer insights, chunked upload and server drafts. |
| DELIGHT | DELIGHT | Deferred: memories, daily prompts, voice comments, algorithm controls, time reminders and full expiring-post UI. |
The remaining items are not represented as enabled buttons or fake APIs. Reports hide the reported post for the reporter; no automatic mass-report takedown is enabled without moderation review. All current UI functionality needs acceptance tests.
## File tree / exact deployment changes
- index.html — existing router/nav/home/profile/search/chat/alert hooks, deferred posts assets.
- api.php — guarded p_ dispatch, authorization of post chat tokens, notification filters and push mapping.
- posts.php — new module.
- posts-schema.sql — new idempotent migration, also usable in phpMyAdmin.
- posts.js — new frontend.
- posts.css — new styles.
- uploads/posts/.htaccess — deny direct access; actual post media is outside the document root.
- POSTS-DELIVERY.md — this guide (keep outside public_html).
- tests/posts-http.php, tests/posts-load.php — CLI-only tooling (keep outside public_html; load script uses a local copy of the app config).
sw.js, chat_privacy.php, root .htaccess, GIF/music folders and the existing config are unchanged. The PR diff is the exact mechanically applicable patch for existing files; new files are complete in this branch.
## API contract
All actions are authenticated through the existing session/remember cookie. Writes require POST with X-Req. JSON response errors use {error}; reads are GET except migration on first module initialization, which is an operational schema side effect. General write limit 180/min/account; specific limits below are additional. Reads are bounded but expensive-read rate limiting is not implemented; benchmark before release. Post IDs are 11-character random base62 keys. Comment IDs are authorized numeric IDs.
| Action | Method | Params | Response / authorization | Limits / idempotency |
|---|---|---|---|---|
| p_config | GET | none | enabled, effective limits; auth | first initialization |
| p_feed, p_explore, p_saved | GET | cursor | items,cursor,now; visibility SQL; saves own | 12/page |
| p_user | GET | u,cursor | visible profile posts, pinned first | 12/page |
| p_tag | GET | tag,cursor | public discovery | 12/page |
| p_feed_new | GET | since | new boolean; following SQL | lightweight |
| p_get | GET | pk | post card, current visibility | identical unavailable |
| p_preview | GET | keys CSV | authorized pk/username only | <=30 |
| p_media | GET | pk,pos,v | gated file; range 206/416 | no-store |
| p_up | POST multipart | media,poster for MP4 | token; owner only | 60/h, 100 MB stage quota |
| p_create | POST | client_key,caption,media[{token,alt}],audience,comments_mode,hide_likes,sensitive,place,vibe,poll,poll_days,publish_at | pk; claim own staged tokens | 20/h, 50/day; unique owner/client_key |
| p_edit | POST | pk,caption,settings | ok; owner | desired state |
| p_del,p_restore,p_purge | POST | pk | ok; owner; 30-day restore | state based; purge requires deleted |
| p_archive,p_pin | POST | pk,on | ok; owner; max 3 pins | desired state |
| p_manage | GET | mode,cursor | own archive/deleted/scheduled list | 12/page |
| p_react | POST | pk,emoji (0–6) | reaction,like_c | desired state; unique |
| p_save | POST | pk,on | saved | desired state; unique |
| p_cmt_list | GET | pk,parent,before | items,before; comment/block visibility | 20/page |
| p_cmt_add | POST | pk,parent,body,client_key | ok; comment policy | 30/min, unique attempt |
| p_cmt_edit,p_cmt_del | POST | pk,comment,body for edit | ok; owner/author rules | 15-min edit |
| p_cmt_like,p_cmt_pin | POST | pk,comment,on | ok; visibility, author for pin | desired state |
| p_poll_vote | POST | pk,pos | vote; current visibility/end date | one vote/account |
| p_view | POST | keys | ok; current visibility | <=20,30/min, unique |
| p_share | POST | pk,client_key | ok; visibility | unique attempt |
| p_report | POST | pk,comment?,reason | ok; visibility | 20/h, unique target |
| p_hide | POST | pk | ok; visibility | unique |
| p_mute,p_cf | POST | username,on | ok; target exists/not blocked | desired state |
| p_cf_list,p_prefs_get | GET | none | own settings | bounded |
| p_prefs | POST | hidden_words,quiet | ok; own settings | desired state |
| p_suggest | GET | q | people,tags | <=8 each |
| p_insights | GET | pk | counters; owner only | one |
Not exposed: p_collections, p_collab, p_draft_* (deferred). Direct/group sharing uses existing send/g_send with the guarded [[post:pk]] token.
## Security review (static, not penetration-tested)
1. Authorization: posts.php p_vis, p_available, p_owner, p_media, p_feed, p_preview; read/write checks are central. Comments enforce parent visibility and author/block checks. Still test concurrent privacy changes and blocked users' aggregate counters. Shared references carry no copied caption/media and reauthorize on open.
2. Injection: q() prepared PDO statements; dynamic SQL uses validated authenticated integer uid, fixed sort/table strings or bound placeholder lists. Test malformed types and cursor inputs.
3. XSS: posts.js node/textContent/linkify; validate post tokens, encode route text; reuse av/E for existing avatars. Legacy HTML renderers are outside this security review.
4. CSRF: existing X-Req header; new writes require POST. Existing lazy DDL and existing legacy GET side effects remain. Reads do not count views.
5. Upload: p_upload_file/p_image/p_mp4_duration/p_path; MIME, size/pixels/memory, re-encode, random names, outside document root and private no-store Range. MP4 duration metadata is not a full codec validation or transcoding pipeline. Verify PHP open_basedir, directory permissions and reverse-proxy range behavior.
6. Abuse: write limits, stage quota, daily/hourly creation caps, tag/mention/link caps; read throttling and richer spam detection remain open.
7. Privacy: audience changes apply to new API requests, public discovery restricted, counts hidden for other viewers, notifications generic. Existing client-rendered content may remain until refreshed; no claim of remote erasure of downloaded content. Reaction/comment aggregate counts may still include interactions of subsequently blocked accounts; verify before production.
8. Concurrency: user/post row locks, unique keys, transactions and atomic count updates. Run concurrent retry tests on actual MySQL. Deadlock retry is not implemented.
9. Error handling: API wrapper logs request ID + exception to PHP error log, returns friendly error, rolls back on exception; staged files kept on create failure for retry. Confirm host error log isn't publicly accessible. File cleanup after DB commit is best effort.
10. Headers: existing CSP unchanged. Upload folder denies all access; actual storage is outside web root. Verify via HTTP.
11. Lifecycle: soft delete, 30-day restore and opportunistic purge; expired stages and orphaned authored posts swept. Full account deletion cascade/reconciliation/export remain open.
## Performance review
Keyset feed uses (publish_at,id), owner grid index, unique owner-attempt and child composite keys; batch loads media, poll, reactions, saves and votes rather than per-post requests. Profile pin expression may cause filesort; following query can scan public timeline rows for sparse follow sets. No EXPLAIN or latency benchmark was executed; tests/posts-load.php prints candidate query plans on staging. Run at 5k and 100k posts, with varied follow sizes, before claiming p95 <150ms. Client uses IntersectionObserver, lazy image loading, content-visibility and one active feed video; real DOM windowing is not complete. Measure payloads, memory and frame rate. Upgrade path: precomputed feed_items(viewer_id,publish_at,post_id), current visibility rechecked at read; choose based on measured p95/rows examined, not user count alone.
## Deployment (staging only)
1. Backup database and public_html; use an isolated subdomain with a copied database and separate uploads/storage. Do not run tests on live users.
2. Confirm PHP 8, PDO MySQL, mbstring, fileinfo, GD, optional EXIF/WebP; intl improves hashtag normalization. Set upload_max_filesize=24M, post_max_size=32M, memory_limit=256M if allowed. Check the effective config response.
3. Create sibling directory mayuric-private/posts outside web root, owned/writable by PHP (0700 where supported). Optional config constant POST_PRIVATE_DIR points to an absolute private directory. Never configure it inside public_html.
4. Upload posts-schema.sql, posts.php, posts.js, posts.css and uploads/posts/.htaccess first. Then replace api.php and index.html together. Preserve config.php, uploads, chat_privacy.php, sw.js and existing database. Do not expose tests or docs through the web root.
5. Log in and GET api.php?a=p_config; migration creates only mv_post* tables and settings keys. If DDL permission absent, import posts-schema.sql manually, then INSERT IGNORE INTO settings(k,v) VALUES ('mv_posts_v1','1'),('mv_posts_enabled','0');
6. Enable **only on staging** with UPDATE settings SET v='1' WHERE k='mv_posts_enabled'; refresh the PWA. p_config should show enabled=true. Disable with UPDATE settings SET v='0' WHERE k='mv_posts_enabled'; refresh all clients. Existing post data and files stay intact. If rollback of code is needed restore prior index.html and api.php together; keep new tables/files for later recovery.
7. Run HTTP tests, syntax lint, query plans, two-account tests and full regression matrix. Do not merge the draft PR until all release blockers are cleared.
## QA matrix
Run all cases on iOS Safari/PWA, Android Chrome/PWA, desktop Chrome, Firefox, Safari, each light/dark; normal connection, throttled 3G, offline and reconnect. Record real results, not assumed passes.
- A creates text/poll/photo/MP4/mixed carousel. B follows A; C doesn't; D is blocked. Confirm own/B feed, C not Following, D no get/media/preview. Public C may open direct link. Change public→followers→close friends→only me; revoke follow/block and repeat. Verify same 404 for nonexistent/forbidden. Explore/hashtags must exclude private and sensitive.
- Repeat client_key and simultaneous likes/saves/votes in two tabs. Cancel/retry upload, lose create response, session expiry, fake MIME, oversized image, HEIC, rotated JPEG, corrupt MP4, Range bytes=0-9. Check no duplicates and stage quota.
- Comments reply, edit expiry, delete parent, pin, hidden words, block mid-thread, reports. Pin fourth post fails. Archive/delete/restore/purge, scheduled visibility. Check notifications muted/blocked, no caption in push, deep link and shared post unavailable after privacy change.
- Test keyboard, focus, orientation, reduced motion, long Unicode strings, Hindi tags, 10 slides, no follow, low memory, offline draft. Inspect image orientation and video codec compatibility. Full parity gaps in scope table are release blockers if required.
- Regression: login/signup/remember/logout, follow requests, block/unblock, stories tray/story editor/music, direct/group messages, voice notes, GIF, lock PIN/pattern, archive badge/push, voice/video calls, desktop nav, old notification deep links. Toggle posts disabled and repeat.
## Tests and roadmap
CLI tests are for staging only. The HTTP test requires preconfigured A/B/C/D cookies and relationships, creates disposable content and cleans it up. The load tool seeds only an explicitly designated staging database, using existing test accounts, and emits EXPLAIN. PHP lint: php -l posts.php; php -l api.php. JS: node --check posts.js and extract existing inline script for syntax check. No load results are available yet.
Before production: complete missing MUST items, run full device/privacy/abuse QA, inspect logs and EXPLAIN, implement counters/account cleanup and moderator tooling, then optional collections, licensed music, collab/remix, fan-out-on-write, ffmpeg/codec validation and creator tools. No external AI or monetization integration in this branch.

## V1 continuation — implementation delta
- Photo editor: original/1:1/4:5/16:9 crop, natural/mono/warm/cool filters, brightness/contrast/saturation, live bounded preview; pixel fallback when canvas filter is unavailable. Video cover selection by scrubbing. Desktop drag reorder with mobile accessible up/down controls.
- IndexedDB media drafts preserve compressed blobs, metadata, poll duration and schedule, with text-only localStorage fallback; staged token lifetime checked, stale token resets on server rejection. Drafts are per-account, explicitly discarded on logout for shared-device privacy. Browser storage eviction can still remove drafts. No server draft synchronization or chunked upload.
- Feed card windowing uses measured spacers and an approximately 45-card window plus near-viewport cards, re-fetches a scroll anchor on route return (up to nine pages; never caches previous-route private content). Grid virtualization and exact unlimited restoration remain open. Pull-to-refresh remains open.
- Offline desired-state queue for reactions/saves, bounded to 80 operations per account, coalesced and replayed when online. No offline comments or publishing queue. Cross-tab ordering is not guaranteed. Queue cleared on explicit logout.
- Comments: Top/Newest with separate keyset cursors, pin sort, optimistic pending row and rollback, stale-request guard. No GIF comment picker or complete creator badges yet.
- Notifications: group fetched reaction alerts by post and read-state; recipient/actor access rechecked, quiet/mute/block filters. No full notification aggregation across pagination, mention event delivery or per-type switches yet.
- Testing: new and existing inline JavaScript parse checks pass; generated notification SQL predicate parentheses checked statically. PHP, MySQL, browser and device behavior remain unverified. This is still a disabled-by-default staging candidate, not full MUST completion.

## V1 continuation 2 — collections, GIF comments, music and story shares
- Database migration now uses `mv_posts_v2` (existing v1 remains). Run updated `posts-schema.sql`; 3 new additive tables: `mv_post_collections`, `mv_post_collection_items`, `mv_post_music`. Collection membership references both the owning collection and the owning saved post via composite foreign keys. Existing `mv_posts_enabled` is preserved. If manually migrating, set `mv_posts_v2=1` only after all statements succeed. No destructive migration.
- `GET p_collections[&pk=...]` lists own collections and optionally membership for an accessible post; `POST p_col_create` (name, idempotent by owner/name), `p_col_rename` (collection,name), `p_col_del` (collection), `p_col_item` (pk,collection,on) add private saved collections. `GET p_saved&collection=...` revalidates current post access. Removing a collection does not delete saved posts. Unsaving removes membership through FK. 100 collections/account.
- GIF comments use validated existing chat tokens and reuse gif_config, GIPHY request, URL validation, Hinglish mapping and hydration. Local catalogue entries must exist; online requires existing GIPHY configuration. Picker has categories/search, cancellation, lazy tiles, attribution, selected GIF preview. No arbitrary remote URL accepted. GIPHY availability and rating enforcement are dependent on provider, existing configured key and its terms. No new service or key added.
- `GET p_music` returns actual local catalog files only; `p_create`/`p_edit` accept music/music_start. A user-initiated 15-second playback loop and preview added; no auto-audio. Catalog is empty in this repository, so UI correctly reports no available tracks. Populate only tracks you have rights to distribute; no MP3s or new paid providers included. Audio is not mixed into exported video files.
- `POST p_story` (pk,client_key) shares a generic story reference using existing stories table and 24-hour expiry, atomically with idempotent share count. Viewer rechecks current p_preview permission; no copied post image/caption; older app versions may show raw reference text. This is a tappable reference card, not a drag/zoom story-composer sticker.
- Comments: mention autocomplete, creator-liked marker, reason picker and GIF preview. Feed: touch pull-to-refresh with native scroll preserved; acceptance testing required. New HTTP staging assertions for collection ownership, idempotent membership, bookmark preservation, music catalog shape, invalid GIF token.
- Remaining: collab, remix, ranked For You, story composer sticker editing, server drafts, chunked upload, deeper safety/moderation/account-deletion, advanced notification mention delivery, full runtime and device acceptance. These commits do not certify production readiness. Deploy updated SQL before enabling feature on staging.


## V1 continuation 3 — ranked discovery and consent-based quotes
- Added three tables: mv_post_discovery, mv_post_remix_prefs, mv_post_quotes. Migration flag mv_posts_v4; v3/v4 markers are inserted only after full additive SQL executes. Prior enable flag preserved. p_enabled additionally requires the current migration flag, so the module fails closed until migration has completed. On an existing enabled staging install, disable the module, upload new files together, call p_config to migrate, then re-enable.
- Home now has Following (default per account session), For You, and Close Friends. Following remains chronological. Close Friends contains currently authorized close-friends posts within the following feed. For You starts via POST p_discover_start (12/min; creates a random owner-scoped token) and pages through GET p_for_you&cursor=token:position. Snapshot lasts 30 minutes, at most three sessions per account, up to 120 ranked posts per session, bounded candidate pool of 1,000 recent posts within seven days. Rank uses engagement, recency and a small affinity boost from tags on still-visible previously reacted posts; excludes already viewed, own, accepted-followed, blocked, muted, hidden, private, sensitive and nonpublic posts. Candidate selection is bounded and may miss older/sparse eligible content. Diversity caps consecutive authors in the snapshot; later visibility changes can change adjacency. Every returned page rechecks access. No external service or AI. No ranking latency or EXPLAIN verified. Explore remains a separate chronological public grid.
- Quotes: original author explicitly opts in (default off); only public, nonsensitive posts from public accounts can be quoted, and nested live quote references are disallowed. POST p_quote_create (source,caption,audience,client_key) creates a text post with an authorized live reference, not copied media. GET p_quotes (pk; original author only) lists up to 100 visible quotes. POST p_quote_remove (pk,quote; original author only) detaches a specific reference. Turning quoting off detaches all, including those not visible to the original author. The quoter's own text is not deleted. Visibility checked again in batched card queries, including block relationships between original and quoting authors. Generic pquote notification only when original author can access the quote; notification filtered after detachment or original source privacy change. Existing visible cached UI may need refresh; no remote deletion of already-read text. This is quote/reference remix, not video duet/stitch or coauthor collaboration.
- Staging HTTP test additions: cross-account discovery cursor denial, following exclusion, privacy revocation of discovery and quote, quote opt-in and idempotency, source-owner-only removal, permanent detach. Test code added but not run against PHP/MySQL. JavaScript syntax checked; SQL predicate inspected statically.
- Still pending: full coauthor collaboration, media remix, expiring-post composer, server drafts, chunked video upload, moderation workflow, account lifecycle cleanup, notification mentions, comprehensive device/runtime/load checks. Keep draft PR and production disabled.
