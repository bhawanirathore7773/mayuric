<?php
if(!defined('MAYURIC_MEDIA')){http_response_code(404);exit;}
function mv_story_cf_list($uid){return q('SELECT a.id,a.username,a.name,a.avatar FROM story_close_friends cf JOIN users a ON a.id=cf.peer_id WHERE cf.user_id=? AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=cf.user_id AND b.blocked=cf.peer_id) OR (b.blocker=cf.peer_id AND b.blocked=cf.user_id)) ORDER BY a.username LIMIT 100',[$uid])->fetchAll();}
function mv_story_visible($uid){
 $u=(int)$uid;
 return "s.exp>UNIX_TIMESTAMP() AND EXISTS(SELECT 1 FROM users a WHERE a.id=s.user_id)
 AND (s.user_id=$u OR (s.audience=1 AND EXISTS(SELECT 1 FROM story_close_recipients sr JOIN story_close_friends cf ON cf.user_id=s.user_id AND cf.peer_id=sr.user_id WHERE sr.story_id=s.id AND sr.user_id=$u)) OR (s.audience IN (0,2) AND (EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=$u AND f.followee_id=s.user_id AND f.status=1) OR (s.audience=0 AND EXISTS(SELECT 1 FROM story_mentions sm WHERE sm.story_id=s.id AND sm.user_id=$u)) OR (s.audience=2 AND EXISTS(SELECT 1 FROM users au WHERE au.id=s.user_id AND au.priv=0)))))
 AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=$u AND b.blocked=s.user_id) OR (b.blocker=s.user_id AND b.blocked=$u))";
}
function mv_story_name($name){
 return is_string($name)&&preg_match('/^(?:[a-f0-9]{32}\.(?:jpg|mp4|mov|webm|m4v)|a[a-f0-9]{24}\.(?:mp3|m4a|aac|ogg|wav))$/D',$name);
}
function mv_story_media_allowed($name,$uid){
 if(!mv_story_name($name))return false;
 return (bool)q('SELECT 1 FROM stories s WHERE (s.file=? OR s.music=?) AND '.mv_story_visible($uid).' LIMIT 1',[$name,'u:'.$name])->fetchColumn();
}
function mv_story_archive_enabled(){return (string)q("SELECT v FROM settings WHERE k='mv_story_archive'")->fetchColumn()==='1';}
// The legacy account ID is INT UNSIGNED; the per-user key fits settings.k.
function mv_story_archive_auto_key($uid){return 'msa:'.(int)$uid;}
function mv_story_archive_auto($uid){return (string)q('SELECT v FROM settings WHERE k=?',[mv_story_archive_auto_key($uid)])->fetchColumn()==='1';}
function mv_story_archive_set_auto($uid,$on){
 if(!is_bool($on))err('Invalid archive preference',400);
 return mv_db_transaction(function()use($uid,$on){
  mv_lock_accounts($uid);
  if($on&&!mv_story_archive_enabled())err('Archive unavailable',503);
  $key=mv_story_archive_auto_key($uid);
  if($on)q("INSERT INTO settings(k,v) VALUES(?,'1') ON DUPLICATE KEY UPDATE v='1'",[$key]);
  else q('DELETE FROM settings WHERE k=?',[$key]);
  return $on;
 });
}
// Caller holds the owner's account lock and owns or has just inserted the story row.
// Never refresh an existing receipt's retention on repeated saves.
function mv_story_archive_add_locked($uid,$sid){
 if(q('SELECT 1 FROM mv_story_archive WHERE story_id=? AND user_id=? AND retain_until>UNIX_TIMESTAMP()',[$sid,$uid])->fetchColumn())return 'saved';
 if(!q('SELECT 1 FROM stories WHERE id=? AND user_id=? AND exp>UNIX_TIMESTAMP()',[$sid,$uid])->fetchColumn())return 'expired';
 if((int)q('SELECT COUNT(*) FROM mv_story_archive WHERE user_id=? AND retain_until>UNIX_TIMESTAMP()',[$uid])->fetchColumn()>=100)return 'full';
 q('INSERT INTO mv_story_archive(story_id,user_id,retain_until) VALUES(?,?,UNIX_TIMESTAMP()+7776000) ON DUPLICATE KEY UPDATE retain_until=VALUES(retain_until)',[$sid,$uid]);
 return 'saved';
}
function mv_story_archive_on_publish_locked($uid,$sid){
 if(!mv_story_archive_enabled()||!mv_story_archive_auto($uid))return 'off';
 return mv_story_archive_add_locked($uid,$sid);
}
function mv_story_archive_media_allowed($name,$uid){
 if(!mv_story_name($name)||!mv_story_archive_enabled())return false;
 return (bool)q('SELECT 1 FROM stories s JOIN mv_story_archive r ON r.story_id=s.id AND r.user_id=s.user_id JOIN users u ON u.id=s.user_id WHERE s.user_id=? AND r.retain_until>UNIX_TIMESTAMP() AND (s.file=? OR s.music=?) LIMIT 1',[$uid,$name,'u:'.$name])->fetchColumn();
}
// No change to the active-story media gate; archive access is a distinct owner-only route.
function mv_story_archive_stream($name,$uid){
 if(!mv_story_archive_media_allowed($name,$uid))err('Not found',404);
 $ext=pathinfo($name,PATHINFO_EXTENSION);$audio=strlen(explode('.',$name)[0])===25;
 $types=$ext==='jpg'?['image/jpeg']:mv_story_mime($ext,$audio);
 if(!$types)err('Not found',404);mv_stream_media(mv_story_path($name),$types[0]);
}
function mv_story_path($name){
 if(!mv_story_name($name))err('Not found',404);
 return __DIR__.'/uploads/stories/'.$name;
}
// Serialize expiry cleanup with archive saves via the story row. Revoke DB
// access and enqueue cleanup atomically before unlinking bytes. A missing row never authorizes a file.
function mv_story_delete_locked($sid,$owner){
 $row=mv_db_transaction(function()use($sid,$owner){
  $s=q('SELECT id,user_id,file,music,exp FROM stories WHERE id=? FOR UPDATE',[$sid])->fetch();if(!$s||($owner!==null&&(int)$s['user_id']!==(int)$owner))return null;
  if($owner===null&&(!q('SELECT 1 FROM stories WHERE id=? AND exp<UNIX_TIMESTAMP()-600',[$sid])->fetchColumn()||q('SELECT 1 FROM mv_story_archive WHERE story_id=? AND user_id=? AND retain_until>UNIX_TIMESTAMP() FOR UPDATE',[$sid,$s['user_id']])->fetchColumn()))return null;
  q('DELETE FROM mv_story_archive WHERE story_id=?',[$sid]);q('DELETE FROM story_close_recipients WHERE story_id=?',[$sid]);q('DELETE FROM story_mentions WHERE story_id=?',[$sid]);q('DELETE FROM story_views WHERE story_id=?',[$sid]);
  try{q('DELETE FROM story_layout WHERE story_id=?',[$sid]);}catch(PDOException $e){if($e->getCode()!=='42S02')throw $e;}
  foreach([$s['file'],strpos((string)$s['music'],'u:')===0?substr($s['music'],2):null] as $name){if(mv_story_name($name))q('INSERT INTO mv_story_gc(name,next_try) VALUES(?,UNIX_TIMESTAMP()) ON DUPLICATE KEY UPDATE next_try=LEAST(next_try,VALUES(next_try))',[$name]);}
  q('DELETE FROM stories WHERE id=?',[$sid]);return $s;
 });
}
// Queue and story deletion commit together. Only server-generated media names are eligible.
function mv_story_gc_unlink($name){
 if(!mv_story_name($name))return false;$path=mv_story_path($name);$dir=dirname($path);
 clearstatcache(true,$path);if(!is_dir($dir)||!is_readable($dir)||!is_executable($dir)||is_link($path))return false;
 if(!file_exists($path))return true;if(!is_file($path))return false;
 if(@unlink($path))return true;clearstatcache(true,$path);return !is_link($path)&&!file_exists($path);
}
function mv_story_gc_one($name,$remove=null){
 if(!mv_story_name($name))return false;
 return mv_db_transaction(function()use($name,$remove){
  if(!q('SELECT 1 FROM mv_story_gc WHERE name=? AND next_try<=UNIX_TIMESTAMP() FOR UPDATE',[$name])->fetchColumn())return false;
  // Existing legacy rows may share a filename. Never delete a referenced file;
  // deleting the final reference will enqueue it again.
  if(q('SELECT 1 FROM stories WHERE file=? OR music=? LIMIT 1',[$name,'u:'.$name])->fetchColumn()){q('DELETE FROM mv_story_gc WHERE name=?',[$name]);return true;}
  if(($remove??'mv_story_gc_unlink')($name)){q('DELETE FROM mv_story_gc WHERE name=?',[$name]);return true;}
  q('UPDATE mv_story_gc SET next_try=UNIX_TIMESTAMP()+900 WHERE name=?',[$name]);return false;
 });
}
function mv_story_gc($limit=10){
 $limit=max(1,min(20,(int)$limit));
 foreach(q('SELECT name FROM mv_story_gc WHERE next_try<=UNIX_TIMESTAMP() ORDER BY next_try,name LIMIT '.$limit)->fetchAll() as $r)mv_story_gc_one($r['name']);
}
function mv_story_unlink($name){if(mv_story_name($name)){ $path=mv_story_path($name);if(!is_link($path)&&is_file($path))@unlink($path);}}
function mv_media_reference_guard($body){
 if(strpos($body,'[[img:')===0||strpos($body,'[[voice:')===0)err('Use the media uploader or forward an existing message',400);
}
function mv_group_media_allowed($name,$uid){
 if(!is_string($name)||!preg_match('/^[a-f0-9]{20}\.jpg$/D',$name))return false;
 return (bool)q('SELECT 1 FROM gmsgs x JOIN gmembers m ON m.group_id=x.group_id AND m.user_id=? WHERE x.deleted=0 AND (x.body=? OR x.body LIKE ?) LIMIT 1',[$uid,'[[img:'.$name.']]','[[img:'.$name.':%'])->fetchColumn();
}
function mv_upload_check($f,$limit){
 if(!is_array($f)||($f['error']??1)!==UPLOAD_ERR_OK||!is_string($f['tmp_name']??null)||!is_uploaded_file($f['tmp_name']))err('Invalid upload',400);
 $n=filesize($f['tmp_name']);if(!$n||$n>$limit)err('File is empty or exceeds upload limit',413);
 return (new finfo(FILEINFO_MIME_TYPE))->file($f['tmp_name']);
}
function mv_image_dimensions($w,$h,$available){
 return $w>0&&$h>0&&$w<=16000&&$h<=16000&&$w*$h<=20000000&&$w*$h*8+16000000<=$available;
}
function mv_decode_image($f,$limit){
 $mime=mv_upload_check($f,$limit);
 if(!in_array($mime,['image/jpeg','image/png','image/webp','image/gif','image/bmp'],true))err('Unsupported image format');
 if(!function_exists('imagecreatefromstring'))err('Image processing unavailable',503);
 $sz=@getimagesize($f['tmp_name']);$mem=p_size(ini_get('memory_limit'));
 if(!$sz||!mv_image_dimensions($sz[0],$sz[1],max(0,(int)($mem*.65)-memory_get_usage(true))))err('Image too large; resize it first',413);
 $im=@imagecreatefromstring(file_get_contents($f['tmp_name']));if(!$im)err('Invalid image');return $im;
}
function mv_voice_dir($create=false){
 $d=defined('VOICE_PRIVATE_DIR')?VOICE_PRIVATE_DIR:dirname(__DIR__).'/mayuric-private/voice';
 if($create&&!is_dir($d)&&!@mkdir($d,0700,true)&&!is_dir($d))err('Voice storage unavailable',503);
 $real=realpath($d);if(!$real)err('Voice storage unavailable',503);
 foreach([__DIR__,$_SERVER['DOCUMENT_ROOT']??''] as $root){
   if($root==='')continue;$root=realpath($root);
   if(!$root||$real===$root||strpos($real,rtrim($root,DIRECTORY_SEPARATOR).DIRECTORY_SEPARATOR)===0)err('Voice storage unavailable',503);
 }
 return $real;
}
function mv_media_range($range,$size){
 if($size<1)return null;if($range==='')return [0,$size-1];
 if(!preg_match('/^bytes=(\d*)-(\d*)$/D',$range,$m)||($m[1]===''&&$m[2]===''))return null;
 $start=$m[1]===''?max(0,$size-(int)$m[2]):(int)$m[1];$end=$m[1]===''||$m[2]===''?$size-1:min($size-1,(int)$m[2]);
 return $start<=$end&&$start<$size?[$start,$end]:null;
}
function mv_stream_media($path,$mime){
 if(is_link($path))err('Not found',404);
 $f=@fopen($path,'rb');if(!$f)err('Not found',404);
 $stat=fstat($f);$size=$stat['size']??0;if($size<1||($stat['mode']&0170000)!==0100000){fclose($f);err('Not found',404);}
 $range=$_SERVER['HTTP_RANGE']??'';$span=mv_media_range($range,$size);
 header('Cache-Control: private, no-store');header('X-Content-Type-Options: nosniff');header('Cross-Origin-Resource-Policy: same-origin');
 if(!$span){fclose($f);header("Content-Range: bytes */$size");http_response_code(416);exit;}
 [$start,$end]=$span;header('Content-Type: '.$mime);header('Accept-Ranges: bytes');header('Content-Disposition: inline');
 if($range!==''){http_response_code(206);header("Content-Range: bytes $start-$end/$size");}
 header('Content-Length: '.($end-$start+1));fseek($f,$start);$left=$end-$start+1;
 while($left>0&&!feof($f)&&!connection_aborted()){$b=fread($f,min(65536,$left));if($b===false||$b==='')break;echo $b;$left-=strlen($b);}fclose($f);exit;
}
function mv_story_mime($ext,$audio){
 $types=$audio?['mp3'=>['audio/mpeg'],'m4a'=>['audio/mp4','audio/x-m4a','video/mp4'],'aac'=>['audio/aac','audio/x-aac'],'ogg'=>['audio/ogg','application/ogg'],'wav'=>['audio/wav','audio/x-wav','audio/vnd.wave']]:['mp4'=>['video/mp4'],'mov'=>['video/quicktime'],'webm'=>['video/webm'],'m4v'=>['video/mp4','video/x-m4v']];
 return $types[$ext]??[];
}
function mv_story_stream($name,$uid){
 if(!mv_story_media_allowed($name,$uid))err('Not found',404);
 $ext=pathinfo($name,PATHINFO_EXTENSION);$audio=strlen(explode('.',$name)[0])===25;
 $types=$ext==='jpg'?['image/jpeg']:mv_story_mime($ext,$audio);
 if(!$types)err('Not found',404);
 mv_stream_media(mv_story_path($name),$types[0]);
}
