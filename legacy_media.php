<?php
if(!defined('MAYURIC_MEDIA')){http_response_code(404);exit;}
function mv_story_cf_list($uid){return q('SELECT a.id,a.username,a.name,a.avatar FROM story_close_friends cf JOIN users a ON a.id=cf.peer_id WHERE cf.user_id=? AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=cf.user_id AND b.blocked=cf.peer_id) OR (b.blocker=cf.peer_id AND b.blocked=cf.user_id)) ORDER BY a.username LIMIT 100',[$uid])->fetchAll();}
// Bind confirmed recipients to stable account IDs, not display names or ordering.
function mv_story_cf_token($uid,$friends){
 $ids=array_map(fn($friend)=>(string)$friend['id'],$friends);sort($ids,SORT_STRING);
 return hash('sha256',(string)$uid.':'.implode(',',$ids));
}
function mv_story_cf_confirm($uid,$friends,$token){
 if(!is_string($token)||!preg_match('/^[a-f0-9]{64}$/D',$token)||!hash_equals(mv_story_cf_token($uid,$friends),$token))err('Close Friends changed. Review the audience and retry.',409);
}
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
function mv_story_publish_attempt($raw){
 if(!is_string($raw)||!preg_match('/^[1-9][0-9]{9}:[a-f0-9]{32}$/D',$raw))err('Invalid story attempt',400);return $raw;
}
function mv_story_publish_receipt($uid,$attempt,$lock=false){
 $row=q('SELECT story_id,archive_status FROM mv_story_publish_receipts WHERE user_id=? AND attempt=?'.($lock?' FOR UPDATE':''),[$uid,$attempt])->fetch();
 return $row?['id'=>(string)$row['story_id'],'archive'=>$row['archive_status'],'attempt'=>$attempt]:null;
}
function mv_story_publish_new_attempt($attempt,$now=null){
 $now=$now??time();$issued=(int)substr($attempt,0,10);
 if($issued<$now-86400||$issued>$now+300)err('Story retry expired or device clock incorrect',409);
}
function mv_story_publish_record_locked($uid,$attempt,$sid,$archive){
 q('INSERT INTO mv_story_publish_receipts(user_id,attempt,story_id,archive_status,created) VALUES(?,?,?,?,UNIX_TIMESTAMP())',[$uid,$attempt,$sid,$archive]);
}
// Staging-only transport foundation. No staged bytes have a public media route.
function mv_story_upload_enabled(){return (string)q("SELECT v FROM settings WHERE k='mv_story_up'")->fetchColumn()==='1';}
function mv_story_upload_guard(){if(!mv_story_upload_enabled())err('Resumable Story uploads unavailable',503);}
function mv_story_upload_token($raw){if(!is_string($raw)||!preg_match('/^[a-f0-9]{32}$/D',$raw))err('Invalid upload ID',400);return $raw;}
function mv_story_upload_digest($raw){if(!is_string($raw)||!preg_match('/^[a-f0-9]{64}$/D',$raw))err('Invalid upload digest',400);return $raw;}
function mv_story_upload_number($raw,$min,$max){if(!is_int($raw)||$raw<$min||$raw>$max)err('Invalid upload size or offset',400);return $raw;}
function mv_story_upload_state($row){return ['id'=>$row['id'],'attempt'=>$row['attempt'],'slot'=>$row['slot'],'kind'=>$row['kind'],'total'=>(int)$row['total'],'received'=>(int)$row['received'],'expires'=>(int)$row['expires'],'complete'=>(int)$row['received']===(int)$row['total'],'chunk_bytes'=>524288];}
function mv_story_upload_init($uid,$in){
 mv_story_upload_guard();$attempt=mv_story_publish_attempt($in['attempt']??null);mv_story_publish_new_attempt($attempt);
 $slot=$in['slot']??null;$kind=$in['kind']??null;
 if($slot==='audio'&&$kind==='aud')$max=6000000;elseif($slot==='media'&&$kind==='img')$max=10000000;elseif($slot==='media'&&$kind==='vid')$max=45000000;else err('Invalid upload slot',400);
 $total=mv_story_upload_number($in['total']??null,1,$max);$digest=mv_story_upload_digest($in['digest']??null);
 return mv_db_transaction(function()use($uid,$attempt,$slot,$kind,$total,$digest){
  mv_lock_accounts($uid);
  // Serialize reservations globally. Count reserved bytes, not only uploaded bytes.
  if(!q("SELECT k FROM settings WHERE k='mv_story_up_lock' FOR UPDATE")->fetchColumn())err('Upload storage unavailable',503);
  $row=q('SELECT * FROM mv_story_uploads WHERE user_id=? AND attempt=? AND slot=? FOR UPDATE',[$uid,$attempt,$slot])->fetch();
  if($row){if((int)$row['expires']<=time())err('Upload expired',410);if($row['kind']!==$kind||(int)$row['total']!==$total||!hash_equals($row['digest'],$digest))err('Upload metadata changed',409);return mv_story_upload_state($row);}
  if(mv_story_publish_receipt($uid,$attempt,true))err('Story already published',409);
  // Reclaim this owner's expired reservations without waiting for tray/cron cleanup.
  q('DELETE FROM mv_story_uploads WHERE user_id=? AND expires<=UNIX_TIMESTAMP()',[$uid]);
  $usage=q('SELECT COUNT(*) n,COALESCE(SUM(total),0) bytes FROM mv_story_uploads WHERE user_id=?',[$uid])->fetch();
  if((int)$usage['n']>=2||(int)$usage['bytes']+$total>51000000)err('Cancel an existing upload before starting another',409);
  if((int)q('SELECT COALESCE(SUM(total),0) FROM mv_story_uploads')->fetchColumn()+$total>512000000)err('Upload storage busy',503);
  $id=bin2hex(random_bytes(16));$expires=(int)substr($attempt,0,10)+86400;
  q('INSERT INTO mv_story_uploads(id,user_id,attempt,slot,kind,total,digest,expires) VALUES(?,?,?,?,?,?,?,?)',[$id,$uid,$attempt,$slot,$kind,$total,$digest,$expires]);
  return mv_story_upload_state(['id'=>$id,'attempt'=>$attempt,'slot'=>$slot,'kind'=>$kind,'total'=>$total,'received'=>0,'expires'=>$expires]);
 });
}
function mv_story_upload_owned($uid,$id,$lock=false){
 $row=q('SELECT * FROM mv_story_uploads WHERE id=? AND user_id=?'.($lock?' FOR UPDATE':''),[$id,$uid])->fetch();
 if(!$row)err('Upload not found',404);if((int)$row['expires']<=time())err('Upload expired',410);return $row;
}
function mv_story_upload_status($uid,$raw){mv_story_upload_guard();return mv_story_upload_state(mv_story_upload_owned($uid,mv_story_upload_token($raw)));}
function mv_story_upload_chunk($uid,$in){
 mv_story_upload_guard();$id=mv_story_upload_token($in['id']??null);$offset=mv_story_upload_number($in['offset']??null,0,45000000);
 if($offset%524288!==0)err('Invalid chunk boundary',400);
 $digest=mv_story_upload_digest($in['digest']??null);$encoded=$in['bytes']??null;
 if(!is_string($encoded)||strlen($encoded)>699052)err('Invalid chunk size',400);
 $bytes=base64_decode($encoded,true);if($bytes===false||strlen($bytes)<1||strlen($bytes)>524288||!hash_equals($digest,hash('sha256',$bytes)))err('Chunk integrity check failed',400);
 return mv_db_transaction(function()use($uid,$id,$offset,$digest,$bytes){
  mv_lock_accounts($uid);$row=mv_story_upload_owned($uid,$id,true);$total=(int)$row['total'];$received=(int)$row['received'];
  if($offset>=$total||strlen($bytes)!==min(524288,$total-$offset))err('Invalid chunk length',400);
  $part=intdiv($offset,524288);
  if($offset<$received){$old=q('SELECT digest FROM mv_story_upload_chunks WHERE upload_id=? AND part=?',[$id,$part])->fetchColumn();if(!$old||!hash_equals($old,$digest))err('Chunk differs from committed data',409);return mv_story_upload_state($row);}
  if($offset!==$received)err('Chunk out of order; check upload status',409);
  q('INSERT INTO mv_story_upload_chunks(upload_id,part,digest,bytes) VALUES(?,?,?,?)',[$id,$part,$digest,$bytes]);
  $row['received']=$received+strlen($bytes);q('UPDATE mv_story_uploads SET received=? WHERE id=?',[$row['received'],$id]);return mv_story_upload_state($row);
 });
}
// Assembled bytes are never accepted from a caller-supplied filesystem path.
// The server owns an unlinked-on-close temporary file, outside the web root.
function mv_story_upload_temp(){
 $tmp=tmpfile();if(!$tmp)err('Temporary upload storage unavailable',503);
 $path=realpath(stream_get_meta_data($tmp)['uri']);if(!$path){fclose($tmp);err('Temporary upload storage unavailable',503);}
 foreach([__DIR__,$_SERVER['DOCUMENT_ROOT']??''] as $root){if($root==='')continue;$real=realpath($root);if(!$real||$path===$real||strpos($path,rtrim($real,DIRECTORY_SEPARATOR).DIRECTORY_SEPARATOR)===0){fclose($tmp);err('Temporary upload storage is not private',503);}}
 if(!@chmod($path,0600)){fclose($tmp);err('Temporary upload permissions unavailable',503);}return $tmp;
}
function mv_story_upload_assert_locked($uid,$id,$attempt,$slot,$kind){
 $row=mv_story_upload_owned($uid,$id,true);
 if($row['attempt']!==$attempt||$row['slot']!==$slot||$row['kind']!==$kind)err('Upload does not belong to this Story attempt',409);
 if((int)$row['received']!==(int)$row['total'])err('Upload incomplete',409);return $row;
}
function mv_story_upload_assemble($uid,$raw,$attempt,$slot,$kind){
 mv_story_upload_guard();$id=mv_story_upload_token($raw);$attempt=mv_story_publish_attempt($attempt);
 $tmp=mv_story_upload_temp();
 try{$row=mv_db_transaction(function()use($uid,$id,$attempt,$slot,$kind,$tmp){
  mv_lock_accounts($uid);$row=mv_story_upload_assert_locked($uid,$id,$attempt,$slot,$kind);$total=(int)$row['total'];$ctx=hash_init('sha256');$written=0;
  // Fetch one bounded part at a time instead of buffering the whole video in PHP.
  for($part=0;$written<$total;$part++){
   $chunk=q('SELECT digest,bytes FROM mv_story_upload_chunks WHERE upload_id=? AND part=?',[$id,$part])->fetch();
   if(!$chunk||!is_string($chunk['bytes'])||strlen($chunk['bytes'])!==min(524288,$total-$written)||!hash_equals($chunk['digest'],hash('sha256',$chunk['bytes'])))err('Stored chunk integrity check failed',409);
   $bytes=$chunk['bytes'];if(fwrite($tmp,$bytes)!==strlen($bytes))err('Temporary upload write failed',503);hash_update($ctx,$bytes);$written+=strlen($bytes);
  }
  if($written!==$total||!hash_equals($row['digest'],hash_final($ctx)))err('Whole-file checksum mismatch',409);return $row;
 },1);}catch(Throwable $e){fclose($tmp);throw $e;}
 if(!fflush($tmp)||!rewind($tmp)){fclose($tmp);err('Temporary upload read failed',503);}return ['handle'=>$tmp,'id'=>$id,'digest'=>$row['digest'],'total'=>(int)$row['total'],'slot'=>$slot,'kind'=>$kind];
}
function mv_story_upload_recheck_locked($uid,$attempt,$stage){
 $row=mv_story_upload_assert_locked($uid,$stage['id'],$attempt,$stage['slot'],$stage['kind']);
 if((int)$row['total']!==$stage['total']||!hash_equals($row['digest'],$stage['digest']))err('Upload changed during publication',409);
}
function mv_story_input_path($f,$stage,$limit){
 if($stage===null){$mime=mv_upload_check($f,$limit);return [$f['tmp_name'],$mime];}
 if(!is_resource($stage['handle']))err('Invalid assembled upload',500);
 $path=stream_get_meta_data($stage['handle'])['uri'];$n=fstat($stage['handle'])['size']??0;
 if($n<1||$n>$limit||$n!==$stage['total'])err('File is empty or exceeds upload limit',413);
 return [$path,(new finfo(FILEINFO_MIME_TYPE))->file($path)];
}
function mv_story_input_save($f,$stage,$dest){
 if($stage===null)return move_uploaded_file($f['tmp_name'],$dest);
 $src=$stage['handle'];if(!rewind($src))return false;$out=@fopen($dest,'xb');if(!$out)return false;
 try{return stream_copy_to_stream($src,$out)===$stage['total']&&fflush($out);}finally{fclose($out);}
}
function mv_story_upload_cancel($uid,$raw){
 mv_story_upload_guard();$id=mv_story_upload_token($raw);
 mv_db_transaction(function()use($uid,$id){mv_lock_accounts($uid);q('DELETE FROM mv_story_uploads WHERE id=? AND user_id=?',[$id,$uid]);});
}
function mv_story_upload_cancel_attempt($uid,$raw){
 $attempt=mv_story_publish_attempt($raw);
 return mv_db_transaction(function()use($uid,$attempt){mv_lock_accounts($uid);$receipt=mv_story_publish_receipt($uid,$attempt,true);q('DELETE FROM mv_story_uploads WHERE user_id=? AND attempt=?',[$uid,$attempt]);return ['ok'=>1,'receipt'=>$receipt];});
}
function mv_story_upload_prune($limit=5){$limit=max(1,min(10,(int)$limit));q('DELETE FROM mv_story_uploads WHERE expires<=UNIX_TIMESTAMP() ORDER BY expires,id LIMIT '.$limit);}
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
// Highlights are explicit publication of retained Public-audience stories only.
// Never use the active Story visibility gate to authorize expired highlight media.
function mv_story_highlights_enabled(){return mv_story_archive_enabled()&&(string)q("SELECT v FROM settings WHERE k='mv_story_hl'")->fetchColumn()==='1';}
function mv_story_highlight_profile_gate($uid){
 $u=(int)$uid;
 return "(h.user_id=$u OR a.priv=0 OR EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=$u AND f.followee_id=h.user_id AND f.status=1)) AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=$u AND b.blocked=h.user_id) OR (b.blocker=h.user_id AND b.blocked=$u))";
}
function mv_story_highlight_join(){
 return ' JOIN mv_story_highlight_items hi ON hi.highlight_id=h.id JOIN stories s ON s.id=hi.story_id AND s.user_id=h.user_id AND s.audience=2 JOIN mv_story_archive r ON r.story_id=s.id AND r.user_id=s.user_id AND r.retain_until>UNIX_TIMESTAMP() JOIN users a ON a.id=h.user_id ';
}
function mv_story_highlights_list($uid,$owner){
 if(!mv_story_highlights_enabled())return [];
 $out=[];
 // Owner may manage an empty collection; other viewers see only eligible items.
 if($uid===$owner)foreach(q('SELECT h.id,h.title,h.cover,h.version,EXISTS(SELECT 1 FROM mv_story_highlight_covers c WHERE c.highlight_id=h.id) custom_cover FROM mv_story_highlights h WHERE h.user_id=? ORDER BY h.sort_pos,h.id DESC LIMIT 20',[$owner])->fetchAll() as $h){$h['id']=(string)$h['id'];$h['cover']=(string)$h['cover'];$h['custom_cover']=(bool)$h['custom_cover'];$h['items']=[];$out[$h['id']]=$h;}
 foreach(q('SELECT h.id,h.title,h.cover,h.version,EXISTS(SELECT 1 FROM mv_story_highlight_covers c WHERE c.highlight_id=h.id) custom_cover,s.id story_id,s.kind,s.text,s.bg,s.created,r.retain_until FROM mv_story_highlights h'.mv_story_highlight_join().' WHERE h.user_id=? AND '.mv_story_highlight_profile_gate($uid).' ORDER BY h.sort_pos,h.id DESC,hi.pos',[$owner])->fetchAll() as $row){
  $key=(string)$row['id'];if(!isset($out[$key]))$out[$key]=['id'=>$key,'title'=>$row['title'],'cover'=>(string)$row['cover'],'custom_cover'=>(bool)$row['custom_cover'],'items'=>[]];
  $out[$key]['items'][]=['id'=>(string)$row['story_id'],'kind'=>$row['kind'],'text'=>$row['text'],'bg'=>(int)$row['bg'],'created'=>(int)$row['created'],'retain_until'=>(int)$row['retain_until']];
 }
 foreach($out as &$h){if(!in_array($h['cover'],array_column($h['items'],'id'),true))$h['cover']=$h['items'][0]['id']??null;}unset($h);
 return array_values($out);
}
function mv_story_highlight_version($raw){if(!is_string($raw)||!preg_match('/^[a-f0-9]{32}$/D',$raw))err('Invalid highlight version',400);return $raw;}
function mv_story_highlight_cover_encode($raw){
 if(!is_string($raw)||strlen($raw)>140000||strlen($raw)<4)err('Invalid cover image',400);
 $bytes=base64_decode($raw,true);if($bytes===false||strlen($bytes)>100000)err('Invalid cover image',400);
 if(!function_exists('imagecreatefromstring'))err('Image processing unavailable',503);
 $size=@getimagesizefromstring($bytes);if(!$size||$size[0]!==256||$size[1]!==256||$size[2]!==IMAGETYPE_JPEG)err('Cover must be a 256px square JPEG',400);
 $image=@imagecreatefromstring($bytes);if(!$image)err('Invalid cover image',400);
 ob_start();try{$ok=imagejpeg($image,null,84);$jpeg=ob_get_contents();}finally{ob_end_clean();imagedestroy($image);}
 if(!$ok||!is_string($jpeg)||strlen($jpeg)>100000)err('Cover processing failed',400);return $jpeg;
}
function mv_story_highlight_cover($uid,$id){
 if(!mv_story_highlights_enabled())return null;
 $row=q('SELECT c.jpeg FROM mv_story_highlights h'.mv_story_highlight_join().' JOIN mv_story_highlight_covers c ON c.highlight_id=h.id WHERE h.id=? AND '.mv_story_highlight_profile_gate($uid).' LIMIT 1',[$id])->fetchColumn();
 return is_string($row)&&strlen($row)<=100000?$row:null;
}
function mv_story_highlight_reorder($uid,$in){
 if(!mv_story_highlights_enabled())err('Highlights unavailable',503);
 $parse=function($raw){if(!is_array($raw)||array_values($raw)!==$raw||count($raw)>20)err('Invalid highlight order',400);$ids=array_map(fn($x)=>p_comment_id($x),$raw);if(count(array_unique($ids))!==count($ids))err('Duplicate highlights',400);return $ids;};
 $ids=$parse($in['ids']??null);$expected=$parse($in['expected']??null);
 return mv_db_transaction(function()use($uid,$ids,$expected){
  mv_lock_accounts($uid);$current=array_map('intval',q('SELECT id FROM mv_story_highlights WHERE user_id=? ORDER BY sort_pos,id DESC FOR UPDATE',[$uid])->fetchAll(PDO::FETCH_COLUMN));
  if($current!==$expected)err('Highlight order changed. Refresh and try again.',409);$sorted=$ids;$compare=$current;sort($sorted,SORT_NUMERIC);sort($compare,SORT_NUMERIC);if($sorted!==$compare)err('Invalid highlight order',400);
  foreach($ids as $pos=>$id)q('UPDATE mv_story_highlights SET sort_pos=? WHERE id=? AND user_id=?',[$pos+1,$id,$uid]);return ['ok'=>1];
 });
}
function mv_story_highlight_save($uid,$in){
 if(!mv_story_highlights_enabled())err('Highlights unavailable',503);
 $id=p_comment_id($in['id']??0,true);$version=$id?mv_story_highlight_version($in['version']??null):null;
 $title=$in['title']??null;if(!is_string($title)||!mb_check_encoding($title,'UTF-8')||mb_strlen(trim($title))<1||mb_strlen(trim($title))>40||preg_match('/[\x00-\x1f\x7f]/u',$title))err('Enter a highlight title (1–40 characters)',400);$title=trim($title);
 $raw=$in['stories']??null;if(!is_array($raw)||array_values($raw)!==$raw||count($raw)<1||count($raw)>20)err('Select 1–20 stories',400);
 $ids=array_map(fn($x)=>p_comment_id($x),$raw);if(count(array_unique($ids))!==count($ids))err('Duplicate stories',400);
 $cover=p_comment_id($in['cover']??null);if(!in_array($cover,$ids,true))err('Choose a cover from selected stories',400);
 $mode=$in['cover_mode']??'keep';if(!in_array($mode,['keep','story','custom'],true))err('Invalid cover mode',400);$jpeg=$mode==='custom'?mv_story_highlight_cover_encode($in['cover_jpeg']??null):null;
 return mv_db_transaction(function()use($uid,$id,$version,$title,$ids,$cover,$mode,$jpeg){
  global $db;mv_lock_accounts($uid);
  // Lock stories in canonical order, matching archive removal/expiry cleanup.
  $sorted=$ids;sort($sorted,SORT_NUMERIC);
  foreach($sorted as $sid){if(!q('SELECT id FROM stories WHERE id=? AND user_id=? AND audience=2 FOR UPDATE',[$sid,$uid])->fetchColumn()||!q('SELECT 1 FROM mv_story_archive WHERE story_id=? AND user_id=? AND retain_until>UNIX_TIMESTAMP() FOR UPDATE',[$sid,$uid])->fetchColumn())err('A selected public story is unavailable',409);}
  $next=bin2hex(random_bytes(16));
  if($id){$current=q('SELECT version FROM mv_story_highlights WHERE id=? AND user_id=? FOR UPDATE',[$id,$uid])->fetchColumn();if(!$current)err('Highlight unavailable',404);if(!hash_equals($current,$version))err('Highlight changed. Refresh and try again.',409);q('UPDATE mv_story_highlights SET title=?,cover=?,version=? WHERE id=?',[$title,$cover,$next,$id]);q('DELETE FROM mv_story_highlight_items WHERE highlight_id=?',[$id]);}
  else{if((int)q('SELECT COUNT(*) FROM mv_story_highlights WHERE user_id=?',[$uid])->fetchColumn()>=20)err('Highlight limit reached',409);q('INSERT INTO mv_story_highlights(user_id,title,cover,version) VALUES(?,?,?,?)',[$uid,$title,$cover,$next]);$id=(int)$db->lastInsertId();}
  foreach($ids as $pos=>$sid)q('INSERT INTO mv_story_highlight_items(highlight_id,story_id,pos) VALUES(?,?,?)',[$id,$sid,$pos]);
  if($mode==='story')q('DELETE FROM mv_story_highlight_covers WHERE highlight_id=?',[$id]);elseif($mode==='custom')q('INSERT INTO mv_story_highlight_covers(highlight_id,jpeg) VALUES(?,?) ON DUPLICATE KEY UPDATE jpeg=VALUES(jpeg)',[$id,$jpeg]);
  return ['id'=>(string)$id,'version'=>$next];
 });
}
function mv_story_highlight_delete($uid,$id,$version){
 if(!mv_story_highlights_enabled())err('Highlights unavailable',503);$version=mv_story_highlight_version($version);
 mv_db_transaction(function()use($uid,$id,$version){mv_lock_accounts($uid);$current=q('SELECT version FROM mv_story_highlights WHERE id=? AND user_id=? FOR UPDATE',[$id,$uid])->fetchColumn();if(!$current)err('Highlight unavailable',404);if(!hash_equals($current,$version))err('Highlight changed. Refresh and try again.',409);q('DELETE FROM mv_story_highlights WHERE id=? AND user_id=?',[$id,$uid]);});
}
function mv_story_highlight_detach_locked($sid){
 // Removing a private archive receipt revokes its public highlight membership too.
 $affected=q('SELECT highlight_id FROM mv_story_highlight_items WHERE story_id=? ORDER BY highlight_id',[$sid])->fetchAll(PDO::FETCH_COLUMN);
 q('UPDATE mv_story_highlights h JOIN mv_story_highlight_items hi ON hi.highlight_id=h.id SET h.version=REPLACE(UUID(),"-","") WHERE hi.story_id=?',[$sid]);
 q('DELETE FROM mv_story_highlight_items WHERE story_id=?',[$sid]);
 foreach($affected as $id)q('DELETE FROM mv_story_highlight_covers WHERE highlight_id=? AND NOT EXISTS(SELECT 1 FROM mv_story_highlight_items WHERE highlight_id=?)',[$id,$id]);
}
// Call only after authorizing the story itself; do not expose unverified layout keys.
function mv_story_mention_names($uid,$sid){
 $u=(int)$uid;
 return q('SELECT x.username FROM story_mentions m JOIN users x ON x.id=m.user_id JOIN stories s ON s.id=m.story_id WHERE m.story_id=? AND (x.id='.$u.' OR x.priv=0 OR EXISTS(SELECT 1 FROM follows f WHERE f.follower_id='.$u.' AND f.followee_id=x.id AND f.status=1)) AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker='.$u.' AND b.blocked=x.id) OR (b.blocker=x.id AND b.blocked='.$u.') OR (b.blocker=s.user_id AND b.blocked=x.id) OR (b.blocker=x.id AND b.blocked=s.user_id)) ORDER BY x.id LIMIT 5',[$sid])->fetchAll(PDO::FETCH_COLUMN);
}
function mv_story_highlight_mentions($uid,$id,$sid){
 if(!mv_story_highlight_item($uid,$id,$sid))return [];
 return mv_story_mention_names($uid,$sid);
}
// Only currently visible active public-account Stories contribute to music discovery.
function mv_story_trending_music($uid){
 return q('SELECT s.music id,MIN(s.mt) mt,COUNT(*) c FROM stories s JOIN users u ON u.id=s.user_id WHERE s.audience=2 AND u.priv=0 AND s.music IS NOT NULL AND s.music NOT LIKE "u:%" AND s.created>UNIX_TIMESTAMP()-604800 AND '.mv_story_visible($uid).' GROUP BY s.music ORDER BY c DESC,s.music LIMIT 10')->fetchAll();
}
function mv_story_view_write($uid,$sid,$like=null,$toggle=false){
 return mv_db_transaction(function()use($uid,$sid,$like,$toggle){
  $owner=q('SELECT user_id FROM stories WHERE id=?',[$sid])->fetchColumn();if(!$owner)err('Story unavailable',404);
  mv_lock_accounts($uid,(int)$owner);
  $s=q('SELECT s.user_id FROM stories s WHERE s.id=? AND '.mv_story_visible($uid).' FOR UPDATE',[$sid])->fetch();
  if(!$s)err('Story unavailable',404);
  if((int)$s['user_id']===(int)$uid){if($toggle||$like!==null)err('Cannot like your own Story',400);return ['ok'=>1];}
  if(!$toggle&&$like===null){q('INSERT IGNORE INTO story_views(story_id,user_id,owner,t) VALUES(?,?,?,UNIX_TIMESTAMP())',[$sid,$uid,(int)$s['user_id']]);return ['ok'=>1];}
  $old=(int)q('SELECT liked FROM story_views WHERE story_id=? AND user_id=? FOR UPDATE',[$sid,$uid])->fetchColumn();
  $on=(int)($toggle?!$old:$like);q('INSERT INTO story_views(story_id,user_id,owner,t,liked) VALUES(?,?,?,UNIX_TIMESTAMP(),?) ON DUPLICATE KEY UPDATE liked=VALUES(liked)',[$sid,$uid,(int)$s['user_id'],$on]);return ['liked'=>$on];
 });
}
function mv_story_active_state($uid,$sid){
 $s=q('SELECT s.id,s.user_id,EXISTS(SELECT 1 FROM story_views v WHERE v.story_id=s.id AND v.user_id=?) seen,COALESCE((SELECT liked FROM story_views v WHERE v.story_id=s.id AND v.user_id=?),0) liked FROM stories s WHERE s.id=? AND '.mv_story_visible($uid),[$uid,$uid,$sid])->fetch();
 if(!$s)return null;
 $result=['id'=>(string)$s['id'],'seen'=>(int)$s['seen'],'liked'=>(int)$s['liked'],'ment'=>mv_story_mention_names($uid,$sid)];
 if((int)$s['user_id']===(int)$uid){$counts=q('SELECT COUNT(*) views,COALESCE(SUM(liked=1),0) likes FROM story_views WHERE story_id=?',[$sid])->fetch();$result['views']=(int)$counts['views'];$result['likes']=(int)$counts['likes'];}
 return $result;
}
function mv_story_highlight_item($uid,$id,$sid){
 if(!mv_story_highlights_enabled())return null;
 $row=q('SELECT s.id,s.kind,s.text,s.bg,s.created,s.music,s.mt,s.file,r.retain_until FROM mv_story_highlights h'.mv_story_highlight_join().' WHERE h.id=? AND s.id=? AND '.mv_story_highlight_profile_gate($uid).' LIMIT 1',[$id,$sid])->fetch();
 if(!$row)return null;
 $row['id']=(string)$row['id'];$row['bg']=(int)$row['bg'];$row['retain_until']=(int)$row['retain_until'];
 return $row;
}
function mv_story_highlight_audio($uid,$id,$sid){
 $row=mv_story_highlight_item($uid,$id,$sid);if(!$row)return null;
 $music=(string)$row['music'];if(strpos($music,'u:')!==0)return null;$name=substr($music,2);
 return mv_story_name($name)&&strlen(explode('.',$name)[0])===25&&mv_story_mime(pathinfo($name,PATHINFO_EXTENSION),true)?$name:null;
}
function mv_story_highlight_audio_stream($uid,$id,$sid){
 $name=mv_story_highlight_audio($uid,$id,$sid);if(!$name)err('Not found',404);
 mv_stream_media(mv_story_path($name),mv_story_mime(pathinfo($name,PATHINFO_EXTENSION),true)[0]);
}
function mv_story_highlight_media($uid,$id,$sid){
 if(!mv_story_highlights_enabled())return null;
 $row=q('SELECT s.file,s.kind FROM mv_story_highlights h'.mv_story_highlight_join().' WHERE h.id=? AND s.id=? AND '.mv_story_highlight_profile_gate($uid).' LIMIT 1',[$id,$sid])->fetch();
 return $row&&mv_story_name($row['file'])&&in_array($row['kind'],['img','vid'],true)?$row:null;
}
function mv_story_highlight_stream($uid,$id,$sid){
 $row=mv_story_highlight_media($uid,$id,$sid);if(!$row)err('Not found',404);
 $name=$row['file'];$ext=pathinfo($name,PATHINFO_EXTENSION);$types=$row['kind']==='img'&&$ext==='jpg'?['image/jpeg']:($row['kind']==='vid'?mv_story_mime($ext,false):[]);
 if(!$types)err('Not found',404);mv_stream_media(mv_story_path($name),$types[0]);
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
// Shared row deletion requires a caller-owned transaction and locked Story row.
function mv_story_delete_row_locked($s){
 global $db;if(!$db->inTransaction())throw new LogicException('Story deletion requires transaction');$sid=(int)$s['id'];
  mv_story_highlight_detach_locked($sid);q('DELETE FROM mv_story_archive WHERE story_id=?',[$sid]);q('DELETE FROM story_close_recipients WHERE story_id=?',[$sid]);q('DELETE FROM story_mentions WHERE story_id=?',[$sid]);q('DELETE FROM story_views WHERE story_id=?',[$sid]);
  try{q('DELETE FROM story_layout WHERE story_id=?',[$sid]);}catch(PDOException $e){if($e->getCode()!=='42S02')throw $e;}
  foreach([$s['file'],strpos((string)$s['music'],'u:')===0?substr($s['music'],2):null] as $name){if(mv_story_name($name))q('INSERT INTO mv_story_gc(name,next_try) VALUES(?,UNIX_TIMESTAMP()) ON DUPLICATE KEY UPDATE next_try=LEAST(next_try,VALUES(next_try))',[$name]);}
  q("DELETE FROM notifs WHERE type='smention' AND actor=? AND data=?",[$s['user_id'],(string)$sid]);
  q('DELETE FROM stories WHERE id=?',[$sid]);return $s;
}
function mv_story_delete_locked($sid,$owner){
 return mv_db_transaction(function()use($sid,$owner){
  $s=q('SELECT id,user_id,file,music,exp FROM stories WHERE id=? FOR UPDATE',[$sid])->fetch();if(!$s||($owner!==null&&(int)$s['user_id']!==(int)$owner))return null;
  if($owner===null&&(!q('SELECT 1 FROM stories WHERE id=? AND exp<UNIX_TIMESTAMP()-600',[$sid])->fetchColumn()||q('SELECT 1 FROM mv_story_archive WHERE story_id=? AND user_id=? AND retain_until>UNIX_TIMESTAMP() FOR UPDATE',[$sid,$s['user_id']])->fetchColumn()))return null;
  return mv_story_delete_row_locked($s);
 });
}
function mv_story_cleanup_batch($limit=50){
 $limit=max(1,min(50,(int)$limit));$removed=0;
 foreach(q('SELECT s.id FROM stories s WHERE s.exp<UNIX_TIMESTAMP()-600 AND NOT EXISTS(SELECT 1 FROM mv_story_archive r WHERE r.story_id=s.id AND r.user_id=s.user_id AND r.retain_until>UNIX_TIMESTAMP()) ORDER BY s.exp,s.id LIMIT '.$limit)->fetchAll() as $row)if(mv_story_delete_locked((int)$row['id'],null))$removed++;
 mv_story_gc(10);mv_story_upload_prune(5);
 $receipts=q('DELETE FROM mv_story_publish_receipts WHERE created<UNIX_TIMESTAMP()-604800 ORDER BY created LIMIT 100')->rowCount();
 $views=q('DELETE FROM story_views WHERE t<UNIX_TIMESTAMP()-2592000 ORDER BY t LIMIT 500')->rowCount();
 return ['expired_stories'=>$removed,'expired_receipts'=>$receipts,'old_views'=>$views,'gc_pending'=>(int)q('SELECT COUNT(*) FROM mv_story_gc')->fetchColumn()];
}
// Only for externally deleted, frozen, never-reused identities. No account deletion API.
function mv_story_deleted_guard($target,$lock=false){
 if(PHP_SAPI!=='cli'||!is_int($target)||$target<1)throw new RuntimeException('Invalid deleted-account cleanup context');
 if(q('SELECT 1 FROM users WHERE id=?'.($lock?' FOR UPDATE':''),[$target])->fetchColumn())throw new RuntimeException('Account still exists; no changes made');
}
function mv_story_deleted_preview($target){
 mv_story_deleted_guard($target);$counts=[];
 foreach(['stories','mv_story_archive','mv_story_highlights','mv_story_uploads','mv_story_publish_receipts','story_mentions','story_close_recipients'] as $table)$counts[$table]=(int)q('SELECT COUNT(*) FROM '.$table.' WHERE user_id=?',[$target])->fetchColumn();
 $counts['story_views']=(int)q('SELECT COUNT(*) FROM story_views WHERE user_id=? OR owner=?',[$target,$target])->fetchColumn();
 $counts['story_close_friends']=(int)q('SELECT COUNT(*) FROM story_close_friends WHERE user_id=? OR peer_id=?',[$target,$target])->fetchColumn();
 return ['user_id'=>$target,'direct_rows'=>$counts,'estimate'=>true,'other_legacy_data_not_in_scope'=>true];
}
function mv_story_deleted_batch($target,$limit=50){
 mv_story_deleted_guard($target);$limit=max(1,min(50,(int)$limit));
 return mv_db_transaction(function()use($target,$limit){
  mv_story_deleted_guard($target,true);
  $rows=q('SELECT id,user_id,file,music,exp FROM stories WHERE user_id=? ORDER BY id LIMIT '.$limit.' FOR UPDATE',[$target])->fetchAll();
  foreach($rows as $s)mv_story_delete_row_locked($s);
  if(q('SELECT 1 FROM stories WHERE user_id=? LIMIT 1',[$target])->fetchColumn())return ['deleted_stories'=>count($rows),'complete'=>false];
  // FK cascades remove owned cover bytes, membership and staged chunk bytes.
  foreach(['mv_story_archive','mv_story_highlights','mv_story_uploads','mv_story_publish_receipts','story_mentions','story_close_recipients'] as $table)q('DELETE FROM '.$table.' WHERE user_id=?',[$target]);
  q('DELETE FROM story_views WHERE user_id=? OR owner=?',[$target,$target]);
  q('DELETE FROM story_close_friends WHERE user_id=? OR peer_id=?',[$target,$target]);
  q("DELETE FROM notifs WHERE type='smention' AND (user_id=? OR actor=?)",[$target,$target]);
  q('DELETE FROM settings WHERE k=?',[mv_story_archive_auto_key($target)]);
  return ['deleted_stories'=>count($rows),'complete'=>true];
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
 if(is_array($f)&&in_array($f['error']??null,[UPLOAD_ERR_INI_SIZE,UPLOAD_ERR_FORM_SIZE],true))err('File exceeds hosting upload limit',413);
 if(is_array($f)&&($f['error']??null)===UPLOAD_ERR_PARTIAL)err('Upload incomplete. Retry the file.',400);
 if(is_array($f)&&in_array($f['error']??null,[UPLOAD_ERR_NO_TMP_DIR,UPLOAD_ERR_CANT_WRITE],true))err('Upload storage temporarily unavailable',503);
 if(!is_array($f)||($f['error']??1)!==UPLOAD_ERR_OK||!is_string($f['tmp_name']??null)||!is_uploaded_file($f['tmp_name']))err('Invalid upload',400);
 $n=filesize($f['tmp_name']);if(!$n||$n>$limit)err('File is empty or exceeds upload limit',413);
 return (new finfo(FILEINFO_MIME_TYPE))->file($f['tmp_name']);
}
function mv_image_dimensions($w,$h,$available){
 return $w>0&&$h>0&&$w<=16000&&$h<=16000&&$w*$h<=20000000&&$w*$h*8+16000000<=$available;
}
function mv_decode_image($f,$limit){
 $mime=mv_upload_check($f,$limit);return mv_decode_image_path($f['tmp_name'],$mime);
}
function mv_decode_image_path($path,$mime){
 if(!in_array($mime,['image/jpeg','image/png','image/webp','image/gif','image/bmp'],true))err('Unsupported image format');
 if(!function_exists('imagecreatefromstring'))err('Image processing unavailable',503);
 $sz=@getimagesize($path);$mem=p_size(ini_get('memory_limit'));
 if(!$sz||!mv_image_dimensions($sz[0],$sz[1],max(0,(int)($mem*.65)-memory_get_usage(true))))err('Image too large; resize it first',413);
 $im=@imagecreatefromstring(file_get_contents($path));if(!$im)err('Invalid image');return $im;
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
// Bounded ISO BMFF / QuickTime structural inspection, not a codec decoder.
function mv_story_bmff_inspect($path){
 $f=@fopen($path,'rb');if(!$f)return null;
 try{
  $stat=fstat($f);$size=$stat['size']??0;if($size<16||$size>45000000)return null;
  $budget=8192;
  $read=function($at,$length)use($f,$size){if($at<0||$length<1||$at>$size-$length||fseek($f,$at)!==0)return null;$b=fread($f,$length);return is_string($b)&&strlen($b)===$length?$b:null;};
  $uint64=function($b){$v=unpack('Nhi/Nlo',$b);if($v['hi']>0x1fffff)return null;return $v['hi']*4294967296+$v['lo'];};
  $boxes=function($start,$end)use($read,$uint64,&$budget){
   $out=[];$at=$start;while($at<$end){
    if(--$budget<0||$end-$at<8)return null;$b=$read($at,8);if($b===null)return null;$v=unpack('Nsize/a4type',$b);$n=$v['size'];$head=8;
    if($n===1){$b=$read($at+8,8);if($b===null)return null;$n=$uint64($b);$head=16;}
    elseif($n===0)$n=$end-$at;
    if($n===null||$n<$head||$n>$end-$at)return null;
    $out[]=['type'=>$v['type'],'start'=>$at+$head,'end'=>$at+$n];$at+=$n;
   }return $out;
  };
  $duration=function($box)use($read,$uint64){
   $len=$box['end']-$box['start'];if($len<20)return null;$b=$read($box['start'],min(32,$len));if($b===null)return null;$version=ord($b[0]);
   if($version===0){$v=unpack('Nscale/Nduration',substr($b,12,8));$ticks=$v['duration'];}
   elseif($version===1&&strlen($b)>=32){$v=unpack('Nscale',substr($b,20,4));$ticks=$uint64(substr($b,24,8));}
   else return null;
   if(!$v['scale']||$ticks===null||$ticks<=0)return null;return $ticks/$v['scale'];
  };
  $root=$boxes(0,$size);if($root===null)return null;$moov=null;$mdat=false;
  foreach($root as $box){if($box['type']==='moof')return null;if($box['type']==='moov'){if($moov!==null)return null;$moov=$box;}if($box['type']==='mdat'&&$box['end']>$box['start'])$mdat=true;}
  if($moov===null||!$mdat)return null;$movie=$boxes($moov['start'],$moov['end']);if($movie===null)return null;
  $movieDuration=null;$trackMax=0;$tracks=['vide'=>0,'soun'=>0];
  foreach($movie as $box){
   if($box['type']==='mvex')return null;
   if($box['type']==='mvhd'){if($movieDuration!==null)return null;$movieDuration=$duration($box);if($movieDuration===null)return null;}
   if($box['type']!=='trak')continue;
   $track=$boxes($box['start'],$box['end']);if($track===null)return null;$mdia=null;
   foreach($track as $child)if($child['type']==='mdia'){if($mdia!==null)return null;$mdia=$child;}
   if($mdia===null)return null;$media=$boxes($mdia['start'],$mdia['end']);if($media===null)return null;$handler=null;$trackDuration=null;$minf=false;
   foreach($media as $child){
    if($child['type']==='hdlr'){if($handler!==null||$child['end']-$child['start']<12)return null;$b=$read($child['start']+8,4);if($b===null)return null;$handler=$b;}
    elseif($child['type']==='mdhd'){if($trackDuration!==null)return null;$trackDuration=$duration($child);if($trackDuration===null)return null;}
    elseif($child['type']==='minf')$minf=true;
   }
   if($handler===null||$trackDuration===null||!$minf)return null;
   if(isset($tracks[$handler])){$tracks[$handler]++;$trackMax=max($trackMax,$trackDuration);}
  }
  if($movieDuration===null||!($tracks['vide']+$tracks['soun']))return null;
  return ['duration'=>max($movieDuration,$trackMax),'video'=>$tracks['vide'],'audio'=>$tracks['soun']];
 }finally{fclose($f);}
}
function mv_story_validate_bmff($path,$ext,$audio){
 if(!in_array($ext,['mp4','mov','m4v','m4a'],true))return;
 $info=mv_story_bmff_inspect($path);
 if(!$info||($audio?($info['audio']<1||$info['video']>0):$info['video']<1))err('Invalid or unsupported media container',400);
 if(!$audio&&$info['duration']>31)err('Story video can be up to 30 seconds',400);
 if($audio&&$info['duration']>86400)err('Audio duration exceeds limit',400);
}
// Bounded audio metadata checks; no third-party decoder or shell execution.
function mv_story_wav_duration($path){
 $f=@fopen($path,'rb');if(!$f)return null;
 try{
  $size=fstat($f)['size']??0;if($size<44||$size>6000000)return null;
  $head=fread($f,12);if(strlen($head)!==12||substr($head,0,4)!=='RIFF'||substr($head,8,4)!=='WAVE')return null;
  $declared=unpack('V',substr($head,4,4))[1];if($declared!==$size-8)return null;
  $at=12;$format=null;$data=null;$budget=4096;
  while($at<$size){
   if(--$budget<0||$size-$at<8||fseek($f,$at)!==0)return null;
   $head=fread($f,8);if(strlen($head)!==8)return null;$id=substr($head,0,4);$len=unpack('V',substr($head,4,4))[1];$next=$at+8+$len+($len%2);if($next>$size)return null;
   if($id==='fmt '){
    if($format!==null||$len<16)return null;$b=fread($f,min(40,$len));if(strlen($b)!==min(40,$len))return null;
    $v=unpack('vtype/vchannels/Vrate/Vbytes/valign/vbits',substr($b,0,16));$type=$v['type'];
    if($type===65534){
     if($len<40||unpack('v',substr($b,16,2))[1]<22)return null;
     $validBits=unpack('v',substr($b,18,2))[1];if($validBits<1||$validBits>$v['bits'])return null;
     if(substr($b,26,14)!==hex2bin('000000001000800000aa00389b71'))return null;$type=unpack('v',substr($b,24,2))[1];
    }
    if(!in_array($type,[1,3],true)||$v['channels']<1||$v['channels']>8||$v['rate']<1000||$v['rate']>384000)return null;
    if(!in_array($v['bits'],$type===1?[8,16,24,32]:[32,64],true))return null;
    $align=$v['channels']*intdiv($v['bits'],8);if($v['align']!==$align||$v['bytes']!==$v['rate']*$align)return null;$format=$v;
   }elseif($id==='data'){if($data!==null||$len===0||$format===null)return null;$data=$len;}
   $at=$next;
  }
  if($format===null||$data===null||$data%$format['align']!==0)return null;
  return $data/$format['bytes'];
 }finally{fclose($f);}
}
function mv_story_adts_duration($path){
 $f=@fopen($path,'rb');if(!$f)return null;
 try{
  $size=fstat($f)['size']??0;if($size<8||$size>6000000)return null;
  $at=0;$head=fread($f,min(10,$size));
  // Allow a single bounded ID3v2 tag; ADTS frame data must still follow it.
  if(substr($head,0,3)==='ID3'){
   if(strlen($head)!==10||!in_array(ord($head[3]),[2,3,4],true))return null;$tag=0;
   for($k=6;$k<10;$k++){$n=ord($head[$k]);if($n&128)return null;$tag=($tag<<7)|$n;}
   if($tag>1048576)return null;$at=10+$tag+(ord($head[3])===4&&(ord($head[5])&16)?10:0);
  }
  $rates=[96000,88200,64000,48000,44100,32000,24000,22050,16000,12000,11025,8000,7350];$duration=0;$frames=0;$sampleIndex=null;$channels=null;
  while($at<$size){
   if(++$frames>100000||$size-$at<7||fseek($f,$at)!==0)return null;$b=fread($f,7);if(strlen($b)!==7)return null;
   $v=array_values(unpack('C*',$b));if($v[0]!==255||($v[1]&246)!==240)return null;
   $index=($v[2]>>2)&15;$ch=(($v[2]&1)<<2)|($v[3]>>6);if(!isset($rates[$index])||$ch===0)return null;
   if($sampleIndex===null){$sampleIndex=$index;$channels=$ch;}elseif($index!==$sampleIndex||$ch!==$channels)return null;
   $len=(($v[3]&3)<<11)|($v[4]<<3)|($v[5]>>5);$header=($v[1]&1)?7:9;
   if($len<=$header||$len>$size-$at)return null;
   $duration+=(($v[6]&3)+1)*1024/$rates[$index];if($duration>86400)return null;$at+=$len;
  }
  return $frames>0&&$at===$size&&$duration>0?$duration:null;
 }finally{fclose($f);}
}
function mv_story_mp3_duration($path){
 $f=@fopen($path,'rb');if(!$f)return null;
 try{
  $size=fstat($f)['size']??0;if($size<8||$size>6000000)return null;
  $at=0;$end=$size;$head=fread($f,min(10,$size));
  if(substr($head,0,3)==='ID3'){
   if(strlen($head)!==10||!in_array(ord($head[3]),[2,3,4],true))return null;$tag=0;
   for($k=6;$k<10;$k++){$n=ord($head[$k]);if($n&128)return null;$tag=($tag<<7)|$n;}
   if($tag>1048576)return null;$at=10+$tag+(ord($head[3])===4&&(ord($head[5])&16)?10:0);
  }
  if($end>=128&&fseek($f,$end-128)===0&&fread($f,3)==='TAG')$end-=128;
  $rates=[44100,48000,32000];$br1=[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320];$br2=[0,8,16,24,32,40,48,56,64,80,96,112,128,144,160];
  $frames=0;$duration=0;$stream=null;
  while($at<$end){
   if(++$frames>100000||$end-$at<4||fseek($f,$at)!==0)return null;$b=fread($f,4);if(strlen($b)!==4)return null;
   $v=array_values(unpack('C*',$b));if($v[0]!==255||($v[1]&224)!==224)return null;
   $version=($v[1]>>3)&3;$layer=($v[1]>>1)&3;$index=($v[2]>>4)&15;$sr=($v[2]>>2)&3;
   if($version===1||$layer!==1||$index===0||$index===15||$sr===3||($v[3]&3)===2)return null;
   $rate=intdiv($rates[$sr],$version===3?1:($version===2?2:4));$br=($version===3?$br1:$br2)[$index];
   $mode=($v[3]>>6)&3;$mono=$mode===3;
   $key=[$version,$rate,$mono];if($stream===null)$stream=$key;elseif($stream!==$key)return null;
   $len=intdiv(($version===3?144000:72000)*$br,$rate)+(($v[2]>>1)&1);
   $overhead=4+(($v[1]&1)?0:2)+($version===3?($mono?17:32):($mono?9:17));
   if($len<=$overhead||$len>$end-$at)return null;
   $duration+=($version===3?1152:576)/$rate;if($duration>86400)return null;$at+=$len;
  }
  return $frames>0&&$at===$end&&$duration>0?$duration:null;
 }finally{fclose($f);}
}
// Ogg uses the non-reflected 0x04c11db7 CRC, not PHP's reflected crc32().
function mv_story_ogg_crc($bytes){
 static $table=null;if($table===null){$table=[];for($i=0;$i<256;$i++){$v=$i<<24;for($k=0;$k<8;$k++)$v=(($v<<1)^(($v&0x80000000)?0x04c11db7:0))&0xffffffff;$table[$i]=$v;}}
 $crc=0;$n=strlen($bytes);for($i=0;$i<$n;$i++)$crc=(($crc<<8)^$table[(($crc>>24)^ord($bytes[$i]))&255])&0xffffffff;
 return $crc;
}
function mv_story_ogg_duration($path){
 $f=@fopen($path,'rb');if(!$f)return null;
 try{
  $size=fstat($f)['size']??0;if($size<28||$size>6000000)return null;
  $at=0;$pages=0;$serial=null;$sequence=0;$continued=false;$ended=false;$granule=0;$packet='';$packets=0;$codec=null;$rate=0;$skip=0;$headerCount=0;$audioPackets=0;
  while($at<$size){
   if($ended||++$pages>20000||$size-$at<27)return null;$head=fread($f,27);
   if(strlen($head)!==27||substr($head,0,4)!=='OggS'||ord($head[4])!==0)return null;
   $flags=ord($head[5]);if(($flags&~7)||(($flags&1)!==($continued?1:0))||(($flags&2)!==($pages===1?2:0)))return null;
   $meta=unpack('Vlo/Vhi/Vserial/Vseq/Vcrc',substr($head,6,20));if($serial===null)$serial=$meta['serial'];
   if($meta['serial']!==$serial||$meta['seq']!==$sequence++)return null;
   $n=ord($head[26]);if(!$n||$size-$at<27+$n)return null;$lacing=fread($f,$n);if(strlen($lacing)!==$n)return null;
   $lengths=array_values(unpack('C*',$lacing));$len=array_sum($lengths);$total=27+$n+$len;if($total>$size-$at)return null;
   $body=$len?fread($f,$len):'';if(strlen($body)!==$len)return null;
   if(mv_story_ogg_crc(substr_replace($head,"\0\0\0\0",22,4).$lacing.$body)!==$meta['crc'])return null;
   $last=-1;
   if($meta['hi']!==4294967295||$meta['lo']!==4294967295){
    if($meta['hi']>0x1fffff)return null;$last=$meta['hi']*4294967296+$meta['lo'];if($last<$granule)return null;$granule=$last;
   }
   $cursor=0;$completed=0;
   foreach($lengths as $part){
    if(strlen($packet)+$part>1048576)return null;$packet.=substr($body,$cursor,$part);$cursor+=$part;$continued=$part===255;if($continued)continue;
    $packets++;$completed++;
    if($packets===1){
     if(substr($packet,0,8)==='OpusHead'){
      if(strlen($packet)<19||ord($packet[8])>15||ord($packet[8])===0)return null;
      $ch=ord($packet[9]);$mapping=ord($packet[18]);if($ch<1||$ch>8)return null;
      if($mapping===0){if($ch>2||strlen($packet)!==19)return null;}
      elseif($mapping===1){if(strlen($packet)!==21+$ch||ord($packet[19])<1||ord($packet[20])>ord($packet[19])||ord($packet[19])+ord($packet[20])>$ch)return null;for($i=0;$i<$ch;$i++)if(ord($packet[21+$i])!==255&&ord($packet[21+$i])>=ord($packet[19])+ord($packet[20]))return null;}
      else return null;
      $codec='opus';$rate=48000;$skip=unpack('v',substr($packet,10,2))[1];$headerCount=2;
     }elseif(substr($packet,0,7)==="\x01vorbis"){
      if(strlen($packet)!==30||unpack('V',substr($packet,7,4))[1]!==0)return null;$ch=ord($packet[11]);$rate=unpack('V',substr($packet,12,4))[1];
      $block=ord($packet[28]);$small=$block&15;$large=$block>>4;
      if($ch<1||$ch>8||$rate<1000||$rate>384000||$small<6||$large>13||$large<$small||ord($packet[29])!==1)return null;
      $codec='vorbis';$headerCount=3;
     }else return null;
    }elseif($packets<=$headerCount){
     $prefix=$codec==='opus'?'OpusTags':($packets===2?"\x03vorbis":"\x05vorbis");if(substr($packet,0,strlen($prefix))!==$prefix)return null;
    }else{if($packet===''||($codec==='vorbis'&&(ord($packet[0])&1)))return null;$audioPackets++;}
    $packet='';
   }
   if($pages===1&&($completed!==1||$continued||$last!==0))return null;
   if(($completed===0)!==($last===-1))return null;
   if($rate>0&&$granule>$skip+$rate*86400)return null;
   if($flags&4){if($continued||$last<0||$audioPackets<1)return null;$ended=true;}
   $at+=$total;
  }
  return $ended&&$at===$size&&$rate>0&&$granule>$skip?($granule-$skip)/$rate:null;
 }finally{fclose($f);}
}
// Structural WebM inspection; never decodes or executes media payloads.
function mv_story_webm_inspect($path){
 $f=@fopen($path,'rb');if(!$f)return null;
 try{
  $size=fstat($f)['size']??0;if($size<32||$size>45000000)return null;$budget=20000;
  $read=function($at,$n)use($f,$size){if($at<0||$n<1||$at>$size-$n||fseek($f,$at)!==0)return null;$b=fread($f,$n);return strlen($b)===$n?$b:null;};
  $vint=function($at,$end,$id=false)use($read){$b=$read($at,1);if($b===null)return null;$v=ord($b);$mask=128;$n=1;while($mask&&!($v&$mask)){$mask>>=1;$n++;}if(!$mask||$n>($id?4:8)||$n>$end-$at)return null;$b=$read($at,$n);if($b===null)return null;$value=$id?$v:($v&($mask-1));$unknown=!$id&&$value===$mask-1;for($k=1;$k<$n;$k++){$x=ord($b[$k]);$value=$value*256+$x;$unknown=$unknown&&$x===255;}return [$value,$n,$unknown];};
  $element=function($at,$end,$allowUnknown=false)use($vint,&$budget){if(--$budget<0)return null;$id=$vint($at,$end,true);if(!$id)return null;$len=$vint($at+$id[1],$end);if(!$len)return null;$start=$at+$id[1]+$len[1];if($len[2]&&(!$allowUnknown||$id[0]!==0x18538067))return null;$n=$len[2]?$end-$start:$len[0];if($n>$end-$start)return null;return ['id'=>$id[0],'start'=>$start,'end'=>$start+$n];};
  $children=function($start,$end)use($element){$out=[];while($start<$end){$e=$element($start,$end);if(!$e)return null;$out[]=$e;$start=$e['end'];}return $out;};
  $uint=function($e)use($read){$n=$e['end']-$e['start'];if($n<1||$n>6)return null;$b=$read($e['start'],$n);if($b===null)return null;$v=0;for($k=0;$k<$n;$k++)$v=$v*256+ord($b[$k]);return $v;};
  $header=$element(0,$size);if(!$header||$header['id']!==0x1a45dfa3)return null;$fields=$children($header['start'],$header['end']);if($fields===null)return null;$doctype=false;
  foreach($fields as $e)if($e['id']===0x4282){if($doctype||$e['end']-$e['start']!==4||$read($e['start'],4)!=='webm')return null;$doctype=true;}
  $seg=$element($header['end'],$size,true);if(!$doctype||!$seg||$seg['id']!==0x18538067||$seg['end']!==$size)return null;
  $scale=1000000;$declared=null;$tracks=[];$clusters=[];$infoSeen=false;$trackSeen=false;
  for($at=$seg['start'];$at<$seg['end'];$at=$e['end']){
   $e=$element($at,$seg['end']);if(!$e)return null;
   if($e['id']===0x1549a966){if($infoSeen)return null;$infoSeen=true;$fields=$children($e['start'],$e['end']);if($fields===null)return null;$scaleSeen=false;
    foreach($fields as $x){if($x['id']===0x2ad7b1){if($scaleSeen)return null;$scaleSeen=true;$scale=$uint($x);if($scale===null||$scale<1||$scale>1000000000)return null;}elseif($x['id']===0x4489){if($declared!==null)return null;$n=$x['end']-$x['start'];if(!in_array($n,[4,8],true))return null;$b=$read($x['start'],$n);if($b===null)return null;$declared=unpack($n===4?'G':'E',$b)[1];if(!is_finite($declared)||$declared<=0)return null;}}
   }elseif($e['id']===0x1654ae6b){if($trackSeen)return null;$trackSeen=true;$entries=$children($e['start'],$e['end']);if($entries===null)return null;
    foreach($entries as $entry){if($entry['id']!==0xae)continue;if(count($tracks)>=16)return null;$fields=$children($entry['start'],$entry['end']);if($fields===null)return null;$number=$type=$codec=$width=$height=null;
     foreach($fields as $x){switch($x['id']){case 0xd7:if($number!==null)return null;$number=$uint($x);if($number===null)return null;break;case 0x83:if($type!==null)return null;$type=$uint($x);if($type===null)return null;break;case 0x86:if($codec!==null||$x['end']-$x['start']>32)return null;$codec=$read($x['start'],$x['end']-$x['start']);if($codec===null)return null;break;case 0xe0:$video=$children($x['start'],$x['end']);if($video===null)return null;foreach($video as $v){if($v['id']===0xb0){if($width!==null)return null;$width=$uint($v);}if($v['id']===0xba){if($height!==null)return null;$height=$uint($v);}}break;}}
     if(!$number||$number>16383||isset($tracks[$number]))return null;
     if($type===1){if(!in_array($codec,['V_VP8','V_VP9','V_AV1'],true)||!$width||!$height||$width>7680||$height>4320||$width*$height>20736000)return null;}
     elseif($type===2){if(!in_array($codec,['A_OPUS','A_VORBIS'],true))return null;}else return null;
     $tracks[$number]=$type;
    }
   }elseif($e['id']===0x1f43b675){if(count($clusters)>=4096)return null;$clusters[]=$e;}
  }
  if(!$infoSeen||!$trackSeen||!in_array(1,$tracks,true)||!$clusters)return null;$seconds=$declared===null?null:$declared*$scale/1000000000;if($seconds!==null&&(!is_finite($seconds)||$seconds>31))return null;
  $last=0;$videoBlocks=0;
  $block=function($e,$time)use($vint,$read,$tracks,$scale,&$last,&$videoBlocks){$track=$vint($e['start'],$e['end']);if(!$track||$track[2]||!isset($tracks[$track[0]])||$e['end']-$e['start']<=$track[1]+3)return false;$b=$read($e['start']+$track[1],3);if($b===null)return false;$relative=unpack('n',substr($b,0,2))[1];if($relative>=32768)$relative-=65536;$ts=($time+$relative)*$scale/1000000000;if($ts< -0.1||$ts>31)return false;$last=max($last,$ts);if($tracks[$track[0]]===1){if(ord($b[2])&6)return false;$videoBlocks++;}return true;};
  foreach($clusters as $cluster){$fields=$children($cluster['start'],$cluster['end']);if($fields===null)return null;$time=null;foreach($fields as $e)if($e['id']===0xe7){if($time!==null)return null;$time=$uint($e);}if($time===null||$time*$scale/1000000000>31)return null;
   foreach($fields as $e){if($e['id']===0xa3){if(!$block($e,$time))return null;}elseif($e['id']===0xa0){$group=$children($e['start'],$e['end']);if($group===null)return null;$found=false;foreach($group as $x)if($x['id']===0xa1){if($found||!$block($x,$time))return null;$found=true;}if(!$found)return null;}}
  }
  if(!$videoBlocks||($seconds!==null&&$last>$seconds+0.1))return null;
  return ['duration'=>$seconds,'last_timestamp'=>$last,'video_blocks'=>$videoBlocks];
 }finally{fclose($f);}
}
function mv_story_validate_container($path,$ext,$audio){
 mv_story_validate_bmff($path,$ext,$audio);
 if(!$audio&&$ext==='webm'){if(!mv_story_webm_inspect($path))err('Invalid or unsupported WebM Story video',400);return;}
 if(!$audio||!in_array($ext,['wav','aac','mp3','ogg'],true))return;
 $duration=match($ext){'wav'=>mv_story_wav_duration($path),'aac'=>mv_story_adts_duration($path),'mp3'=>mv_story_mp3_duration($path),'ogg'=>mv_story_ogg_duration($path)};
 if($duration===null||$duration<=0||$duration>86400)err('Invalid or unsupported audio container',400);
}
function mv_story_upload_extension($mime,$audio){
 foreach($audio?['mp3','m4a','aac','ogg','wav']:['mp4','mov','webm','m4v'] as $ext)if(in_array($mime,mv_story_mime($ext,$audio),true))return $ext;return '';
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
