#!/usr/bin/env bash
set -euo pipefail
[[ "${CI:-}" == true && "${MV_NATIVE_HTTP:-}" == DISPOSABLE_CI ]] || exit 1
root="$(mktemp -d)"
pids=()
cleanup(){ for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done; rm -rf "$root"; }
trap cleanup EXIT
export MV_E2E_CONFIRM=DISPOSABLE_CI
php tests/e2e/fixture.php seed
for port in 8766 8767 8768; do
  app="$root/$port"
  mkdir -p "$app" "$app/sessions" "$root/private-$port/posts" "$root/private-$port/voice"
  chmod 700 "$root/private-$port/posts" "$root/private-$port/voice"
  for file in api.php auth_security.php native_auth.php rate_limit.php db_retry.php posts.php posts-schema.sql chat_privacy.php chat_schedule.php legacy_media.php; do cp "$file" "$app/$file"; done
  cat > "$app/config.php" <<'PHP'
<?php
define('DB_HOST','127.0.0.1');
define('DB_NAME','mayuric_e2e');
define('DB_USER','root');
define('DB_PASS','ci_disposable_only');
define('POST_MANUAL_MIGRATION',getenv('MV_NATIVE_POSTS_TEST')!=='YES');
define('POST_PRIVATE_DIR',dirname(__DIR__).'/private-'.basename(__DIR__).'/posts');
define('VOICE_PRIVATE_DIR',dirname(__DIR__).'/private-'.basename(__DIR__).'/voice');
define('MAYURIC_NATIVE_AUTH',getenv('MV_NATIVE_ENABLED')==='YES');
define('MAYURIC_NATIVE_POSTS',getenv('MV_NATIVE_POSTS_TEST')==='YES');
define('MAYURIC_NATIVE_GALLERY',getenv('MV_NATIVE_POSTS_TEST')==='YES');
PHP
  enabled=YES; [[ "$port" == 8767 ]] && enabled=NO
  posts=NO; [[ "$port" == 8768 ]] && posts=YES
  MV_NATIVE_ENABLED="$enabled" MV_NATIVE_POSTS_TEST="$posts" php -d session.save_path="$app/sessions" -S "127.0.0.1:$port" -t "$app" "$PWD/tests/native-auth-router.php" > "$root/$port.log" 2>&1 &
  pids+=("$!")
  for i in $(seq 1 30); do if curl -fsS "http://127.0.0.1:$port/api.php?a=me" >/dev/null 2>&1; then break; fi; sleep 1; done
  curl -fsS "http://127.0.0.1:$port/api.php?a=me" >/dev/null
done
if ! python3 tests/native-auth-http.py; then
  # Only disposable fixture; never log request bodies or credentials.
  tail -n 30 "$root/8766.log" "$root/8767.log"
  exit 1
fi

export MV_NATIVE_FIXTURE_DIR="$root/private-8768/posts"
export MV_NATIVE_VIDEO_FIXTURE="$root/video.mp4"
ffmpeg -hide_banner -loglevel error -f lavfi -i 'testsrc2=size=320x240:rate=24' -t 2 -c:v libx264 -pix_fmt yuv420p -movflags +faststart -y "$MV_NATIVE_VIDEO_FIXTURE"
if ! python3 tests/native-posts-http.py; then tail -n 40 "$root/8768.log"; exit 1; fi
