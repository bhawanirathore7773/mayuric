#!/usr/bin/env bash
# Read-only release inventory from one immutable Git tree. No deploy or archive.
set -euo pipefail
[[ $# == 1 && "$1" =~ ^[0-9a-f]{40}$ ]] || { echo 'Usage: bash tools/release-inventory.sh FULL_COMMIT_SHA' >&2; exit 1; }
commit="$(git rev-parse --verify "$1^{commit}")"
[[ "$commit" == "$1" ]] || exit 1
required=(.htaccess api.php native_auth.php r.php auth_security.php chat_privacy.php chat_schedule.php db_retry.php index.html auth-m1.js auth-wizard.js auth-status.js auth-admin.js auth-recovery.js auth-m1.css profile-edit.css legacy_media.php posts-schema.sql posts.css posts.js social.css social.js profile-qr.js profile-scan.js post-studio.js reels.css reels.js reels-studio.js reels-viewer.js posts.php rate_limit.php sw.js manifest.json icon-192.png icon-512.png apple-touch-icon.png uploads/posts/.htaccess gifs/catalog.json music/tracks.json)
for path in "${required[@]}"; do git cat-file -e "$commit:$path"; done
printf '# commit %s\n# SHA256 of Git blob contents; transfer allowlisted files only, preserve installed uploads/config\n' "$commit"
while IFS= read -r -d '' path; do
 case "$path" in
  .htaccess|api.php|native_auth.php|r.php|auth_security.php|chat_privacy.php|chat_schedule.php|db_retry.php|index.html|auth-m1.js|auth-wizard.js|auth-status.js|auth-admin.js|auth-recovery.js|auth-m1.css|profile-edit.css|legacy_media.php|posts-schema.sql|posts.css|posts.js|social.css|social.js|profile-qr.js|profile-scan.js|post-studio.js|reels.css|reels.js|reels-studio.js|reels-viewer.js|posts.php|rate_limit.php|sw.js|manifest.json|icon-192.png|icon-512.png|apple-touch-icon.png|uploads/posts/.htaccess|gifs/catalog.json|music/tracks.json|gifs/*.gif|music/*.mp3|music/*.m4a|music/*.aac|music/*.ogg|music/*.wav)
   # Never allow nested paths or special filenames in catalog media.
   case "$path" in gifs/*|music/*) [[ "$path" =~ ^(gifs|music)/[A-Za-z0-9_.-]+$ ]] || exit 1;; esac
   mode="$(git ls-tree "$commit" -- "$path" | cut -d' ' -f1)"
   [[ "$mode" == 100644 || "$mode" == 100755 ]] || { echo 'Nonregular runtime file refused' >&2; exit 1; }
   hash="$(git show "$commit:$path" | sha256sum | cut -d' ' -f1)"
   printf '%s  %s\n' "$hash" "$path";;
  .github/*|tests/*|tools/*|mobile/*|*.md|.gitignore|.gitattributes|.env.example|Mayuric-Mobile-Update.zip) ;;
  *) printf 'Unclassified tracked path (review before release): %s\n' "$path" >&2; exit 1;;
 esac
done < <(git ls-tree -r --name-only -z "$commit")
