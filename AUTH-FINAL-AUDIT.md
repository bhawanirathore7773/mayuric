# Authentication final audit — release HOLD

Scope: original Mayuric Auth Verify Admin Support Master Prompt, sections 3–6 (M1 and F1–F9; M2 account/profile security interfaces). M3–M6 are separate substantial modules, not silently counted as complete. Code baseline 438b7154d5a25f19574b382ec33fde916a10477f. This is a source and CI evidence review, not a penetration-test certificate.

## CI evidence
- Website 50354695305: PHP checks and static checks passed; four browser jobs failed the same accessibility test because a role locator retained the old accessible name after the toggle changed it. Chromium 79 other tests passed; Firefox 69, WebKit 69, Android emulation 71. Enabled lost-phone recovery UI test passed in all four browser jobs. The locator correction retains assertions for both accessible names, input type and pressed state. New CI required.
- Native 50354395102 (f77a157): auth-db, auth-http, foundation, Android debug and iOS simulator all passed. This is not physical-device acceptance.
- Prior F6/F7 regression coverage: legacy and versioned ciphertext, tampering, rotation inventory, stable blind indexes, transactional cache generation, retention and dual-review recovery. Full master-HMAC-root migration not implemented.

## Requirement matrix
Status: Implemented = source evidence exists; Partial = meaningful gaps; Blocked = dependent on other modules or external infrastructure.

| ID | Implemented evidence | Remaining requirements / release gate |
|---|---|---|
| M1.1 Login | Separate signup/login; generic errors/dummy hash; verified phone login; browser IP/name/device/global limits, PoW, progressive lockout; show/hide, countdown, new sign-in notification and revoke-all route; existing legacy accounts supported | Native PoW/device parity; stable remembered-device history across logout; configurable legacy grace-date enforcement and weak-password nudge; timing/load acceptance against production-like data |
| M1.2 Signup | Username/phone OTP/DOB/password/consent wizard, age floor, transaction, unique indexes, single-use device-bound grant, auto-login | Welcome onboarding/photo/bio/follow suggestions/checklist; localized country selector (currently India-only deliberately); production legal copy and consent version; physical-device WebOTP/autofill testing |
| M1.3 Username | ASCII validation, reserved skeleton, debounce/abort/stale-response fencing, suggestions, DB/cache, 30-day reservation and rename cooldown | Benchmark p95 targets on representative dataset; bounded client cache freshness; configurable history 30–90 days; broader reserved-name policy review |
| M1.4 OTP | HMAC codes, purpose/account/device scoping, TTL/attempts, limits and resend protection, PoW, encrypted phone/blind lookup; MSG91 plus dev-only fixture | Provider adapter parity (Fast2SMS, Twilio Verify, WhatsApp), delivery callbacks/fallback, spend-breaker admin alerts/metrics, production DLT and live delivery, normal old+new phone-change flow with old-contact notice |
| M1.5 Reset | Generic identify, OTP verification, strength, single-use short grant, session rotation, notices; dual independent recovery reviews, 24h hold, fresh OTP, owner cancellation and browser test | Admin-approval-for-normal-reset toggle/queue, suspicious reset dashboard, optional account picker (currently one account per phone), Help links, safe external delivery and independent verification SOP; no evidence upload/selfie dependency yet |
| F1 Account status | Status fields, central API guard, timed restrictions, status screen, revocation, scheduled message check | Appeals/support whitelist as modules land, complete public/content/media visibility and in-flight mutation audit, reversible deactivation and deletion workflow |
| F2 Sessions | Session-version bound anchors, browser/native revocation, device listing, security alerts, password rotation and atomic chat grant cleanup | Coarse IP display with privacy controls, persistent trusted-device history, dedicated native security screens, staff force-logout UI, physical-device validation |
| F3 Audit | Hash chain, serialized append, checkpoint verification, login/OTP/security/moderation/config/recovery and rename events | Staff actions/reveals/media-view/TOTP integration, logout/refresh events, external checkpoint custody and retention policy, role-protected audit viewer |
| F4 Notifications | Fixed actor-zero templates, safe push routes/text, critical alerts not muted or bulk-acknowledged, status/security history | Full report/appeal/verification/support routes and event producers, grouping polish, external email/SMS fallback, native UI |
| F5 Configuration | Typed app_config, bounds, revision checks, password step-up, protected admin IDs, auth feature flags | Staff RBAC/TOTP and dedicated admin portal, module-wide flags, SLA/strike/report reason/template controls, admin-approved resets |
| F6 Encryption | Sodium authenticated phone boxes, stable HMAC blind index, independent versioned keys, validated rewrap and dry-run, bounded retention | Master HMAC-root migration, secretstream verification-media encryption (M5), production backup/rotation rehearsal, legal retention acceptance and log review |
| F7 Cache | APCu/private file/none username availability, bounded slots/TTL, DB generation, atomic invalidation, explicit CLI | Generic reusable cache interface for KB/admin KPIs; rate counters intentionally DB-authoritative; SQLite/Redis optional driver, benchmark and true multi-worker race acceptance |
| F8 Names | Built-in and custom reserved names, ASCII confusable skeleton and protected service variants | Separate reserved table not used (typed config equivalent); no universal Unicode/cross-user skeleton registry, intentional ASCII-only allocation; verified-user rename restrictions depend on M5 |
| F9 UI kit | Shared auth fields/password toggle/stepper/OTP/strength/status, responsive and reduced-motion styling, accessibility regression | Full reusable drawer, undo/typed confirmation, offline/skeleton/SLA chips, verified badge component, localization and full WCAG AA manual audit |
| M2 profile/security | Profile name/bio and image dimension checks, username rename, password change, device security, phone attach, account status, existing privacy tools | Full profile field/history/crop/EXIF/cover parity, email verification, normal phone change, TOTP, complete reauthenticated data export, deactivation/delete/30-day undo, privacy and notification preference audit, verification/help entry points |

