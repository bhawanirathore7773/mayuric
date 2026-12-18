<?php
if(!defined('MAYURIC_CHAT_SCHEDULE')){http_response_code(404);exit;}
function mv_sched_enabled(){return defined('MV_CHAT_SCHEDULE_ENABLED')&&MV_CHAT_SCHEDULE_ENABLED===true;}
function mv_sched_init(){
 q("CREATE TABLE IF NOT EXISTS mv_chat_schedule(id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,sender_id INT UNSIGNED NOT NULL,peer_id INT UNSIGNED NOT NULL,body VARCHAR(2000) NOT NULL,send_at BIGINT UNSIGNED NOT NULL,client_key CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,digest CHAR(64) CHARACTER SET ascii NOT NULL,state VARCHAR(10) NOT NULL DEFAULT 'pending',message_id BIGINT UNSIGNED NULL,updated BIGINT UNSIGNED NOT NULL,UNIQUE KEY sender_key(sender_id,client_key),KEY due(state,send_at,id),KEY owner_peer(sender_id,peer_id,state,send_at),KEY updated_state(state,updated)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}
function mv_sched_ready(){
 if(!mv_sched_enabled())return false;
 $last=q("SELECT v FROM settings WHERE k='mv_sched_beat'")->fetchColumn();
 return $last!==false&&(int)$last>=time()-180;
}
function mv_sched_time($v,$now){
 if(!is_int($v)||$v%60!==0||$v<$now+30||$v>$now+366*86400)err('Choose a future minute within the next year');
 return $v;
}
function mv_sched_body($v){
 if(!is_string($v)||!mb_check_encoding($v,'UTF-8'))err('Invalid message');
 $v=trim($v);if($v===''||mb_strlen($v)>2000||strpos($v,'[[')!==false)err('Schedule plain text only (1–2000 characters)');
 return $v;
}
function mv_sched_allowed($sender,$peer){
 if($sender===$peer||$sender<1||$peer<1)return false;
 if((int)q('SELECT COUNT(*) FROM users WHERE id IN (?,?)',[$sender,$peer])->fetchColumn()!==2)return false;
 // Also runs inside the delivery transaction with both account rows locked.
 // No delayed send may bypass a sanction applied after scheduling.
 if(!mv_account_feature_allowed(mv_account_status($sender),'message')||mv_account_full_block(mv_account_status($peer)['status']))return false;
 if(q('SELECT 1 FROM blocks WHERE (blocker=? AND blocked=?) OR (blocker=? AND blocked=?)',[$sender,$peer,$peer,$sender])->fetchColumn())return false;
 if(q('SELECT 1 FROM mv_chat_prefs WHERE user_id=? AND peer_id=? AND locked=1',[$sender,$peer])->fetchColumn())return false;
 $connected=(bool)q('SELECT 1 FROM follows WHERE status=1 AND ((follower_id=? AND followee_id=?) OR (follower_id=? AND followee_id=?)) LIMIT 1',[$sender,$peer,$peer,$sender])->fetchColumn();
 $in=q('SELECT state FROM chat_req WHERE sender=? AND target=?',[$peer,$sender])->fetchColumn();
 if($in!==false&&(int)$in===0&&!$connected)return false;
 if($connected||!(int)q('SELECT priv FROM users WHERE id=?',[$peer])->fetchColumn())return true;
 $out=q('SELECT state FROM chat_req WHERE sender=? AND target=?',[$sender,$peer])->fetchColumn();
 return $out!==false&&(int)$out===1;
}
function mv_sched_action($action,$in,$post,$uid){
 if(!mv_sched_enabled())err('Scheduled messages are not enabled',503);
 if(($action==='schedule_list')===$post)err('Method not allowed',405);
 rl('sched:'.$uid,30,60);
 $peer=thread_peer((string)($_GET['t']??''));if(!$peer)err('Chat not found',404);
 chat_require($peer);if(chat_locked($uid,$peer))err('Scheduling is unavailable in locked chats',403);
 if(q("SELECT v FROM settings WHERE k='mv_sched_beat'")->fetchColumn()===false){if($action==='schedule_list')out(['ready'=>false,'items'=>[]]);err('Automatic delivery is temporarily unavailable',503);}
 if($action==='schedule_list')out(['ready'=>mv_sched_ready(),'items'=>q("SELECT id,body,send_at,state FROM mv_chat_schedule WHERE sender_id=? AND peer_id=? AND state IN ('pending','failed') ORDER BY send_at,id LIMIT 50",[$uid,$peer])->fetchAll()]);
 if($action==='schedule_cancel'){
  $id=$in['id']??null;if(!is_int($id)&&!(is_string($id)&&ctype_digit($id)))err('Invalid schedule');
  if(!q("UPDATE mv_chat_schedule SET state='cancelled',body='',updated=UNIX_TIMESTAMP() WHERE id=? AND sender_id=? AND peer_id=? AND state IN ('pending','failed')",[$id,$uid,$peer])->rowCount())err('Schedule already sent or unavailable',409);
  out(['ok'=>1]);
 }
 if(!mv_sched_ready())err('Automatic delivery is temporarily unavailable. Try again later.',503);
 $now=(int)q('SELECT UNIX_TIMESTAMP()')->fetchColumn();
 if($action==='schedule_edit'){
  $id=$in['id']??null;if(!is_int($id)&&!(is_string($id)&&ctype_digit($id)))err('Invalid schedule');
  $at=mv_sched_time($in['send_at']??null,$now);
  if(!mv_sched_allowed($uid,$peer))err('Messaging is unavailable',403);
  if(!q("UPDATE mv_chat_schedule SET send_at=?,state='pending',updated=UNIX_TIMESTAMP() WHERE id=? AND sender_id=? AND peer_id=? AND state IN ('pending','failed')",[$at,$id,$uid,$peer])->rowCount())err('Schedule already sent or unavailable',409);
  out(['ok'=>1]);
 }
 if($action!=='schedule_create')err('Invalid action',404);
 $key=$in['key']??null;if(!is_string($key)||!preg_match('/^[a-f0-9]{32}$/D',$key))err('Invalid schedule key');
 $body=mv_sched_body($in['body']??null);$at=$in['send_at']??null;if(!is_int($at))err('Invalid schedule time');
 $digest=hash('sha256',json_encode([$peer,$body,$at],JSON_THROW_ON_ERROR));
 $r=mv_db_transaction(function()use($uid,$peer,$key,$digest,$body,$at,$now){
  global $db;mv_lock_accounts($uid,$peer);
  $old=q('SELECT id,digest,state FROM mv_chat_schedule WHERE sender_id=? AND client_key=? FOR UPDATE',[$uid,$key])->fetch();
  if($old){if(!hash_equals($old['digest'],$digest))err('Schedule retry changed. Check Scheduled messages first.',409);return ['id'=>$old['id'],'state'=>$old['state']];}
  mv_sched_time($at,$now);if(!mv_sched_allowed($uid,$peer))err('Scheduling requires an available, unlocked conversation',403);
  if((int)q("SELECT COUNT(*) FROM mv_chat_schedule WHERE sender_id=? AND state IN ('pending','failed')",[$uid])->fetchColumn()>=30)err('Maximum 30 scheduled messages',429);
  q('INSERT INTO mv_chat_schedule(sender_id,peer_id,body,send_at,client_key,digest,updated) VALUES(?,?,?,?,?,?,UNIX_TIMESTAMP())',[$uid,$peer,$body,$at,$key,$digest]);
  return ['id'=>$db->lastInsertId(),'state'=>'pending'];
 });out($r);
}
function mv_sched_deliver($id,$sender,$peer){
 return mv_db_transaction(function()use($id,$sender,$peer){
  global $db;
  $ids=[$sender,$peer];sort($ids,SORT_NUMERIC);
  foreach($ids as $account)q('SELECT id FROM users WHERE id=? FOR UPDATE',[$account])->fetchColumn();
  $row=q("SELECT * FROM mv_chat_schedule WHERE id=? AND sender_id=? AND peer_id=? AND state='pending' AND send_at<=UNIX_TIMESTAMP() FOR UPDATE",[$id,$sender,$peer])->fetch();
  if(!$row)return 'skipped';
  if(!q('SELECT 1 FROM users WHERE id=?',[$sender])->fetchColumn()){q('DELETE FROM mv_chat_schedule WHERE id=?',[$id]);return 'removed';}
  if(!mv_sched_allowed($sender,$peer)||$row['send_at']<time()-86400){q("UPDATE mv_chat_schedule SET state='failed',updated=UNIX_TIMESTAMP() WHERE id=?",[$id]);return 'failed';}
  q('INSERT INTO messages(sender_id,receiver_id,body) VALUES(?,?,?)',[$sender,$peer,$row['body']]);
  $mid=$db->lastInsertId();q("UPDATE mv_chat_schedule SET state='sent',body='',message_id=?,updated=UNIX_TIMESTAMP() WHERE id=?",[$mid,$id]);return 'sent';
 });
}
