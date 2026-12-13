#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
probe=tools/reel-capabilities.php
php "$probe" --help | grep -q -- '--local-only'
php "$probe" --local-only | grep -q '^php_version:'
php "$probe" --local-only --json | php -r '$r=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR);if($r["scope"]!=="cli"||!is_bool($r["proc_open"])||$r["tier"]!==null||$r["p_config"]!==null||$r["errors"]!==[]||!isset($r["extensions"]["fileinfo"],$r["limits"]["memory_limit"],$r["ffmpeg"]["on_path"]))exit(1);'
if php "$probe" --unknown >/dev/null 2>&1; then echo 'Unexpected invalid argument acceptance' >&2; exit 1; fi
fixture=$(mktemp -d); trap 'rm -rf "$fixture"' EXIT
printf '%s\n' '<?php echo "DO_NOT_LEAK_FIXTURE"; throw new RuntimeException("DO_NOT_LEAK_FIXTURE");' > "$fixture/config.php"
printf '%s\n' '<?php' > "$fixture/posts.php"
set +e
out=$(MV_APP_DIR="$fixture" MV_EXPECT_DB=DO_NOT_LEAK_FIXTURE php "$probe" --json 2>&1); rc=$?
set -e
[[ "$rc" == 1 && "$out" != *DO_NOT_LEAK_FIXTURE* ]]
printf '%s' "$out" | php -r '$r=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR);if($r["errors"]!==["Application configuration could not be loaded"])exit(1);'
echo 'PASS capability CLI text/JSON, local-only, invalid args and secret redaction'
