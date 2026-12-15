#!/usr/bin/env bash
set -euo pipefail
[[ "${CI:-}" == true && "${MV_NATIVE_HTTP:-}" == DISPOSABLE_CI ]] || exit 1
root="$(mktemp -d)"
pids=()
cleanup(){ for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done; rm -rf "$root"; }
trap cleanup EXIT
export MV_E2E_CONFIRM=DISPOSABLE_CI
php tests/e2e/fixture.php seed
for port in 8766 8767; do
  app="$root/$port"
  mkdir -p "$app" "$app/sessions" "$app/private-posts" "$app/private-voice"
  for file in api.php auth_security.php native_auth.php rate_limit.php db_retry.php posts.php posts-schema.sql chat_privacy.php chat_schedule.php legacy_media.php; do cp "$file" "$app/$file"; done
  cat > "$app/config.php" <<'PHP'
<?php
define('DB_HOST','127.0.0.1');
define('DB_NAME','mayuric_e2e');
define('DB_USER','root');
define('DB_PASS','ci_disposable_only');
define('POST_MANUAL_MIGRATION',true);
define('POST_PRIVATE_DIR',__DIR__.'/private-posts');
define('VOICE_PRIVATE_DIR',__DIR__.'/private-voice');
define('MAYURIC_NATIVE_AUTH',getenv('MV_NATIVE_ENABLED')==='YES');
PHP
  enabled=NO; [[ "$port" == 8766 ]] && enabled=YES
  MV_NATIVE_ENABLED="$enabled" php -d session.save_path="$app/sessions" -S "127.0.0.1:$port" -t "$app" "$PWD/tests/native-auth-router.php" > "$root/$port.log" 2>&1 &
  pids+=("$!")
  for i in $(seq 1 30); do if curl -fsS "http://127.0.0.1:$port/api.php?a=me" >/dev/null 2>&1; then break; fi; sleep 1; done
  curl -fsS "http://127.0.0.1:$port/api.php?a=me" >/dev/null
done
if ! python3 tests/native-auth-http.py; then
  # Only disposable fixture; never log request bodies or credentials.
  tail -n 30 "$root/8766.log" "$root/8767.log"
  exit 1
fi
