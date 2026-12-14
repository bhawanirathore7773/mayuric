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
