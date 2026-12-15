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
tier_pid=""
cleanup(){ if [[ -n "$tier_pid" ]]; then kill "$tier_pid" 2>/dev/null || true; wait "$tier_pid" 2>/dev/null || true; fi; flag mv_posts_v24 1; flag mv_posts_v26 delete; flag mv_posts_enabled 1; flag mv_reels_enabled 0; rm -rf "$work"; }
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
# Separate immutable Tier A root and loopback process; no hot-swapping config.
flag mv_posts_enabled 1; flag mv_reels_enabled 1
tier="$work/tier-a"; mkdir -p "$tier/uploads/chat" "$tier/uploads/stories" "$work/sessions"
while read -r hash path; do
 if [[ "$hash" == \#* ]]; then continue; fi
 install -D -m 644 "$web/$path" "$tier/$path"
done < "$RUNNER_TEMP/mv-runtime.sha256"
grep -v '^define(.*MV_REEL_' "$work/config.php" | sed "s@dirname(__DIR__).'/mayuric-private/@'$RUNNER_TEMP/mayuric-private/@g" > "$tier/config.php"
chmod 600 "$tier/config.php"
assert_config(){ php -r '$r=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR);$p=$r["p_config"]??$r;$want=$argv[1]==="B";$actual=array_intersect_key($p,array_flip(["enabled","reels","reel_editor","reel_variants","reel_captions","reel_asr"]));if(isset($r["tier"])&&($r["tier"]!==$argv[1]||$r["schema_marker"]!=="mv_posts_v25"||$r["errors"]!==[]))exit(1);foreach(["enabled","reels","reel_editor","reel_variants","reel_captions","reel_asr"] as $k){$expected=in_array($k,["enabled","reels"],true)||$want;if(($p[$k]??null)!==$expected){fwrite(STDERR,"Capability mismatch ".$k." ".json_encode($actual).PHP_EOL);exit(1);}}echo "PASS capability ".$argv[1]." ".json_encode($actual).PHP_EOL;' "$1"; }
MV_APP_DIR="$tier" php tools/reel-capabilities.php --json | assert_config A
env -u PHP_CLI_SERVER_WORKERS php -d opcache.enable_cli=0 -d session.save_path="$work/sessions" -d upload_max_filesize=32M -d post_max_size=40M -d memory_limit=256M -S 127.0.0.1:8766 -t "$tier" "$GITHUB_WORKSPACE/tests/e2e/router.php" > "$work/tier-http.log" 2>&1 &
tier_pid=$!
for i in $(seq 1 30); do if curl -fsS 'http://127.0.0.1:8766/api.php?a=me' >/dev/null 2>&1; then break; fi; kill -0 "$tier_pid"; sleep 1; done
curl -fsS -c "$work/cookie" -H 'X-Req: 1' -H 'Content-Type: application/json' -d '{"username":"e2e_owner","password":"Disposable!123"}' 'http://127.0.0.1:8766/api.php?a=login' >/dev/null
curl -fsS -b "$work/cookie" 'http://127.0.0.1:8766/api.php?a=p_config' | assert_config A
curl -fsS -b "$work/cookie" -H 'X-Req: 1' -H 'Content-Type: application/json' -d '{}' 'http://127.0.0.1:8766/api.php?a=logout' >/dev/null
echo 'PASS actual Tier A CLI and HTTP feature gates without optional renderer'
php tools/reel-capabilities.php --json | assert_config B
echo 'PASS original Tier B config unchanged'
