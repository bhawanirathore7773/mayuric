<?php
define('MAYURIC_POSTS',true);require __DIR__.'/../posts.php';
function box($type,$body){return pack('N',8+strlen($body)).$type.$body;}
function check_meta($v,$label){if(!$v)throw new RuntimeException($label);}
$header=box('mvhd',str_repeat("\0",12).pack('NN',1000,1000));
$track=box('trak',box('tkhd',str_repeat("\0",76).pack('NN',320*65536,180*65536)).box('mdia',box('hdlr',str_repeat("\0",8).'vide')));
$movie=box('moov',$header.$track);$data=box('mdat','sample');
$f=tempnam(sys_get_temp_dir(),'mvmeta');
try{foreach([$movie.$data,$data.$movie] as $i=>$bytes){file_put_contents($f,$bytes);clearstatcache(true,$f);$r=p_reel_meta_read($f);check_meta($r===['duration_ms'=>1000,'width'=>320,'height'=>180,'bytes'=>strlen($bytes),'moov_first'=>1-$i],'metadata dimensions and ordering');}
 foreach([$movie.$data.box('moof','x'),$header.$data,substr($movie.$data,0,-1)] as $bad){file_put_contents($f,$bad);clearstatcache(true,$f);check_meta(p_reel_meta_read($f)===null,'reject unsupported boxes');}
}finally{unlink($f);}
echo "PASS Reel metadata dimensions, duration, byte count, moov order and malformed files\n";
check_meta(p_reel_cache_ttl(null)===0&&p_reel_cache_ttl('0','120')===0,'cache opt-in');
check_meta(p_reel_cache_ttl('1')===120&&p_reel_cache_ttl('1','0')===0&&p_reel_cache_ttl('1','30')===30&&p_reel_cache_ttl('1','600')===120&&p_reel_cache_ttl('1','bad')===0,'bounded TTL');
$stream=tmpfile();
try{
 fwrite($stream,'real-media-bytes');$len=ftell($stream);$etag=p_reel_cache_etag($stream,$len,7,'AbC12345678','original');
 check_meta(is_string($etag)&&preg_match('/^"[a-f0-9]{64}"$/D',$etag)===1&&ftell($stream)===0,'strong ETag and stream rewind');
 check_meta(p_reel_cache_etag($stream,$len,8,'AbC12345678','original')!==$etag,'account-scoped validator');
 check_meta(p_reel_cache_etag($stream,$len,7,'AbC12345678','low')!==$etag,'rendition-scoped validator');
 check_meta(p_reel_cache_not_modified('W/'.$etag,$etag)&&p_reel_cache_not_modified('"other", W/'.$etag,$etag)&&p_reel_cache_not_modified('*',$etag),'weak GET validator matching');
 check_meta(!p_reel_cache_not_modified('"other"',$etag)&&!p_reel_cache_not_modified('garbage, '.$etag,$etag)&&!p_reel_cache_not_modified(null,$etag),'invalid conditional validator');
 check_meta(p_reel_cache_range('bytes=0-31',$etag,$etag)==='bytes=0-31'&&p_reel_cache_range('bytes=0-31',null,$etag)==='bytes=0-31','valid range');
 check_meta(p_reel_cache_range('bytes=0-31','W/'.$etag,$etag)===''&&p_reel_cache_range('bytes=0-31','"other"',$etag)===''&&p_reel_cache_range('bytes=0-31',$etag,null)==='','conditional range fallback');
 rewind($stream);fwrite($stream,'x');fflush($stream);check_meta(p_reel_cache_etag($stream,$len,7,'AbC12345678','original')!==$etag,'same-length byte change invalidates ETag');
 check_meta(p_reel_cache_etag($stream,32000001,7,'AbC12345678','original')===null,'oversized media no-store fallback');
}finally{fclose($stream);}
echo "PASS Reel media cache TTL, strong validators, account isolation and conditional ranges\n";