## Changes in this audit
- Correct accessibility regression test locator (the accessible label intentionally changes).
- Enforce password strength/reuse on profile password change; compare embedded phone against blind index when configured.
- Invalidate chat unlock grants within session rotation transaction; add rename audit event without duplicating username PII.
- Reject non-string profile inputs and require explicit POST for profile/password mutations.
- No production keys, data, reviewer IDs, or deployment changed.

## Hostinger immutable release inventory (authentication increment)
Public runtime: api.php, auth_security.php, native_auth.php, index.html, auth-m1.js, auth-m1.css, auth-status.js, auth-admin.js, auth-recovery.js, profile-edit.css, sw.js, chat_schedule.php, legacy_media.php, .htaccess. Keep the matching existing Posts/Chat/runtime dependencies; this list is not a replacement for the full allowlist.
Full runtime allowlist: .htaccess, api.php, native_auth.php, r.php, auth_security.php, chat_privacy.php, chat_schedule.php, db_retry.php, index.html, auth-m1.js, auth-status.js, auth-admin.js, auth-recovery.js, auth-m1.css, profile-edit.css, legacy_media.php, posts-schema.sql, posts.css, posts.js, reels.css, reels.js, reels-studio.js, reels-viewer.js, posts.php, rate_limit.php, sw.js, manifest.json, icon-192.png, icon-512.png, apple-touch-icon.png, uploads/posts/.htaccess, gifs/catalog.json, gifs/{heart,laugh,party,sad,spark,yes}.gif, music/tracks.json.
Use bash tools/release-inventory.sh FULL_COMMIT_SHA on a trusted checkout for the exact file SHA256 manifest; never overwrite installed uploads or config. Current production revision is unknown; determine diff from actual deployed revision before release.
Private operator files outside public_html: tools/account-security.php, tools/chat-schedule-worker.php (if scheduling is configured), protected config/keys, private cache/storage, protected logs. Keep tests/, .github/, mobile/, .git/, docs and other tools out of public web root. Native app builds are separate.
Database: additive lazy auth tables/columns; stage on restored production-like copy, verify existing unique username index and schema permissions. Do not run unreviewed DDL or purge in production. Back up DB and private media; verify restoration. Deploy compatible readers before activating new encryption version; do not replace master root. Recovery remains off until reviewer SOP and production flags verified. Do not upload a dev OTP log or test credentials.

## Gate before any release
1. All latest applicable CI jobs green and all skipped cases assessed.
2. Complete remaining MUST requirements or obtain explicit owner-approved scoped release acceptance; no claim of full master-prompt completion.
3. Verify SMS DLT/real delivery, legacy migration, session and concurrent mutation acceptance, accessibility, real devices, privacy/retention and production private configuration.
4. Rehearse backup, rollback and cache invalidation, then separately authorize deployment. No deployment performed.
