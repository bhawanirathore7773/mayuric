#!/usr/bin/env bash
# Existing disposable CI service only. No live config or database.
set -euo pipefail
[[ "${CI:-}" == true && "${MV_E2E_CONFIRM:-}" == DISPOSABLE_CI ]] || exit 1
web="$RUNNER_TEMP/mayuric-web"
[[ -f "$web/config.php" && ! -L "$web/config.php" ]]
export MV_APP_DIR="$web" MV_EXPECT_DB=mayuric_e2e
work="$(mktemp -d "$RUNNER_TEMP/mv-release-gates.XXXXXXXX")"
chmod 700 "$work"; cp "$web/config.php" "$work/config.php"; chmod 600 "$work/config.php"
flag(){
 php -r 'require $argv[1];if(DB_NAME!=="mayuric_e2e"||DB_HOST!=="127.0.0.1")exit(1);$db=new PDO("mysql:host=".DB_HOST.";dbname=".DB_NAME,DB_USER,DB_PASS,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);if(!in_array($argv[2],["mv_posts_enabled","mv_reels_enabled","mv_posts_v24","mv_posts_v26"],true))exit(1);if($argv[3]==="delete")$db->prepare("DELETE FROM settings WHERE k=?")->execute([$argv[2]]);else $db->prepare("INSERT INTO settings(k,v) VALUES(?,?) ON DUPLICATE KEY UPDATE v=VALUES(v)")->execute([$argv[2],$argv[3]]);' "$web/config.php" "$1" "$2"
}
cleanup(){ cp "$work/config.php" "$web/config.php"; flag mv_posts_v24 1; flag mv_posts_v26 delete; flag mv_posts_enabled 1; flag mv_reels_enabled 0; rm -rf "$work"; }
trap cleanup EXIT
release(){ php tools/posts-release.php "$1" mayuric_e2e "$web" "${@:2}"; }
reject(){ local expected="$1"; shift; if release "$@" >"$work/out" 2>"$work/err"; then echo 'Unexpected release acceptance' >&2; exit 1; fi; grep -Fq "$expected" "$work/err"; }
flag mv_posts_v24 delete
reject 'Missing historical migration marker: V24' --check
flag mv_posts_v24 1
flag mv_posts_v26 1
reject 'Newer Posts schema marker present' --preflight
flag mv_posts_v26 delete
flag mv_reels_enabled invalid
reject 'Invalid Reels feature flag' --check
flag mv_posts_enabled 0; flag mv_reels_enabled 1
reject 'Disable Posts and Reels' --migrate --confirm-maintenance
flag mv_reels_enabled 0
release --migrate --confirm-maintenance
release --check
echo 'PASS V25 release gate rejects missing marker, newer schema, invalid flags and armed Reels'
# Tier A: actual installed config without optional tools. No mocked p_config.
flag mv_posts_enabled 1; flag mv_reels_enabled 1
grep -v '^define(.*MV_REEL_' "$work/config.php" > "$work/tier-a.php"
chmod 600 "$work/tier-a.php"; cp "$work/tier-a.php" "$web/config.php"
php tools/reel-capabilities.php --json | php -r '$r=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR);if($r["tier"]!=="A"||$r["schema_marker"]!=="mv_posts_v25"||$r["p_config"]["reels"]!==true||$r["p_config"]["reel_editor"]!==false||$r["p_config"]["reel_variants"]!==false||$r["p_config"]["reel_captions"]!==false||$r["p_config"]["reel_asr"]!==false||$r["errors"]!==[])exit(1);'
curl -fsS -c "$work/cookie" -H 'X-Req: 1' -H 'Content-Type: application/json' -d '{"username":"e2e_owner","password":"Disposable!123"}' 'http://127.0.0.1:8765/api.php?a=login' >/dev/null
curl -fsS -b "$work/cookie" 'http://127.0.0.1:8765/api.php?a=p_config' | php -r '$r=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR);if($r["reels"]!==true||$r["reel_editor"]!==false||$r["reel_variants"]!==false||$r["reel_captions"]!==false||$r["reel_asr"]!==false)exit(1);'
curl -fsS -b "$work/cookie" -H 'X-Req: 1' -H 'Content-Type: application/json' -d '{}' 'http://127.0.0.1:8765/api.php?a=logout' >/dev/null
echo 'PASS actual Tier A CLI and HTTP feature gates without optional renderer'
cp "$work/config.php" "$web/config.php"
php tools/reel-capabilities.php --json | php -r '$r=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR);if($r["tier"]!=="B"||$r["p_config"]["reel_editor"]!==true||$r["errors"]!==[])exit(1);'
echo 'PASS Tier B config restored'
