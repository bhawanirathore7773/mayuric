<?php
// Opt-in native authentication. Never accepts or issues browser cookies.
if(!defined('MAYURIC_NATIVE_INTERNAL')){http_response_code(404);exit;}
const MV_NATIVE_TTL=900;
const MV_NATIVE_LIFETIME=2592000;
const MV_NATIVE_READS=['me','account_status','system_notifs','p_config','p_feed','p_reels','p_reel_get','p_get','p_reel_data_export','m_feed_status'];
const MV_NATIVE_POST_READS=['p_reels_recent','profile','p_user','p_cmt_list','p_media','p_publish_status'];
const MV_NATIVE_POST_WRITES=['p_react','p_cmt_add','follow','p_create','p_publish_cancel','p_up'];
const MV_NATIVE_GALLERY_READS=['p_chunk_status'];
const MV_NATIVE_GALLERY_WRITES=['p_chunk_start','p_chunk_put','p_chunk_finish','p_chunk_cancel'];
function mv_native_gallery_enabled(){return mv_native_posts_enabled()&&defined('MAYURIC_NATIVE_GALLERY')&&MAYURIC_NATIVE_GALLERY===true;}
function mv_native_key($v){return is_string($v)&&preg_match('/^[a-f0-9]{32}$/D',$v);}
function mv_native_multi_tokens($v){
 if(!is_string($v)||strlen($v)>164)err('Invalid native media tokens');
 $tokens=$v===''?[]:explode(',',$v);
 if(count($tokens)>5||count(array_unique($tokens))!==count($tokens))err('Invalid native media tokens');
 foreach($tokens as $token)if(!mv_native_key($token))err('Invalid native media token');
 return $tokens;
}
function mv_native_gallery_input($a,$in){
 $keys=match($a){'p_chunk_start'=>['token','total'],'p_chunk_put'=>['token','offset'],'p_chunk_finish','p_chunk_cancel'=>['token'],default=>[]};
 if(count($in)!==count($keys)||array_diff(array_keys($in),$keys)||array_diff($keys,array_keys($in))||!mv_native_key($in['token']??null))err('Invalid native upload input');
 if($a==='p_chunk_start'&&(!is_int($in['total'])||$in['total']<1||$in['total']>24000000))err('Invalid video size',413);
 if($a==='p_chunk_put'&&(!is_string($in['offset'])||!preg_match('/^(?:0|[1-9][0-9]{0,7})$/D',$in['offset'])||(int)$in['offset']>=24000000))err('Invalid upload offset');
}
function mv_native_multipart($a,$server,$post){
 if(!$post)err('POST required',405);
 if(!preg_match('~^multipart/form-data;\s*boundary=~i',(string)($server['CONTENT_TYPE']??'')))err('Multipart required',415);
 $field=$a==='p_chunk_put'?'chunk':'poster';$max=$a==='p_chunk_put'?524288:512000;
 $length=filter_var($server['CONTENT_LENGTH']??null,FILTER_VALIDATE_INT);
 if(!$length||$length>$max+4096)err('Upload request too large',413);
 if(array_keys($_FILES)!==[$field])err('Invalid upload file');
 $file=$_FILES[$field];if(!is_array($file)||($file['error']??1)!==UPLOAD_ERR_OK||!is_string($file['tmp_name']??null)||!is_uploaded_file($file['tmp_name'])||filesize($file['tmp_name'])<1||filesize($file['tmp_name'])>$max)err('Invalid upload file',413);
 if($a==='p_chunk_finish'&&(new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name'])!=='image/jpeg')err('Invalid poster',415);
 mv_native_gallery_input($a,$_POST);
}
function mv_native_posts_enabled(){return defined('MAYURIC_NATIVE_POSTS')&&MAYURIC_NATIVE_POSTS===true;}
function mv_native_post_input($a,$in){
 if($a==='p_create'&&array_key_exists('tokens',$in)){
  if(!mv_native_gallery_enabled())err('Native gallery unavailable',403);
  if(count($in)!==4||array_diff(array_keys($in),['client_key','caption','audience','tokens'])||!mv_native_key($in['client_key']??null)||!is_string($in['caption']??null)||!mb_check_encoding($in['caption'],'UTF-8')||mb_strlen($in['caption'])>1000||!in_array($in['audience']??null,[0,1,2],true))err('Invalid native post');
  if(!mv_native_multi_tokens($in['tokens'])&&trim($in['caption'])==='')err('Empty post');return;
 }
 $keys=match($a){'p_react'=>['pk','emoji'],'p_cmt_add'=>['pk','body','client_key','parent'],'follow'=>['id','on'],'p_create'=>['client_key','caption','audience','token'],'p_publish_cancel'=>['client_key'],'p_up'=>['attempt'],default=>[]};
 if(count($in)!==count($keys)||array_diff(array_keys($in),$keys)||array_diff($keys,array_keys($in)))err('Invalid native action body');
 if($a==='p_up'){if(!is_string($in['attempt'])||!preg_match('/^[a-f0-9]{32}$/D',$in['attempt']))err('Invalid upload attempt');return;}
 if(in_array($a,['p_create','p_publish_cancel'],true)){
  if(!is_string($in['client_key'])||!preg_match('/^[a-f0-9]{32}$/D',$in['client_key']))err('Invalid publish attempt');
  if($a==='p_create'&&(!is_string($in['caption'])||!mb_check_encoding($in['caption'],'UTF-8')||mb_strlen($in['caption'])>1000||!is_int($in['audience'])||!in_array($in['audience'],[0,1,2],true)||!is_string($in['token'])||($in['token']!==''&&!preg_match('/^[a-f0-9]{32}$/D',$in['token']))||($in['token']===''&&trim($in['caption'])==='')))err('Invalid native post');
  return;
 }
 if($a==='follow'){if(!is_int($in['id'])||$in['id']<1||$in['id']>4294967295||!is_bool($in['on']))err('Invalid follow request');return;}
 if(!is_string($in['pk'])||!preg_match('/^[A-Za-z0-9]{11}$/D',$in['pk']))err('Invalid post');
 if($a==='p_react'&&(!is_int($in['emoji'])||!in_array($in['emoji'],[0,1],true)))err('Invalid reaction');
 if($a==='p_cmt_add'&&(!is_string($in['body'])||!mb_check_encoding($in['body'],'UTF-8')||trim($in['body'])===''||mb_strlen($in['body'])>1000||!is_string($in['client_key'])||!preg_match('/^[a-f0-9]{32}$/D',$in['client_key'])||(!is_int($in['parent'])&&!is_string($in['parent'])||!preg_match('/^(?:0|[1-9][0-9]{0,18})$/D',(string)$in['parent'])||filter_var($in['parent'],FILTER_VALIDATE_INT)===false)))err('Invalid comment');
}
function mv_native_post_query($a,$query){
 $keys=match($a){'profile'=>['u'],'p_user'=>['u','kind','cursor'],'p_cmt_list'=>['pk','parent','before'],'p_media'=>['pk','pos','v','account','reel','reel_check'],'p_reels_recent'=>['cursor'],'p_publish_status'=>['client_key'],default=>[]};
 if(array_diff(array_keys($query),array_merge(['a'],$keys)))err('Invalid native query');
 if(in_array($a,['profile','p_user'],true)&&(!is_string($query['u']??null)||!preg_match('/^[a-z0-9_.]{3,20}$/D',$query['u'])))err('Invalid profile');
 if($a==='p_publish_status'&&(!is_string($query['client_key']??null)||!preg_match('/^[a-f0-9]{32}$/D',$query['client_key'])))err('Invalid publish attempt');
 if($a==='p_user'&&isset($query['kind'])&&$query['kind']!=='all')err('Invalid profile tab');
 if(in_array($a,['p_media','p_cmt_list'],true)&&(!is_string($query['pk']??null)||!preg_match('/^[A-Za-z0-9]{11}$/D',$query['pk'])))err('Invalid post');
 if($a==='p_cmt_list'&&(!is_string($query['parent']??'0')||!preg_match('/^(?:0|[1-9][0-9]{0,18})$/D',$query['parent']??'0')||filter_var($query['parent']??'0',FILTER_VALIDATE_INT)===false))err('Invalid comment parent');
 if($a==='p_media'&&(!in_array($query['v']??'',['thumb','feed'],true)||!is_string($query['pos']??null)||!preg_match('/^[0-9]$/D',$query['pos'])||!is_string($query['account']??null)))err('Invalid media request');
 if($a==='p_media'&&array_key_exists('reel',$query)&&($query['reel']!=='1'||($query['pos']??null)!=='0'||($query['v']??null)!=='feed'))err('Invalid native Reel media request');
 if($a==='p_media'&&array_key_exists('reel_check',$query)&&($query['reel_check']!=='1'||($query['reel']??null)!=='1'||($query['pos']??null)!=='0'||($query['v']??null)!=='feed'))err('Invalid native Reel cache check');
 if($a==='p_reels_recent'&&isset($query['cursor'])&&(!is_string($query['cursor'])||!preg_match('/^[0-9]{1,10}:[A-Za-z0-9]{11}$/D',$query['cursor'])))err('Invalid Reel cursor');
 foreach(['cursor','before'] as $k)if(isset($query[$k])&&(!is_string($query[$k])||strlen($query[$k])>260))err('Invalid cursor');
}
function mv_native_guard($a,$server,$post){
 if(!defined('MAYURIC_NATIVE_AUTH')||MAYURIC_NATIVE_AUTH!==true)err('Native authentication unavailable',503);
 if(!mv_auth_secure()||($server['HTTP_X_MAYURIC_NATIVE']??'')!=='1'||($server['HTTP_X_REQ']??'')!=='1'||isset($server['HTTP_COOKIE'])||isset($server['HTTP_ORIGIN'])||isset($server['HTTP_SEC_FETCH_SITE']))err('Native request denied',403);
 if(in_array($a,['m_login','m_signup','m_refresh','m_logout'],true)){if(!$post)err('POST required',405);if(isset($server['HTTP_AUTHORIZATION']))err('Unexpected authorization',400);if(!preg_match('~^application/json(?:\s*;|$)~i',(string)($server['CONTENT_TYPE']??'')))err('JSON required',415);return;}
 if(mv_native_gallery_enabled()){
  if($a==='p_chunk_status'){
   if($post)err('GET required',405);
   if(array_diff(array_keys($_GET),['a','token'])||!mv_native_key($_GET['token']??null))err('Invalid upload token');return;
  }
  if(in_array($a,['p_chunk_put','p_chunk_finish'],true)){mv_native_multipart($a,$server,$post);return;}
  if(in_array($a,['p_chunk_start','p_chunk_cancel'],true)){
   if(!$post)err('POST required',405);
   if(!preg_match('~^application/json(?:\s*;|$)~i',(string)($server['CONTENT_TYPE']??'')))err('JSON required',415);return;
  }
 }
 if(mv_native_posts_enabled()){
  if($a==='p_up'){
   if(!$post)err('POST required',405);
   if(!preg_match('~^multipart/form-data;\s*boundary=~i',(string)($server['CONTENT_TYPE']??'')))err('Multipart required',415);
   $length=filter_var($server['CONTENT_LENGTH']??null,FILTER_VALIDATE_INT);
   if(!$length||$length>5100000)err('Image request too large',413);
   if(array_keys($_FILES)!==['media']||array_keys($_POST)!==['attempt']||!is_string($_POST['attempt']))err('Invalid image upload');
   $file=$_FILES['media'];if(!is_array($file)||($file['error']??1)!==UPLOAD_ERR_OK||!is_string($file['tmp_name']??null)||!is_uploaded_file($file['tmp_name'])||filesize($file['tmp_name'])>5000000)err('Invalid image upload',413);
   if(!in_array((new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']),['image/jpeg','image/png','image/webp'],true))err('Native image format unavailable',415);
   return;
  }
  if(in_array($a,MV_NATIVE_POST_WRITES,true)){if(!$post)err('POST required',405);if(!preg_match('~^application/json(?:\s*;|$)~i',(string)($server['CONTENT_TYPE']??'')))err('JSON required',415);return;}
  if(in_array($a,MV_NATIVE_POST_READS,true)){if($post)err('GET required',405);mv_native_post_query($a,$_GET);return;}
 }
 if($a==='system_notif_read'){
  if(!$post)err('POST required',405);
  if(!preg_match('~^application/json(?:\s*;|$)~i',(string)($server['CONTENT_TYPE']??'')))err('JSON required',415);
  return;
 }
 if($post||!in_array($a,MV_NATIVE_READS,true))err('Native action unavailable',403);
}
function mv_native_body(){
 $raw=file_get_contents('php://input',false,null,0,8193);
 if($raw===false||strlen($raw)>8192)err('Request too large',413);
 $in=json_decode($raw,true);if(!is_array($in)||json_last_error()!==JSON_ERROR_NONE||array_is_list($in))err('Invalid JSON',400);return $in;
}
function mv_native_schema(){
 static $ready=false;if($ready)return;mv_auth_tokens_init();
 try{q('SELECT sid FROM mv_native_sessions LIMIT 0');q('SELECT h FROM mv_native_refresh LIMIT 0');}
 catch(PDOException $e){if($e->getCode()!=='42S02')throw $e;
  q("CREATE TABLE IF NOT EXISTS mv_native_sessions(sid CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,user_id INT UNSIGNED NOT NULL,anchor CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,access_h CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,access_exp BIGINT UNSIGNED NOT NULL,exp BIGINT UNSIGNED NOT NULL,KEY owner_exp(user_id,exp),KEY expiry(exp),CONSTRAINT mv_native_user_fk FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE) ENGINE=InnoDB");
  q("CREATE TABLE IF NOT EXISTS mv_native_refresh(h CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,sid CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,spent TINYINT NOT NULL DEFAULT 0,KEY session_lookup(sid),CONSTRAINT mv_native_refresh_fk FOREIGN KEY(sid) REFERENCES mv_native_sessions(sid) ON DELETE CASCADE) ENGINE=InnoDB");
 }$ready=true;
}
function mv_native_hash($token,$prefix){return is_string($token)&&preg_match('/^'.$prefix.'\.[a-f0-9]{64}$/D',$token)?hash('sha256',$token):null;}
function mv_native_token($prefix){return $prefix.'.'.bin2hex(random_bytes(32));}
function mv_native_account($expected,$uid){if(!is_string($expected)||$expected!==(string)$uid)err('Account changed. Refresh and try again.',409);}
function mv_native_drop($sid,$anchor){q('DELETE FROM tokens WHERE h=?',[$anchor]);q('DELETE FROM mv_auth_sessions WHERE token_hash=?',[$anchor]);q('DELETE FROM mv_native_sessions WHERE sid=?',[$sid]);}
function mv_native_prune_user($uid){foreach(q('SELECT s.sid,s.anchor FROM mv_native_sessions s LEFT JOIN tokens t ON t.h=s.anchor AND t.user_id=s.user_id AND t.exp>UNIX_TIMESTAMP() WHERE s.user_id=? AND (s.exp<=UNIX_TIMESTAMP() OR t.h IS NULL) LIMIT 25',[$uid])->fetchAll() as $row)mv_native_drop($row['sid'],$row['anchor']);}
// Bounded global cleanup. Candidates are rechecked under the same user lock
// as rotation/issuance; do not delete live legacy tokens or create schema here.
function mv_native_cleanup($limit=25,$apply=false){
 global $db;$limit=max(1,min(100,(int)$limit));
 $rows=q('SELECT s.sid,s.user_id FROM mv_native_sessions s LEFT JOIN tokens t ON t.h=s.anchor AND t.user_id=s.user_id AND t.exp>UNIX_TIMESTAMP() WHERE s.exp<=UNIX_TIMESTAMP() OR t.h IS NULL ORDER BY s.exp,s.sid LIMIT '.$limit)->fetchAll();
 $removed=0;
 if($apply)foreach($rows as $candidate){
  $db->beginTransaction();
  try{
   q('SELECT id FROM users WHERE id=? FOR UPDATE',[$candidate['user_id']]);
   $s=q('SELECT sid,anchor,exp FROM mv_native_sessions WHERE sid=? AND user_id=? FOR UPDATE',[$candidate['sid'],$candidate['user_id']])->fetch();
   if($s&&((int)$s['exp']<=time()||mv_auth_token_user($s['anchor'])!==(int)$candidate['user_id'])){mv_native_drop($s['sid'],$s['anchor']);$removed++;}
   $db->commit();
  }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
 }
 return ['dry_run'=>!$apply,'candidates'=>count($rows),'removed'=>$removed,'limit'=>$limit];
}
function mv_native_issue($uid,$device=null){
 // Caller holds the user row lock; password changes use that same lock.
 mv_native_prune_user($uid);
 if((int)q('SELECT COUNT(*) FROM mv_native_sessions WHERE user_id=?',[$uid])->fetchColumn()>=20)err('Device session limit reached',409);
 $sid=bin2hex(random_bytes(16));$anchor=bin2hex(random_bytes(32));$at=mv_native_token('a');$rt=mv_native_token('r');
 // Anchor is a random hash with no disclosed preimage; cannot be used as a legacy cookie.
 mv_auth_issue_anchor($uid,$anchor,MV_NATIVE_LIFETIME,true,$device);
 q('INSERT INTO mv_native_sessions(sid,user_id,anchor,access_h,access_exp,exp) VALUES(?,?,?,?,UNIX_TIMESTAMP()+'.MV_NATIVE_TTL.',UNIX_TIMESTAMP()+'.MV_NATIVE_LIFETIME.')',[$sid,$uid,$anchor,mv_native_hash($at,'a')]);
 q('INSERT INTO mv_native_refresh(h,sid) VALUES(?,?)',[mv_native_hash($rt,'r'),$sid]);
 return ['account_id'=>(string)$uid,'access_token'=>$at,'refresh_token'=>$rt,'expires_in'=>MV_NATIVE_TTL];
}
function mv_native_login($in,$signup){
 global $db;
 $un=is_string($in['username']??null)?strtolower(trim($in['username'])):'';$pw=mv_auth_password($in['password']??null,$signup);
 if($signup&&($reason=mv_auth_username_rule($un))!==null)err($reason);
 $ip=$_SERVER['REMOTE_ADDR']??'';
 if($signup){rl('su:'.$ip,10,3600);$name=is_string($in['name']??null)?trim($in['name']):'';if($name===''||mb_strlen($name)>40)err('Enter your name (max 40 characters)');}
 else{rl('lg:'.$ip,mv_config('login_ip'),600);rl('lu:'.$un,mv_config('login_name'),600);rl('lgglobal',mv_config('login_global'),60);}
 mv_native_schema();
 // Verify expensive hash outside the row lock, then compare the exact verified hash under lock.
 $row=$signup?null:mv_auth_login_row($un);
 if(!$signup)mv_auth_verify_login($row,$pw);
 $newHash=$signup?password_hash($pw,PASSWORD_DEFAULT):null;
 $nameLock=null;if($signup){mv_auth_name_schema();mv_auth_cache_schema();$nameLock=mv_auth_name_lock();}
 $db->beginTransaction();
 try{
  if($signup){
   mv_config_snapshot(true);if(!mv_config('signup_enabled'))err('Account creation is temporarily unavailable.',503);
   if(($reason=mv_auth_username_rule($un))!==null)err($reason);
   if(mv_auth_name_taken($un,0,false))err('Username already taken',409);
   try{q('INSERT INTO users(username,name,pass) VALUES(?,?,?)',[$un,$name,$newHash]);}catch(PDOException $e){if((int)($e->errorInfo[1]??0)===1062)err('Username already taken',409);throw $e;}
   $uid=(int)$db->lastInsertId();q('SELECT id FROM users WHERE id=? FOR UPDATE',[$uid]);
  }else{$uid=(int)$row['id'];$hash=q('SELECT pass FROM users WHERE id=? FOR UPDATE',[$uid])->fetchColumn();if(!is_string($hash)||!hash_equals($row['pass'],$hash))err('Please log in again',401);}
  $install=$in['installation']??null;
  $device=is_string($install)&&preg_match('/^[a-f0-9]{32}$/D',$install)?hash('sha256','native-install:'.$install):null;
  $known=mv_auth_known_device($uid,$device);
  $result=mv_native_issue($uid,$device);mv_audit_append('user',$uid,$signup?'signup':'login_success',$uid,['channel'=>'native']);if($signup)mv_auth_cache_bump();$db->commit();
 }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}finally{if($nameLock!==null)mv_auth_name_unlock($nameLock);}
 if($signup){try{q('INSERT INTO notifs(user_id,type,created) VALUES(?,"welcome",UNIX_TIMESTAMP())',[$uid]);}catch(Throwable $e){}}
 if(!$signup&&!$known)mv_auth_security_notice($uid,'login_new');return $result;
}
function mv_native_refresh($raw,$expected,$logout=false){
 global $db;$hash=mv_native_hash($raw,'r');if(!$hash)err('Invalid refresh credential',401);
 mv_native_schema();rl('native-refresh-ip:'.($_SERVER['REMOTE_ADDR']??''),120,60);
 $hint=q('SELECT s.user_id,s.sid FROM mv_native_refresh r JOIN mv_native_sessions s ON s.sid=r.sid WHERE r.h=?',[$hash])->fetch();
 if(!$hint){if($logout)return ['ok'=>true];err('Sign in required',401);}
 $uid=(int)$hint['user_id'];mv_native_account($expected,$uid);rl('native-refresh-user:'.$uid,60,60);
 $db->beginTransaction();
 try{
  if(!q('SELECT id FROM users WHERE id=? FOR UPDATE',[$uid])->fetchColumn())err('Sign in required',401);
  $row=q('SELECT s.*,r.spent,UNIX_TIMESTAMP() now_ts FROM mv_native_sessions s JOIN mv_native_refresh r ON r.sid=s.sid WHERE s.sid=? AND s.user_id=? AND r.h=? FOR UPDATE',[$hint['sid'],$uid,$hash])->fetch();
  if(!$row){$db->commit();if($logout)return ['ok'=>true];err('Sign in required',401);}
  $valid=(int)$row['exp']>(int)$row['now_ts']&&mv_auth_token_user($row['anchor'])===$uid;
  if($logout||!$valid||(int)$row['spent']!==0){
   mv_native_drop($row['sid'],$row['anchor']);$db->commit();if($logout)return ['ok'=>true];err('Sign in required',401);
  }
  if((int)q('SELECT COUNT(*) FROM mv_native_refresh WHERE sid=?',[$row['sid']])->fetchColumn()>=4096){mv_native_drop($row['sid'],$row['anchor']);$db->commit();err('Sign in required',401);}
  $at=mv_native_token('a');$rt=mv_native_token('r');$ttl=min(MV_NATIVE_TTL,(int)$row['exp']-(int)$row['now_ts']);
  q('UPDATE mv_native_refresh SET spent=1 WHERE h=?',[$hash]);
  q('INSERT INTO mv_native_refresh(h,sid) VALUES(?,?)',[mv_native_hash($rt,'r'),$row['sid']]);
  q('UPDATE mv_native_sessions SET access_h=?,access_exp=UNIX_TIMESTAMP()+? WHERE sid=?',[mv_native_hash($at,'a'),$ttl,$row['sid']]);
  $db->commit();return ['account_id'=>(string)$uid,'access_token'=>$at,'refresh_token'=>$rt,'expires_in'=>$ttl];
 }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
}
function mv_native_access($header,$expected){
 if(!is_string($header)||!preg_match('/^Bearer (a\.[a-f0-9]{64})$/D',$header,$m))err('Sign in required',401);
 mv_native_schema();
 $uid=(int)q('SELECT s.user_id FROM mv_native_sessions s JOIN tokens t ON t.h=s.anchor AND t.user_id=s.user_id JOIN users u ON u.id=s.user_id WHERE s.access_h=? AND s.access_exp>UNIX_TIMESTAMP() AND s.exp>UNIX_TIMESTAMP() AND t.exp>UNIX_TIMESTAMP() AND t.sess_ver=u.sess_ver',[mv_native_hash($m[1],'a')])->fetchColumn();
 if(!$uid)err('Sign in required',401);mv_native_account($expected,$uid);q('INSERT IGNORE INTO mv_auth_sessions(token_hash,session_ref,user_id,device_label,created,last_seen) SELECT anchor,LOWER(HEX(RANDOM_BYTES(16))),user_id,"Mayuric app",0,UNIX_TIMESTAMP() FROM mv_native_sessions WHERE access_h=? AND user_id=?',[mv_native_hash($m[1],'a'),$uid]);q('UPDATE mv_auth_sessions s JOIN mv_native_sessions n ON n.anchor=s.token_hash SET s.device_label=?,s.last_seen=UNIX_TIMESTAMP() WHERE n.access_h=? AND s.user_id=? AND s.last_seen<UNIX_TIMESTAMP()-60',[mv_auth_device_label(true),mv_native_hash($m[1],'a'),$uid]);return $uid;
}
function mv_native_dispatch($a,$in,$server){
 if($a==='m_signup')err('Create your account on the Mayuric website with verified phone signup.',426);
 if($a==='m_login')out(mv_native_login($in,false));
 if($a==='m_refresh'||$a==='m_logout')out(mv_native_refresh($in['refresh_token']??null,$server['HTTP_X_MAYURIC_ACCOUNT']??null,$a==='m_logout'));
 $uid=mv_native_access($server['HTTP_AUTHORIZATION']??null,$server['HTTP_X_MAYURIC_ACCOUNT']??null);
 if(str_starts_with($a,'p_'))mv_native_account($server['HTTP_X_POSTS_ACCOUNT']??null,$uid);
 if($a==='m_feed_status'){mv_account_guard($uid,$a);out(['enabled'=>mv_native_posts_enabled()]);}
 if(in_array($a,MV_NATIVE_POST_WRITES,true))mv_native_post_input($a,$in);
 if(in_array($a,MV_NATIVE_GALLERY_WRITES,true))mv_native_gallery_input($a,$in);
 if($a==='p_media')mv_native_account($_GET['account']??null,$uid);
 return $uid;
}
