<?php
define('MAYURIC_POSTS',true);require __DIR__.'/../posts.php';
function rc_check($ok,$label){if(!$ok)throw new RuntimeException($label);}
rc_check(p_reel_cache_ttl('0',null)===0,'default off');
rc_check(p_reel_cache_ttl('1',null)===120,'opt-in default');
rc_check(p_reel_cache_ttl('1','0')===0&&p_reel_cache_ttl('1','999')===120&&p_reel_cache_ttl('1','-1')===0,'TTL bounds');
$f=tmpfile();fwrite($f,'abcdefghij');$e=p_reel_media_etag($f,10,1);
rc_check(is_string($e)&&strlen($e)===66,'strong validator');
rc_check(p_reel_media_etag($f,10,2)!==$e,'account bound');
rc_check(p_reel_media_etag($f,10,1)===$e,'stable bytes');
rewind($f);fwrite($f,'z');rc_check(p_reel_media_etag($f,10,1)!==$e,'changed bytes change validator');fclose($f);
rc_check(p_reel_none_match('W/'.$e,$e)&&p_reel_none_match('"unrelated", '.$e,$e)&&p_reel_none_match('*',$e),'conditional GET');
rc_check(!p_reel_none_match('*',null)&&!p_reel_none_match('"wrong"',$e),'no unauthorized validator');
foreach([['','',null,[200,0,9]],['bytes=0-1','',$e,[206,0,1]],['bytes=-3','',$e,[206,7,9]],['bytes=7-','',$e,[206,7,9]],['bytes=9-999','',$e,[206,9,9]],['bytes=10-','',$e,[416,0,0]],['bytes=-0','',$e,[416,0,0]],['bytes=0-1,3-4','',$e,[416,0,0]],['bytes=0-1',$e,$e,[206,0,1]],['bytes=0-1','W/'.$e,$e,[200,0,9]],['bytes=0-1','"wrong"',$e,[200,0,9]],['bytes=0-1',$e,null,[200,0,9]]] as [$range,$ifRange,$tag,$want])rc_check(p_reel_byte_range($range,$ifRange,$tag,10)===$want,'range '.$range.' '.$ifRange);
echo "PASS Reel cache TTL, byte validators and Range decisions\n";
