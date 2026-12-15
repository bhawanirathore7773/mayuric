#!/usr/bin/env bash
# Only the existing disposable Chromium CI service. Never target a live app.
set -euo pipefail
[[ "${CI:-}" == true && "${MV_E2E_CONFIRM:-}" == DISPOSABLE_CI ]] || exit 1
web="$RUNNER_TEMP/mayuric-web"
test -d "$web" && test -f "$web/config.php"
base=http://127.0.0.1:8765
work="$(mktemp -d "$RUNNER_TEMP/mv-rollback.XXXXXXXX")"
chmod 700 "$work"
trap 'rm -rf "$work"' EXIT
prior=b90eb1fa1fb87fce3769821a07e6148cc5a85e09
# Exact same-schema prior hardened V25 runtime delta; catalogue and guards unchanged.
files=(.htaccess api.php r.php auth_security.php chat_privacy.php chat_schedule.php db_retry.php index.html legacy_media.php posts-schema.sql posts.css posts.js posts.php rate_limit.php sw.js manifest.json icon-192.png icon-512.png apple-touch-icon.png)
mkdir "$work/prior" "$work/candidate"
git archive "$prior" -- "${files[@]}" | tar -x -C "$work/prior"
for file in "${files[@]}"; do cp "$web/$file" "$work/candidate/$file"; done
cookie="$work/cookie"
request(){
 local expected="$1" action="$2"; shift 2
 local status
 status="$(curl -sS -b "$cookie" -c "$cookie" -H 'X-Req: 1' -H "X-Posts-Account: ${uid:-}" -o "$work/response" -w '%{http_code}' "$base/api.php?a=$action" "$@")"
 [[ "$status" == "$expected" ]] || { echo "Unexpected rollback status $status for $action; expected $expected" >&2; exit 1; }
}
field(){ php -r '$r=json_decode(file_get_contents($argv[1]),true,512,JSON_THROW_ON_ERROR);$v=$r[$argv[2]]??null;if(is_bool($v))echo $v?"true":"false";elseif(is_scalar($v))echo $v;else exit(1);' "$work/response" "$1"; }
key="$(php -r 'echo bin2hex(random_bytes(16));')"
read -r username token < <(php tests/e2e/fixture.php rollback-session)
[[ "$username" =~ ^roll_[a-f0-9]{12}$ && "$token" =~ ^[a-f0-9]{64}$ ]]
printf '# Netscape HTTP Cookie File\n127.0.0.1\tFALSE\t/\tFALSE\t0\tgs_rt\t%s\n' "$token" > "$cookie"
chmod 600 "$cookie"
unset token
request 200 me
uid="$(php -r '$r=json_decode(file_get_contents($argv[1]),true,512,JSON_THROW_ON_ERROR);echo $r["me"]["id"];' "$work/response")"
[[ "$uid" =~ ^[0-9]+$ ]]
php -r '$im=imagecreatetruecolor(64,64);imagepng($im,$argv[1]);' "$work/photo.png"
request 200 p_up -F "media=@$work/photo.png;type=image/png"
token="$(field token)"
request 200 p_create -H 'Content-Type: application/json' -d "{\"client_key\":\"$key\",\"caption\":\"Rollback fixture\",\"audience\":3,\"media\":[{\"token\":\"$token\",\"alt\":\"Fixture\"}],\"poll\":[]}"
pk="$(field pk)"
[[ "$pk" =~ ^[A-Za-z0-9]{11}$ ]]
request 200 "p_media&pk=$pk&pos=0"
cp "$work/response" "$work/before-media"
request 200 "p_get&pk=$pk"
php -r '$r=json_decode(file_get_contents($argv[1]),true,512,JSON_THROW_ON_ERROR);$v=$r["media"][0]["lqip"]??"";if(!str_starts_with($v,"data:image/png;base64,"))exit(1);echo $v;' "$work/response" > "$work/before-preview"
# Create a public Reel before disable/rollback.
php tests/e2e/fixture.php reels-enable
request 200 me
uid="$(php -r '$r=json_decode(file_get_contents($argv[1]),true,512,JSON_THROW_ON_ERROR);echo $r["me"]["id"];' "$work/response")"
[[ "$uid" =~ ^[0-9]+$ ]]
ffmpeg -hide_banner -loglevel error -f lavfi -i color=c=blue:s=64x64:r=10:d=2 -c:v libx264 -pix_fmt yuv420p -movflags +faststart "$work/reel.mp4"
request 200 p_up -F "media=@$work/reel.mp4;type=video/mp4" -F "poster=@$work/photo.png;type=image/png"
reel_token="$(field token)"
reel_key="$(php -r 'echo bin2hex(random_bytes(16));')"
request 200 p_create -H 'Content-Type: application/json' -d "{\"client_key\":\"$reel_key\",\"caption\":\"Rollback Reel fixture\",\"audience\":0,\"media\":[{\"token\":\"$reel_token\",\"alt\":\"Reel fixture\"}],\"poll\":[]}"
reel_pk="$(field pk)"
[[ "$reel_pk" =~ ^[A-Za-z0-9]{11}$ ]]
request 200 "p_media&pk=$reel_pk&pos=0&reel=1&account=$uid"
cp "$work/response" "$work/before-reel"
request 200 "p_reel_get&pk=$reel_pk"
php tests/e2e/fixture.php reels-disable
php tests/e2e/fixture.php disable
disabled_checks(){
 request 200 p_config
 [[ "$(field enabled)" == false ]]
 request 503 "p_get&pk=$pk"
 request 503 "p_media&pk=$pk&pos=0"
 request 503 p_feed
 request 503 "p_reel_get&pk=$reel_pk"
 request 503 "p_media&pk=$reel_pk&pos=0&reel=1&account=$uid"
 request 503 p_create -H 'Content-Type: application/json' -d "{\"client_key\":\"$key\",\"caption\":\"must not publish\"}"
 request 200 me
 request 200 "profile&u=$username"
 request 200 notifs
 request 200 s_tray
}
disabled_checks
echo 'PASS candidate feature disable blocks existing private media and writes while legacy reads work'
# No real traffic. Built-in PHP server reloads code per request; retain config,
# uploads, database and private storage. No schema rollback or flag activation
# while prior version is running.
for file in "${files[@]}"; do cp "$work/prior/$file" "$web/$file"; done
disabled_checks
echo 'PASS prior hardened V25 bundle runs disabled on candidate V25 schema'
for file in "${files[@]}"; do cp "$work/candidate/$file" "$web/$file"; done
disabled_checks
php tests/e2e/fixture.php enable
request 200 "p_publish_status&client_key=$key"
[[ "$(field committed)" == true && "$(field pk)" == "$pk" ]]
request 200 "p_get&pk=$pk"
[[ "$(field caption)" == 'Rollback fixture' ]]
php -r '$r=json_decode(file_get_contents($argv[1]),true,512,JSON_THROW_ON_ERROR);echo $r["media"][0]["lqip"]??"";' "$work/response" > "$work/after-preview"
cmp "$work/before-preview" "$work/after-preview"
request 200 "p_media&pk=$pk&pos=0"
cmp "$work/before-media" "$work/response"
request 200 p_create -H 'Content-Type: application/json' -d "{\"client_key\":\"$key\",\"caption\":\"duplicate retry\"}"
[[ "$(field pk)" == "$pk" ]]
echo 'PASS forward recovery preserves receipt, post, preview and private media bytes'
request 404 "p_reel_get&pk=$reel_pk"
php tests/e2e/fixture.php reels-enable
request 200 "p_publish_status&client_key=$reel_key"
[[ "$(field committed)" == true && "$(field pk)" == "$reel_pk" ]]
request 200 "p_reel_get&pk=$reel_pk"
[[ "$(field caption)" == 'Rollback Reel fixture' ]]
request 200 "p_media&pk=$reel_pk&pos=0&reel=1&account=$uid"
cmp "$work/before-reel" "$work/response"
request 206 "p_media&pk=$reel_pk&pos=0&reel=1&account=$uid" -H 'Range: bytes=0-31'
head -c 32 "$work/before-reel" > "$work/reel-range"
cmp "$work/reel-range" "$work/response"
php tests/e2e/fixture.php reels-disable
echo 'PASS V25 Reel receipt, public metadata, exact media and Range survive disabled rollback and forward recovery'
request 200 logout -H 'Content-Type: application/json' -d '{}'
