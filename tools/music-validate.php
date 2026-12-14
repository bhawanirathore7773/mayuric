<?php
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
define('MAYURIC_POSTS',true);require dirname(__DIR__).'/posts.php';
$dir=dirname(__DIR__).'/music';$path=$dir.'/tracks.json';
if(!is_file($path)||filesize($path)>1048576){fwrite(STDERR,"Missing or oversized catalogue\n");exit(1);}
$rows=json_decode((string)file_get_contents($path),true);$errors=[];$tracks=p_music_validate($dir,$rows,$errors);
if($errors){foreach($errors as $error)fwrite(STDERR,$error."\n");exit(1);}
echo 'Validated '.count($tracks)." catalogue tracks; operator rights evidence still required.\n";
