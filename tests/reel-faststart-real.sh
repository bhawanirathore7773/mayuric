#!/usr/bin/env bash
# Local synthetic MP4 only. No live service or production media.
set -euo pipefail
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
ffmpeg -hide_banner -loglevel error -f lavfi -i 'testsrc2=size=320x480:rate=24:duration=2' -f lavfi -i 'sine=frequency=440:duration=2' -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest "$tmp/original.mp4"
cp "$tmp/original.mp4" "$tmp/optimized.mp4"
php -r 'define("MAYURIC_POSTS",true);require "posts.php";$p=$argv[1];$before=p_reel_meta_read($p);if(!$before||$before["moov_first"]!==0)throw new RuntimeException("Fixture must have trailing moov");if(p_reel_faststart($p,5)!=="rewritten")throw new RuntimeException("Real MP4 faststart failed");$after=p_reel_meta_read($p);$before["moov_first"]=1;if($after!==$before)throw new RuntimeException("Metadata mismatch");if(p_reel_faststart($p)!=="already")throw new RuntimeException("Idempotence failure");echo "PASS real MP4 faststart metadata\n";' "$tmp/optimized.mp4"
ffmpeg -hide_banner -loglevel error -i "$tmp/original.mp4" -map 0:v -map 0:a -f framemd5 "$tmp/original.md5"
ffmpeg -hide_banner -loglevel error -i "$tmp/optimized.mp4" -map 0:v -map 0:a -f framemd5 "$tmp/optimized.md5"
cmp "$tmp/original.md5" "$tmp/optimized.md5"
echo 'PASS real decoded audio/video equivalence'
