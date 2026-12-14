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
function fast_fixture($wide=false,$invalid=false,$fragmented=false){
 $ftyp=box('ftyp','isom'.pack('N',0).'isommp42');
 $data=box('mdat',str_repeat('media-bytes-',8));$offset=strlen($ftyp)+8;
 $table=box($wide?'co64':'stco',str_repeat("\0",4).pack('N',1).($wide?pack('NN',0,$invalid?1:$offset):pack('N',$invalid?1:$offset)));
 $dref=box('dref',str_repeat("\0",4).pack('N',1).box('url ',"\0\0\0\1"));
 $header=box('mvhd',str_repeat("\0",12).pack('NN',1000,1000));
 $track=box('trak',box('tkhd',str_repeat("\0",76).pack('NN',320*65536,180*65536)).box('mdia',box('hdlr',str_repeat("\0",8).'vide').box('minf',box('dinf',$dref).box('stbl',$table))));
 $movie=box('moov',$header.$track);
 return [$ftyp.$data.$movie.($fragmented?box('moof','x'):''),$ftyp,$data,$movie,$offset];
}
$path=tempnam(sys_get_temp_dir(),'mvfast');
try{
 foreach([false,true] as $wide){
  [$original,$ftyp,$data,$movie,$offset]=fast_fixture($wide);file_put_contents($path,$original);clearstatcache(true,$path);
  check_meta(p_reel_faststart($path)==='rewritten','faststart rewrite');
  $rewritten=file_get_contents($path);$meta=p_reel_meta_read($path);
  check_meta(strlen($rewritten)===strlen($original)&&$meta['moov_first']===1&&$meta['duration_ms']===1000,'verified movie first');
  check_meta(substr($rewritten,strlen($ftyp)+strlen($movie))===$data,'mdat bytes unchanged');
  $at=strpos($rewritten,$wide?'co64':'stco');$value=$wide?unpack('Nhi/Nlo',substr($rewritten,$at+12,8))['lo']:unpack('N',substr($rewritten,$at+12,4))[1];
  check_meta($value===$offset+strlen($movie),'chunk offset relocated');
  check_meta(p_reel_faststart($path)==='already'&&file_get_contents($path)===$rewritten,'idempotent');
 }
 foreach([fast_fixture(false,true)[0],fast_fixture(false,false,true)[0],substr(fast_fixture()[0],0,-1)] as $bad){
  file_put_contents($path,$bad);clearstatcache(true,$path);check_meta(p_reel_faststart($path)==='skipped'&&file_get_contents($path)===$bad,'invalid input unchanged');
 }
}finally{unlink($path);}
echo "PASS faststart stco/co64 relocation, byte preservation, idempotence and unsupported input fallback\n";
foreach([['',100,[0,99,false]],['bytes=0-31',100,[0,31,true]],['bytes=90-',100,[90,99,true]],['bytes=-16',100,[84,99,true]],['bytes=-999',100,[0,99,true]],['bytes=95-200',100,[95,99,true]],['bytes=100-',100,null],['bytes=-0',100,null],['bytes=31-0',100,null],['bytes=0-1,3-4',100,null],['bytes=999999999999999999999-',100,null]] as [$range,$len,$expected])check_meta(p_media_byte_range($range,$len)===$expected,'range boundary '.$range);
$root=sys_get_temp_dir().'/mv-delivery-'.bin2hex(random_bytes(8));mkdir($root,0700);$root=realpath($root);$path=$root.'/'.str_repeat('a',32).'.mp4';
try{
 file_put_contents($path,'0123456789');$stat=stat($path);
 check_meta(p_media_offload_target('apache','Apache/2.4',$root,$path,$stat)===['X-Sendfile',$path],'Apache verified path');
 check_meta(p_media_offload_target('litespeed','LiteSpeed',$root,$path,$stat,'/_internal_reels/')===['X-LiteSpeed-Location','/_internal_reels/'.basename($path)],'LiteSpeed verified internal mapping');
 foreach([['off','Apache',null],['apache','LiteSpeed',null],['apache','PHP development server',null],['litespeed','LiteSpeed','https://example.com/'],['litespeed','LiteSpeed','/../'],['litespeed','LiteSpeed',null]] as [$mode,$server,$prefix])check_meta(p_media_offload_target($mode,$server,$root,$path,$stat,$prefix)===null,'unsupported offload fallback');
 check_meta(p_media_offload_target('apache','Apache',$root.'/other',$path,$stat)===null,'outside root denied');
 $bad=$stat;$bad['ino']++;check_meta(p_media_offload_target('apache','Apache',$root,$path,$bad)===null,'changed inode denied');
 $stream=fopen($path,'rb');ob_start();try{$ok=p_media_stream_bytes($stream,3,4);$actual=ob_get_contents();}finally{ob_end_clean();fclose($stream);}
 check_meta($ok&&$actual==='3456','bounded PHP stream exact byte slice');
}finally{unlink($path);rmdir($root);}
echo "PASS single-range boundaries, explicit offload path fence and PHP byte fallback\n";
