# Reel operations (Phase 8.5)

Run these commands with PHP CLI from a private application directory, never from public_html. Set MV_APP_DIR to the application directory containing config.php and posts.php, and set MV_EXPECT_DB to the exact approved database name. Current Posts schema readiness is required. The tools do not migrate a database or enable features.

## Read-only reports

- php tools/reels-admin.php --daily 7: UTC calendar days (1–30), existing uploads and retained non-owner watch sessions of at least 250 ms. Not historical lifetime view counts; deleted/purged posts and expired watch records are not available.
- php tools/reels-admin.php --storage 0: up to 50 user aggregates after the provided numeric user ID; use next_after_user_id to page. Video metadata bytes, not physical quota usage. Missing metadata is reported explicitly.
- php tools/reels-admin.php --storage-files USER_ID 0: up to 100 Reel posts for a single user; use next_after_post_id to page. Actual original, cover and existing low/medium rendition file sizes, deduplicated within a page, with missing/invalid file counts and separate rendition bytes. Excludes staged uploads, orphan files and other Posts files. A shared file may be counted on multiple pages.
- php tools/reels-admin.php --reported 7: up to 50 ranked reported Reels in the last 1–60 UTC days, review state and aggregate report counts, without reporter identities or captions. No automatic sanctions.
- php tools/reels-admin.php --qoe 7: aggregate quality/network telemetry over 1–60 UTC days, weighted time to first frame, stall rate and dropped-frame percentage. Client telemetry is not authoritative view count data.

These reports contain operator-only information. Restrict shell access and output permissions; avoid exporting user IDs or private Reel keys to public logs.

## Retention and cleanup

Preview first:

    php tools/reels-admin.php --retention 1
    php tools/posts-maintenance.php --reel-retention 1
    php tools/posts-maintenance.php --run-cleanup 1

Only after operator review, and with the same explicit database target, append --apply to execute. Batches are bounded to 1–10 per invocation. Preview counts show one batch, not a forecast of all rows removed in multiple batches. A general cleanup preview covers the retention subset only; general cleanup also removes expired drafts, uploads, stages, aged deleted posts, queued files and orphaned posts in bounded scans.

The shared retention policy deletes discovery sessions older than 30 minutes (100 per batch), watch sessions older than 30 days (500), Reel events older than 60 days (500), and QoE day buckets older than the UTC day minus 60 (500). Explicit retention and general cleanup share a nonblocking database lease. Opportunistic maintenance runs on sampled Posts mutations and Reel watch starts, without requiring cron. No user or content is automatically removed as a result of report counts.

**Cron compatibility:** Existing cron invocations of posts-maintenance.php --run-cleanup now default to dry-run; explicitly append --apply after operator approval to resume actual scheduled cleanup. No cron is installed or changed by this release. Keep backups and rehearse in staging before any production changes.

Historical hash backfill retains its independent dry-run default; see --reel-hash-backfill [after_id] [--apply].


## Phase 8.6: account privacy and data portability

The authenticated GET p_reel_data_export action provides retained account data in fixed sections (preferences, reels, watches, events, views, reactions, saved_reels, comments, comment_likes, shares, hidden_reels, audio_saves, milestones, discovery, reports). The settings screen downloads JSON pages of at most 100 records. Export is account-scoped, no-store, rate-limited and rejects a supplied user_id or uid. Historical watch/event/view and interaction references are redacted when their source is no longer visible. The export omits credentials, internal session/event/undo keys, raw ranking snapshots, file paths and other viewers' identities; it does not include media bytes, local browser drafts, expired data or unrelated chat/Story/profile records. Pagination is a live ordered view, not a frozen snapshot, so use a quiet account during multi-page download.

The existing operator-only deleted-account cleanup remains restricted to a verified absent user and requires the external account write freeze. It deletes direct Reel activity and preferences, cascades owned media metadata, audio, milestones, statistics and watch checkpoints, clears saved original-audio references to owned posts, invalidates discovery snapshots containing owned keys, removes matching creator/Reel/original-audio exclusions from other accounts, removes matching notifications, recounts surviving public interactions, and queues private media for reference-aware GC. The explicit operator cleanup may scan other accounts' retained discovery/preferences; schedule large accounts during a maintenance window. Permanent post purges also remove saved-original-audio and milestone-notification references.

Anonymous aggregate QoE and cumulative Reel statistics contain no viewer IDs and are retained under the existing analytics policy; already-rendered third-party media copies are not erased by deleting an original-audio reference. Moderation decisions remain as audit history, with a deleted moderator's direct ID replaced by 0. Existing legacy account deletion, backup erasure, external logs and browser storage are outside this Posts cleanup contract. No automatic live-account deletion or production execution is introduced.
