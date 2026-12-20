<?php
if(!defined('MAYURIC_CHAT_PRIVACY')){http_response_code(404);exit;}
function chat_prefs_init(){
 if(q("SELECT 1 FROM settings WHERE k='mv_prefs_2'")->fetchColumn())return;
 q('CREATE TABLE IF NOT EXISTS mv_chat_prefs(user_id INT UNSIGNED NOT NULL,peer_id INT UNSIGNED NOT NULL,archived TINYINT NOT NULL DEFAULT 0,locked TINYINT NOT NULL DEFAULT 0,PRIMARY KEY(user_id,peer_id),KEY(user_id,locked,archived)) ENGINE=InnoDB');
 q('CREATE TABLE IF NOT EXISTS mv_chat_secrets(user_id INT UNSIGNED PRIMARY KEY,kind VARCHAR(8) NOT NULL,secret_hash VARCHAR(255) NOT NULL) ENGINE=InnoDB');
 q('CREATE TABLE IF NOT EXISTS mv_chat_grants(token_hash CHAR(64) PRIMARY KEY,user_id INT UNSIGNED NOT NULL,expires INT UNSIGNED NOT NULL,KEY(user_id,expires)) ENGINE=InnoDB');
 foreach(['muted TINYINT UNSIGNED NOT NULL DEFAULT 0','auto_clear INT UNSIGNED NOT NULL DEFAULT 0','clear_from BIGINT UNSIGNED NOT NULL DEFAULT 0','next_clear BIGINT UNSIGNED NOT NULL DEFAULT 0'] as $column){
  try{q('ALTER TABLE mv_chat_prefs ADD COLUMN '.$column);}catch(PDOException $e){if((int)($e->errorInfo[1]??0)!==1060)throw $e;}
 }
 q("INSERT IGNORE INTO settings VALUES('mv_prefs_1','1'),('mv_prefs_2','1')");
}
// A single bounded retry key is scoped to the authenticated sender and immutable payload.
function mv_direct_attempt($raw,$now=null){
 $now=$now??time();
 if(!is_string($raw)||!preg_match('/^[1-9][0-9]{9}:[a-f0-9]{32}$/D',$raw))err('Invalid message attempt',400);
 $issued=(int)substr($raw,0,10);if($issued<$now-86400||$issued>$now+300)err('Message retry expired. Check the conversation before sending again.',409);
 return $raw;
}
function mv_direct_digest($peer,$body,$reply){return hash('sha256',json_encode([(string)$peer,$body,(string)$reply],JSON_THROW_ON_ERROR));}
function mv_direct_text_write($uid,$peer,$body,$reply,$attempt,$authorizeNew){
 return mv_db_transaction(function()use($uid,$peer,$body,$reply,$attempt,$authorizeNew){
  global $db;mv_lock_accounts($uid,$peer);chat_require($peer);
  if(is_blocked($uid,$peer))err('Account unavailable',403);
  if($attempt!==null){
   mv_direct_attempt($attempt);$digest=mv_direct_digest($peer,$body,$reply);
   $old=q('SELECT id,client_digest FROM messages WHERE sender_id=? AND client_key=? FOR UPDATE',[$uid,$attempt])->fetch();
   if($old){if(!is_string($old['client_digest'])||!hash_equals($old['client_digest'],$digest))err('Message retry payload changed',409);return ['id'=>(int)$old['id'],'new'=>false];}
  }else $digest=null;
  $replyId=$authorizeNew();
  q('INSERT INTO messages(sender_id,receiver_id,body,reply_to,client_key,client_digest) VALUES(?,?,?,?,?,?)',[$uid,$peer,$body,$replyId,$attempt,$digest]);
  return ['id'=>(int)$db->lastInsertId(),'new'=>true];
 });
}
function chat_archived($user,$peer){return (bool)q('SELECT 1 FROM mv_chat_prefs WHERE user_id=? AND peer_id=? AND archived=1',[$user,$peer])->fetchColumn();}
// Per-viewer timers use Clear for me flags and leave the other participant's copy alone.
function chat_expire_mine($uid){
 $cleared=[];
 $prefs=q('SELECT peer_id,auto_clear,clear_from FROM mv_chat_prefs WHERE user_id=? AND auto_clear>0 AND next_clear<=UNIX_TIMESTAMP() AND clear_from+auto_clear<=UNIX_TIMESTAMP()',[$uid])->fetchAll();
 foreach($prefs as $p){
  $values=[$uid,$p['peer_id'],$p['clear_from'],$p['auto_clear']];
  $count=q('UPDATE messages SET hid_s=1 WHERE sender_id=? AND receiver_id=? AND hid_s=0 AND created_at>=FROM_UNIXTIME(?) AND created_at<=FROM_UNIXTIME(UNIX_TIMESTAMP()-?)',$values)->rowCount();
  $count+=q('UPDATE messages SET hid_r=1 WHERE receiver_id=? AND sender_id=? AND hid_r=0 AND created_at>=FROM_UNIXTIME(?) AND created_at<=FROM_UNIXTIME(UNIX_TIMESTAMP()-?)',$values)->rowCount();
  if($count)$cleared[$p['peer_id']]=true;
  q('UPDATE mv_chat_prefs SET next_clear=UNIX_TIMESTAMP()+60 WHERE user_id=? AND peer_id=?',[$uid,$p['peer_id']]);
 }
 return $cleared;
}
function chat_push($to,$from){if(chat_archived($to,$from)||q('SELECT muted FROM mv_chat_prefs WHERE user_id=? AND peer_id=?',[$to,$from])->fetchColumn())return [];return push_to($to);}
function chat_locked($user,$peer){return (bool)q('SELECT 1 FROM mv_chat_prefs WHERE user_id=? AND peer_id=? AND locked=1',[$user,$peer])->fetchColumn();}
function chat_granted(){global $uid;static $v=null;if($v!==null)return $v;$t=(string)($_COOKIE['mv_chat_grant']??'');return $v=preg_match('/^[a-f0-9]{64}$/D',$t)&&q('SELECT 1 FROM mv_chat_grants WHERE token_hash=? AND user_id=? AND expires>UNIX_TIMESTAMP()',[hash('sha256',$t),$uid])->fetchColumn();}
function chat_require($peer){global $uid;if(chat_locked($uid,$peer)&&!chat_granted())err('Chat is locked',403);}
function chat_grant(){global $uid;$t=bin2hex(random_bytes(32));q('DELETE FROM mv_chat_grants WHERE user_id=? AND expires<=UNIX_TIMESTAMP()',[$uid]);q('INSERT INTO mv_chat_grants VALUES(?,?,UNIX_TIMESTAMP()+600)',[hash('sha256',$t),$uid]);setcookie('mv_chat_grant',$t,['expires'=>time()+600,'path'=>'/','httponly'=>true,'samesite'=>'Strict','secure'=>true]);}
function chat_revoke(){global $uid;$t=(string)($_COOKIE['mv_chat_grant']??'');if($t)q('DELETE FROM mv_chat_grants WHERE token_hash=? AND user_id=?',[hash('sha256',$t),$uid]);setcookie('mv_chat_grant','',['expires'=>1,'path'=>'/','httponly'=>true,'samesite'=>'Strict','secure'=>true]);}
function chat_secret_valid($kind,$secret){return $kind==='pin'?preg_match('/^[0-9]{6,12}$/D',$secret):($kind==='pattern'&&preg_match('/^[1-9]{6,9}$/D',$secret)&&strlen(count_chars($secret,3))===strlen($secret));}
function chat_message_access($mid){global $uid;$r=q('SELECT IF(sender_id=?,receiver_id,sender_id) p FROM messages WHERE id=? AND (sender_id=? OR receiver_id=?)',[$uid,$mid,$uid,$uid])->fetch();if(!$r)err('Message not found',404);chat_require((int)$r['p']);}
function chat_media_access($pattern,$exact=null){global $uid;
 $rs=q('SELECT IF(sender_id=?,receiver_id,sender_id) p FROM messages WHERE (sender_id=? OR receiver_id=?) AND (body LIKE ? OR body=?) AND deleted=0 AND NOT(sender_id=? AND hid_s=1) AND NOT(receiver_id=? AND hid_r=1)',[$uid,$uid,$uid,$pattern,$exact,$uid,$uid])->fetchAll(PDO::FETCH_COLUMN);
 if(!$rs)return false;
 foreach($rs as $p)if(!is_blocked($uid,(int)$p)&&(!chat_locked($uid,(int)$p)||chat_granted()))return true;
 return false;
}
function chat_privacy_action($a,$in,$post){global $uid;
 if($a==='chat_privacy'){$kind=q('SELECT kind FROM mv_chat_secrets WHERE user_id=?',[$uid])->fetchColumn();out(['kind'=>$kind?:'','unlocked'=>chat_granted()]);}
 if(!$post)err('POST required',405);
 if($a==='chat_secret_set'){rl('mvsetup:'.$uid,5,300);$kind=(string)($in['kind']??'');$secret=(string)($in['secret']??'');
  if(!chat_secret_valid($kind,$secret))err('Use a 6–12 digit PIN or a pattern of at least 6 different dots');
  if(!password_verify((string)($in['password']??''),q('SELECT pass FROM users WHERE id=?',[$uid])->fetchColumn()))err('Account password is incorrect',403);
  q('INSERT INTO mv_chat_secrets VALUES(?,?,?) ON DUPLICATE KEY UPDATE kind=VALUES(kind),secret_hash=VALUES(secret_hash)',[$uid,$kind,password_hash($secret,PASSWORD_DEFAULT)]);q('DELETE FROM mv_chat_grants WHERE user_id=?',[$uid]);chat_grant();out(['ok'=>1]);}
 if($a==='chat_unlock'){rl('mvunlock:'.$uid,5,300);$r=q('SELECT kind,secret_hash FROM mv_chat_secrets WHERE user_id=?',[$uid])->fetch();if(!$r||!chat_secret_valid($r['kind'],(string)($in['secret']??''))||!password_verify((string)$in['secret'],$r['secret_hash']))err('Incorrect chat lock',403);chat_revoke();chat_grant();out(['ok'=>1]);}
 if($a==='chat_relock'){chat_revoke();out(['ok'=>1]);}
 if($a==='chat_pref'){rl('mvpref:'.$uid,20,60);$w=thread_peer((string)($in['tk']??''));if(!$w)err('Chat not found',404);$act=(string)($in['action']??'');chat_require($w);
  if(in_array($act,['lock','unlock'],true)){if(!chat_granted())err('Unlock required',403);q('INSERT INTO mv_chat_prefs(user_id,peer_id,locked) VALUES(?,?,?) ON DUPLICATE KEY UPDATE locked=VALUES(locked)',[$uid,$w,$act==='lock'?1:0]);out(['ok'=>1]);}
  if(in_array($act,['archive','unarchive'],true)){q('INSERT INTO mv_chat_prefs(user_id,peer_id,archived) VALUES(?,?,?) ON DUPLICATE KEY UPDATE archived=VALUES(archived)',[$uid,$w,$act==='archive'?1:0]);out(['ok'=>1,'unread'=>unread(),'nu'=>nunread(),'mr'=>mreq_count()]);}
  if($act==='mute'){
   if(!is_bool($in['on']??null))err('Choose a mute setting.');
   q('INSERT INTO mv_chat_prefs(user_id,peer_id,muted) VALUES(?,?,?) ON DUPLICATE KEY UPDATE muted=VALUES(muted)',[$uid,$w,(int)$in['on']]);
   out(['ok'=>1]);
  }
  if($act==='auto_clear'){
   if(!in_array($in['seconds']??null,[0,86400,604800,2592000],true))err('Choose a valid duration.');
   q('INSERT INTO mv_chat_prefs(user_id,peer_id,auto_clear,clear_from) VALUES(?,?,?,UNIX_TIMESTAMP()) ON DUPLICATE KEY UPDATE auto_clear=VALUES(auto_clear),clear_from=VALUES(clear_from)',[$uid,$w,$in['seconds']]);
   out(['ok'=>1,'since'=>time()]);
  }
  if($act==='clear'){q('UPDATE messages SET hid_s=1 WHERE sender_id=? AND receiver_id=?',[$uid,$w]);q('UPDATE messages SET hid_r=1 WHERE receiver_id=? AND sender_id=?',[$uid,$w]);out(['ok'=>1]);}}
 err('Unknown action',404);
}
