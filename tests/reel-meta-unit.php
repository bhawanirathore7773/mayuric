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
