<?php
if (!defined('MAYURIC_POSTS')) { http_response_code(404); exit; }

function p_migration_ready(){
 return q("SELECT v FROM settings WHERE k='mv_posts_v25'")->fetchColumn()==='1';
}
function p_migration_sql(){
 $sql=file_get_contents(__DIR__.'/posts-schema.sql');
 if($sql===false)throw new RuntimeException('Missing posts migration');
 return $sql;
}
function p_index_definitions(){
 return [
  'mv_posts'=>['active_timeline'=>'archived,deleted_at,publish_at,id','deleted_expiry'=>'deleted_at,id','owner_created'=>'user_id,created'],
  'mv_post_stage'=>['gc_file'=>'file','gc_thumb'=>'thumb','gc_fullfile'=>'fullfile'],
  'mv_post_media'=>['gc_file'=>'file','gc_thumb'=>'thumb','gc_fullfile'=>'fullfile'],
  'mv_post_comments'=>['author_posts'=>'user_id,post_id'],
  'mv_post_views'=>['viewer_posts'=>'user_id,post_id'],'mv_post_reel_view_counts'=>['viewer_posts'=>'user_id,post_id'],'mv_post_reel_meta'=>['content_hash'=>'content_sha256'],
  'mv_post_votes'=>['voter_posts'=>'user_id,post_id'],
  'mv_post_reel_events'=>['expiry'=>'ts','post_recent'=>'post_id,ts','viewer_recent'=>'user_id,generation,ts'],'mv_post_reel_watches'=>['viewer_recent'=>'user_id,generation,updated','post_recent'=>'post_id,created','expiry'=>'created'],'mv_post_media_tags'=>['tagged_user'=>'user_id,media_id'],'mv_post_media_tag_details'=>['pending'=>'user_id,status,media_id']
 ];
}
function p_index_columns($table,$name){
 return q('SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index SEPARATOR ",") FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=? AND index_name=?',[$table,$name])->fetchColumn();
}
// Read-only deployment audit. Check the cumulative schema and critical constraints.
function p_migration_issues(){
 $issues=[];$sql=p_migration_sql();
 preg_match_all('/CREATE TABLE IF NOT EXISTS (mv_post\w*)\s*\(/i',$sql,$m);
 if(!$m[1])throw new RuntimeException('Empty posts schema');
 $tables=array_column(q('SELECT table_name AS table_name,engine AS engine FROM information_schema.tables WHERE table_schema=DATABASE()')->fetchAll(),'engine','table_name');
 foreach($m[1] as $table)if(strtolower($tables[$table]??'')!=='innodb')$issues[]='Missing or non-InnoDB table: '.$table;
 // Check declared column types/lengths and explicit binary collation.
 $columns=[];foreach(q('SELECT table_name AS table_name,column_name AS column_name,data_type AS data_type,column_type AS column_type,character_maximum_length AS character_maximum_length,collation_name AS collation_name,is_nullable AS is_nullable FROM information_schema.columns WHERE table_schema=DATABASE()')->fetchAll() as $c)$columns[$c['table_name']][$c['column_name']]=$c;
 foreach(explode(';',$sql) as $stmt){
  if(!preg_match('/^\s*CREATE TABLE IF NOT EXISTS (mv_post\w*)\s*\((.*)\)\s*ENGINE=/is',$stmt,$match))continue;
  $table=$match[1];
  foreach(preg_split('/,(?![^()]*\))/',$match[2]) as $definition){
   if(!preg_match('/^\s*\x60?(\w+)\x60?\s+(BIGINT|INT|SMALLINT|TINYINT|VARCHAR|CHAR|MEDIUMTEXT|MEDIUMBLOB)(?:\((\d+)\))?(\s+UNSIGNED)?/i',$definition,$field))continue;
   $name=$field[1];$type=strtolower($field[2]);$c=$columns[$table][$name]??null;
   if(!$c||$c['data_type']!==$type||(in_array($type,['char','varchar'],true)&&(int)$c['character_maximum_length']!==(int)($field[3]??0))||(in_array($type,['bigint','int','smallint','tinyint'],true)&&(!empty($field[4])!==(strpos($c['column_type'],'unsigned')!==false)))){$issues[]='Missing or incompatible column: '.$table.'.'.$name;continue;}
   if(stripos($definition,'COLLATE ascii_bin')!==false&&$c['collation_name']!=='ascii_bin')$issues[]='Incompatible collation: '.$table.'.'.$name;
   if(preg_match('/\b(?:NOT NULL|PRIMARY KEY)\b/i',$definition)&&$c['is_nullable']!=='NO')$issues[]='Incompatible nullable column: '.$table.'.'.$name;
  }
 }
 foreach(p_index_definitions() as $table=>$defs)foreach($defs as $name=>$columns)if(p_index_columns($table,$name)!==$columns)$issues[]='Missing or incompatible index: '.$table.'.'.$name;
 $keys=['mv_posts'=>['owner_attempt'=>'user_id,client_key'],'mv_post_comments'=>['attempt'=>'user_id,client_key'],'mv_post_publish_attempts'=>['PRIMARY'=>'user_id,client_key'],'mv_post_reacts'=>['PRIMARY'=>'post_id,user_id'],'mv_post_saves'=>['PRIMARY'=>'user_id,post_id'],'mv_post_votes'=>['PRIMARY'=>'post_id,user_id'],'mv_post_lqip'=>['PRIMARY'=>'file'],'mv_post_reel_meta'=>['PRIMARY'=>'post_id'],'mv_post_reel_view_counts'=>['PRIMARY'=>'post_id,user_id'],'mv_post_reel_milestones'=>['PRIMARY'=>'post_id,threshold'],'mv_post_reel_qoe'=>['PRIMARY'=>'day_no,quality,network'],'mv_post_reel_events'=>['PRIMARY'=>'user_id,event_key'],'mv_post_reel_stats'=>['PRIMARY'=>'post_id'],'mv_post_reel_stat_watches'=>['PRIMARY'=>'session_key'],'mv_post_reel_watches'=>['PRIMARY'=>'session_key'],'mv_post_reel_epochs'=>['PRIMARY'=>'user_id'],'mv_post_media_notes'=>['PRIMARY'=>'media_id'],'mv_post_media_tags'=>['PRIMARY'=>'media_id,user_id'],'mv_post_stage_receipts'=>['PRIMARY'=>'token'],'mv_post_media_tag_details'=>['PRIMARY'=>'media_id,user_id'],'mv_post_tag_policy'=>['PRIMARY'=>'user_id'],'mv_post_audio'=>['PRIMARY'=>'post_id'],'mv_post_audio_uses'=>['PRIMARY'=>'post_id'],'mv_post_audio_saves'=>['PRIMARY'=>'user_id,audio_key']];
 foreach($keys as $table=>$defs)foreach($defs as $name=>$columns){
  $nonUnique=q('SELECT MAX(non_unique) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=? AND index_name=?',[$table,$name])->fetchColumn();
  if(p_index_columns($table,$name)!==$columns||$nonUnique===null||(int)$nonUnique!==0)$issues[]='Missing or incompatible uniqueness: '.$table.'.'.$name;
 }
 $cascade=q("SELECT 1 FROM information_schema.key_column_usage k JOIN information_schema.referential_constraints r ON r.constraint_schema=k.constraint_schema AND r.constraint_name=k.constraint_name AND r.table_name=k.table_name WHERE k.table_schema=DATABASE() AND k.table_name='mv_post_reel_meta' AND k.column_name='post_id' AND k.referenced_table_schema=DATABASE() AND k.referenced_table_name='mv_posts' AND k.referenced_column_name='id' AND r.delete_rule='CASCADE' LIMIT 1")->fetchColumn();
 if(!$cascade)$issues[]='Missing Reel metadata cascade';
 $eventCascade=q("SELECT 1 FROM information_schema.key_column_usage k JOIN information_schema.referential_constraints r ON r.constraint_schema=k.constraint_schema AND r.constraint_name=k.constraint_name AND r.table_name=k.table_name WHERE k.table_schema=DATABASE() AND k.table_name='mv_post_reel_events' AND k.column_name='post_id' AND k.referenced_table_schema=DATABASE() AND k.referenced_table_name='mv_posts' AND k.referenced_column_name='id' AND r.delete_rule='CASCADE' LIMIT 1")->fetchColumn();
 if(!$eventCascade)$issues[]='Missing Reel event cascade';
 foreach([['mv_post_audio_uses','post_id','mv_posts','id'],['mv_post_audio','post_id','mv_posts','id'],['mv_post_reel_stats','post_id','mv_posts','id'],['mv_post_reel_view_counts','post_id','mv_posts','id'],['mv_post_reel_milestones','post_id','mv_posts','id'],['mv_post_reel_stat_watches','session_key','mv_post_reel_watches','session_key']] as [$table,$col,$ref,$refcol]){
  $ok=q("SELECT 1 FROM information_schema.key_column_usage k JOIN information_schema.referential_constraints r ON r.constraint_schema=k.constraint_schema AND r.constraint_name=k.constraint_name AND r.table_name=k.table_name WHERE k.table_schema=DATABASE() AND k.table_name=? AND k.column_name=? AND k.referenced_table_schema=DATABASE() AND k.referenced_table_name=? AND k.referenced_column_name=? AND r.delete_rule='CASCADE' LIMIT 1",[$table,$col,$ref,$refcol])->fetchColumn();
  if(!$ok)$issues[]='Missing Reel stats cascade: '.$table;
 }
 return $issues;
}
function posts_init($manual=false) {
 global $db;
 if(p_migration_ready())return;
 if(!$manual&&defined('POST_MANUAL_MIGRATION')&&POST_MANUAL_MIGRATION===true)throw new RuntimeException('Posts migration required');
 if($db->inTransaction())throw new LogicException('Migration must run outside a transaction');
 $lock='mv_migrate_'.substr(hash('sha256',(string)q('SELECT DATABASE()')->fetchColumn()),0,32);
 if((int)q('SELECT GET_LOCK(?,10)',[$lock])->fetchColumn()!==1)throw new RuntimeException('Posts migration busy');
 try{
  if(p_migration_ready())return;
  // MySQL DDL implicitly commits; never advertise readiness before all steps succeed.
  foreach(explode(';',p_migration_sql()) as $stmt)if(trim($stmt)!=='')q(trim($stmt));
  q('INSERT IGNORE INTO mv_post_review(target_type,target_id,case_key,state,updated) SELECT target_type,target_id,LOWER(REPLACE(UUID(),\'-\',\'\')),0,UNIX_TIMESTAMP() FROM mv_post_reports GROUP BY target_type,target_id');
  if(!q("SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='mv_post_reel_meta' AND column_name='content_sha256'")->fetchColumn())q('ALTER TABLE mv_post_reel_meta ADD COLUMN content_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL');
  p_performance_indexes();
  $issues=p_migration_issues();if($issues)throw new RuntimeException(implode('; ',$issues));
  q("INSERT IGNORE INTO settings(k,v) VALUES('mv_posts_enabled','0')");
  $values=[];for($i=1;$i<=25;$i++)$values[]="('mv_posts_v".$i."','1')";
  q('INSERT INTO settings(k,v) VALUES'.implode(',',$values)." ON DUPLICATE KEY UPDATE v='1'");
 }finally{q('SELECT RELEASE_LOCK(?)',[$lock]);}
}
function p_performance_indexes(){
 foreach(p_index_definitions() as $table=>$defs)foreach($defs as $name=>$columns){
  $existing=p_index_columns($table,$name);
  if($existing!==null&&$existing!==false){if($existing!==$columns)throw new RuntimeException('Incompatible index: '.$table.'.'.$name);continue;}
  try{q("ALTER TABLE $table ADD INDEX $name ($columns)");}
  catch(PDOException $e){if((int)($e->errorInfo[1]??0)!==1061)throw $e;}
  if(p_index_columns($table,$name)!==$columns)throw new RuntimeException('Incompatible index: '.$table.'.'.$name);
 }
}
// HTTP-only guard; CLI dispatcher tests exercise this separately.
function p_request_guard($method,$header,$site) {
    if(!in_array($method,['GET','POST'],true))err('Method not allowed',405);
    if(in_array($site,['cross-site','same-site'],true))err('Cross-origin request denied',403);
    if($method==='POST'&&$header!=='1')err('Bad request',403);
}
// A stale tab may keep old UI state while another tab replaces the shared cookie.
// This header is a consistency check, never an authentication credential.
function p_account_guard($expected,$uid,$required=false) {
    if(($required||$expected!==null)&&(!is_string($expected)||$expected!==(string)$uid))err('Account changed. Refresh and try again.',409);
}
// Reject ambiguous JSON IDs before selecting rows.
function p_comment_id($raw,$allowZero=false){
 if(!is_int($raw)&&!is_string($raw))err('Invalid comment');
 $value=(string)$raw;if(!preg_match($allowZero?'/^(?:0|[1-9][0-9]{0,18})$/D':'/^[1-9][0-9]{0,18}$/D',$value))err('Invalid comment');
 $id=filter_var($value,FILTER_VALIDATE_INT);if($id===false||$id<0||(!$allowZero&&$id===0))err('Invalid comment');return $id;
}
function p_media_account($uid){if(array_key_exists('account',$_GET)&&(!is_string($_GET['account'])||$_GET['account']!==(string)$uid))err("This post isn't available",404);}
// Optional conservative staging guard. Existing global request limits always apply.
function p_spam_guard_enabled(){return (string)q("SELECT v FROM settings WHERE k='mv_spam_guard'")->fetchColumn()==='1';}
function p_spam_text($text){return mb_strtolower(trim(preg_replace('/[\p{Z}\s]+/u',' ',$text)??$text),'UTF-8');}
function p_spam_retry($seconds){
 if(!headers_sent())header('Retry-After: '.max(1,(int)$seconds));
 err('Too many comments on this post. Please try again shortly.',429);
}
// Caller holds the actor account lock and the post lock. Only fresh attempts
// reach these checks; do not inspect other users' text or disclose their data.
function p_comment_spam_guard($uid,$post,$body=null){
 if(!p_spam_guard_enabled())return;
 $rows=q('SELECT c.created,c.body,EXISTS(SELECT 1 FROM mv_post_voice v WHERE v.comment_id=c.id) voice,UNIX_TIMESTAMP() db_now FROM mv_post_comments c WHERE c.user_id=? AND c.post_id=? AND c.created>UNIX_TIMESTAMP()-300 ORDER BY c.id DESC LIMIT 30',[$uid,$post])->fetchAll();
 if(!$rows)return;$now=(int)$rows[0]['db_now'];$burst=[];$matches=0;$normalized=$body===null?null:p_spam_text($body);
 foreach($rows as $row){$created=(int)$row['created'];if($created>$now-30)$burst[]=$created;if($normalized!==null&&!$row['voice']&&p_spam_text($row['body'])===$normalized)$matches++;}
 if(count($burst)>=8){sort($burst);p_spam_retry($burst[count($burst)-8]+30-$now);}
 if($matches>=3)err('Repeated comment. Please write something different.',409);
}
function p_caption_spam_guard($uid,$caption){
 if(!p_spam_guard_enabled())return;$normalized=p_spam_text($caption);if($normalized==='')return;
 $rows=q('SELECT p.caption FROM mv_posts p WHERE p.user_id=? AND p.created>UNIX_TIMESTAMP()-3600 AND NOT EXISTS(SELECT 1 FROM mv_post_media m WHERE m.post_id=p.id) AND NOT EXISTS(SELECT 1 FROM mv_post_options o WHERE o.post_id=p.id) AND NOT EXISTS(SELECT 1 FROM mv_post_quotes z WHERE z.post_id=p.id) ORDER BY p.id DESC LIMIT 50',[$uid])->fetchAll(PDO::FETCH_COLUMN);
 $matches=0;foreach($rows as $old)if(p_spam_text($old)===$normalized&&++$matches>=3)err('Repeated text post. Please write something different.',409);
}
function p_enabled() { return (int)q("SELECT COUNT(*) FROM settings WHERE k IN('mv_posts_enabled','mv_posts_v25') AND v='1'")->fetchColumn() === 2; }
function p_text($v,$n) {
    if (!is_string($v) || !mb_check_encoding($v,'UTF-8') || mb_strlen($v)>$n) err('Invalid text or text is too long');
    return trim($v);
}
function p_enum($v,$max) { if (!is_numeric($v) || (string)(int)$v !== (string)$v || (int)$v<0 || (int)$v>$max) err('Invalid option'); return (int)$v; }
function p_media_note($slide){
 $caption=p_text($slide['media_caption']??'',500);$tags=$slide['tags']??[];
 if(!is_array($tags)||!array_is_list($tags)||count($tags)>5)err('Choose up to five account tags per media');
 $names=[];foreach($tags as $name){if(!is_string($name)||!preg_match('/^[a-z0-9_.]{3,20}$/D',$name))err('Invalid media account tag');$names[$name]=true;}
 $points=$slide['tag_points']??[];if(!is_array($points)||count($points)>5)err('Invalid tag positions');$clean=[];
 foreach($points as $name=>$point){if(!isset($names[$name])||!is_array($point)||!is_int($point['x']??null)||!is_int($point['y']??null)||$point['x']<0||$point['x']>10000||$point['y']<0||$point['y']>10000)err('Invalid tag position');$clean[$name]=['x'=>$point['x'],'y'=>$point['y']];}
 return ['media_caption'=>$caption,'tags'=>array_keys($names),'tag_points'=>$clean];
}
function p_media_note_save($mediaId,$note,$uid){
 if($note['media_caption']!=='')q('INSERT INTO mv_post_media_notes VALUES(?,?)',[$mediaId,$note['media_caption']]);
 if(!$note['tags'])return;$u=(int)$uid;$ph=implode(',',array_fill(0,count($note['tags']),'?'));
 // Only existing active public accounts; a tag never grants audience access.
 $targets=q("SELECT t.id,t.username,COALESCE(tp.mode,0) mode FROM users t LEFT JOIN mv_post_tag_policy tp ON tp.user_id=t.id WHERE t.username IN ($ph) AND t.act=1 AND (t.priv=0 OR t.id=$u) AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=$u AND b.blocked=t.id) OR (b.blocker=t.id AND b.blocked=$u))",$note['tags'])->fetchAll();
 if(count($targets)!==count($note['tags']))err('One or more account tags are unavailable');
 foreach($targets as $target){$mode=(int)$target['id']===$u?0:(int)$target['mode'];if($mode===2)err('An account does not accept tags');$point=$note['tag_points'][$target['username']]??['x'=>5000,'y'=>5000];q('INSERT INTO mv_post_media_tags VALUES(?,?)',[$mediaId,$target['id']]);q('INSERT INTO mv_post_media_tag_details VALUES(?,?,?,?,?)',[$mediaId,$target['id'],$point['x'],$point['y'],$mode===1?0:1]);}
}
function p_key($v) { if (!is_string($v)||!preg_match('/^[a-f0-9]{32}$/D',$v)) err('Invalid attempt key'); return $v; }
function p_pk() { $s='';$alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';for($i=0;$i<11;$i++)$s.=$alphabet[random_int(0,61)];return $s; }
function p_follow($a,$b) { return (bool)q('SELECT 1 FROM follows WHERE follower_id=? AND followee_id=? AND status=1',[$a,$b])->fetchColumn(); }

/* Collaborative attribution is active only for a currently public, nonsensitive
 * original and public coauthor with no block between the two authors.
 * Original ownership is never transferred and no private audience is widened. */
function p_collab_eligible() {
 return "a.priv=0 AND p.audience=0 AND p.sensitive=0 AND cu.priv=0
 AND NOT EXISTS(SELECT 1 FROM blocks cb WHERE (cb.blocker=p.user_id AND cb.blocked=cu.id) OR (cb.blocker=cu.id AND cb.blocked=p.user_id))";
}
function p_collab_active() { return 'c.status=1 AND '.p_collab_eligible(); }
function p_collab_actions($action,$in,$uid) {
 global $db;
 if($action==='p_collab_list'){
   $r=p_owner($_GET['pk']??'',$uid);
   out(['items'=>q('SELECT cu.username,c.status,('.p_collab_eligible().' AND p.deleted_at IS NULL AND p.archived=0 AND p.publish_at<=UNIX_TIMESTAMP() AND (p.expires IS NULL OR p.expires>UNIX_TIMESTAMP())) eligible FROM mv_post_collabs c JOIN mv_posts p ON p.id=c.post_id JOIN users a ON a.id=p.user_id JOIN users cu ON cu.id=c.user_id WHERE c.post_id=? AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=? AND b.blocked=cu.id) OR (b.blocker=cu.id AND b.blocked=?)) ORDER BY c.created LIMIT 3',[$r['id'],$uid,$uid])->fetchAll()]);
 }
 if($action==='p_collab_inbox'){
   $visible='('.p_collab_eligible().' AND '.p_vis($uid).')';out(['items'=>q('SELECT p.pk,CASE WHEN '.$visible.' THEN a.username ELSE NULL END username,c.status FROM mv_post_collabs c JOIN mv_posts p ON p.id=c.post_id JOIN users a ON a.id=p.user_id JOIN users cu ON cu.id=c.user_id WHERE c.user_id=? AND c.status IN(0,1) ORDER BY c.created DESC LIMIT 100',[$uid])->fetchAll()]);
 }
 rl('postcollab:'.$uid,20,3600);
 $pk=$in['pk']??'';if(!is_string($pk)||!preg_match('/^[A-Za-z0-9]{11}$/D',$pk))err('Post unavailable',404);
 $db->beginTransaction();$to=0;$push=false;
 if($action==='p_collab_invite'||$action==='p_collab_remove'){
   $r=p_owner($pk,$uid,true);$id=$r['id'];$username=p_text($in['username']??'',20);
   $peer=q('SELECT id FROM users WHERE username=?',[$username])->fetchColumn();
   if(!$peer||(int)$peer===(int)$uid)err('Account unavailable',404);
   if($action==='p_collab_remove'){
     q('DELETE FROM mv_post_collabs WHERE post_id=? AND user_id=?',[$id,$peer]);
   }else{
     if(!q('SELECT 1 FROM mv_posts p JOIN users a ON a.id=p.user_id JOIN users cu ON cu.id=? WHERE p.id=? AND '.p_collab_eligible().' AND '.p_vis($uid),[$peer,$id])->fetchColumn())err('Collaborations require an available public post and public account',409);
     $existing=q('SELECT status FROM mv_post_collabs WHERE post_id=? AND user_id=?',[$id,$peer])->fetchColumn();
     if($existing!==false){$db->commit();out(['ok'=>1]);}
     q('DELETE c FROM mv_post_collabs c LEFT JOIN users cu ON cu.id=c.user_id WHERE c.post_id=? AND (cu.id IS NULL OR EXISTS(SELECT 1 FROM blocks cb WHERE (cb.blocker=? AND cb.blocked=c.user_id) OR (cb.blocker=c.user_id AND cb.blocked=?)))',[$id,$uid,$uid]);
     if((int)q('SELECT COUNT(*) FROM mv_post_collabs WHERE post_id=?',[$id])->fetchColumn()>=3)err('Invite up to three collaborators',409);
     q('INSERT INTO mv_post_collabs VALUES(?,?,0,UNIX_TIMESTAMP(),NULL)',[$id,$peer]);
     $to=(int)$peer;$push=p_notify($to,'pcollab',$pk);
   }
 }else{
   // A collaborator may leave even if the source became private or blocked.
   $r=q('SELECT id,user_id FROM mv_posts WHERE pk=? FOR UPDATE',[$pk])->fetch();if(!$r){if($action==='p_collab_leave'){$db->commit();out(['ok'=>1]);}err('Invitation unavailable',404);}
   $id=$r['id'];$existing=q('SELECT status FROM mv_post_collabs WHERE post_id=? AND user_id=?',[$id,$uid])->fetchColumn();
   if($action==='p_collab_leave'){q('DELETE FROM mv_post_collabs WHERE post_id=? AND user_id=?',[$id,$uid]);}
   else{
     if($existing===false)err('Invitation unavailable',404);
     if(!q('SELECT 1 FROM mv_posts p JOIN users a ON a.id=p.user_id JOIN users cu ON cu.id=? WHERE p.id=? AND '.p_collab_eligible().' AND '.p_vis($uid),[$uid,$id])->fetchColumn())err('Invitation unavailable',404);
     if((int)$existing===0)q('UPDATE mv_post_collabs SET status=1,answered=UNIX_TIMESTAMP() WHERE post_id=? AND user_id=?',[$id,$uid]);
   }
 }
 $db->commit();if($push)p_event_push($to,['ok'=>1]);out(['ok'=>1]);
}


function p_moderator($uid){
 return defined('POST_MODERATOR_IDS')&&is_array(POST_MODERATOR_IDS)&&in_array((int)$uid,array_map('intval',POST_MODERATOR_IDS),true);
}
function p_review_enqueue($type,$id){
 q('INSERT IGNORE INTO mv_post_review(target_type,target_id,case_key,state,updated) VALUES(?,?,?,0,UNIX_TIMESTAMP())',[$type,$id,bin2hex(random_bytes(16))]);
}
function p_review_cursor($raw,$state,$type){
 if($raw==='')return null;
 if(!is_string($raw)||!preg_match('/^([0-2]):([0-3]):([1-9][0-9]{0,9}):([0-9]{1,10}):([a-f0-9]{32})$/D',$raw,$m)||(int)$m[1]!==$state||(int)$m[2]!==$type)err('Invalid review cursor');
 return [(int)$m[3],(int)$m[4],$m[5]];
}
function p_review_version($r,$public){
 // Reason distribution can change without changing total report count.
 $n=q('SELECT reason,COUNT(*) count FROM mv_post_reports WHERE target_type=? AND target_id=? GROUP BY reason ORDER BY reason',[$r['target_type'],$r['target_id']])->fetchAll();
 $last=q('SELECT COALESCE(MAX(id),0) FROM mv_post_review_log WHERE case_key=?',[$r['case_key']])->fetchColumn();
 $cover=(int)$r['target_type']===0?q('SELECT thumb,fullfile FROM mv_post_media WHERE post_id=? AND pos=0',[$r['target_id']])->fetch():null;
 return hash('sha256',json_encode([$r['case_key'],$r['state'],$n,$last,$public?:null,$cover],JSON_THROW_ON_ERROR));
}
// Public review only, including quarantined items. Never expose hidden words,
// private accounts, blocked parties, raw voice bytes or reporter identities.
function p_review_public($r,$uid){
 $u=(int)$uid;$type=(int)$r['target_type'];
 $base="a.priv=0 AND p.audience=0 AND p.deleted_at IS NULL AND p.archived=0 AND p.publish_at<=UNIX_TIMESTAMP() AND (p.expires IS NULL OR p.expires>UNIX_TIMESTAMP()) AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=$u AND b.blocked=p.user_id) OR (b.blocker=p.user_id AND b.blocked=$u)) AND NOT EXISTS(SELECT 1 FROM mv_post_collabs co WHERE co.post_id=p.id AND co.status=1 AND EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=$u AND b.blocked=co.user_id) OR (b.blocker=co.user_id AND b.blocked=$u)))";
 if($type===0)return q('SELECT p.pk,p.caption preview,p.user_id owner,p.user_id author FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.id=? AND '.$base,[$r['target_id']])->fetch();
 if($type===2)return q('SELECT NULL pk,CONCAT(\'@\',a.username) preview,a.id owner,a.id author FROM users a WHERE a.id=? AND a.priv=0 AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=? AND b.blocked=a.id) OR (b.blocker=a.id AND b.blocked=?))',[$r['target_id'],$u,$u])->fetch();
 if($type!==1)return false;
 return q('SELECT p.pk,IF(EXISTS(SELECT 1 FROM mv_post_voice v WHERE v.comment_id=c.id),NULL,c.body) preview,p.user_id owner,c.user_id author FROM mv_post_comments c JOIN users cu ON cu.id=c.user_id JOIN mv_posts p ON p.id=c.post_id JOIN users a ON a.id=p.user_id WHERE c.id=? AND '.$base.' AND '.p_comment_visible('c',$uid,false),[$r['target_id']])->fetch();
}
function p_review_actions($a,$in,$uid){
 global $db;
 if(!p_moderator($uid))err('Not available',404);
 if($a==='p_review_list'){
   rl('postreviewread:'.$uid,30,60);$state=p_enum($_GET['state']??0,2);$type=p_enum($_GET['type']??3,3);$cursor=p_review_cursor($_GET['cursor']??'',$state,$type);
   $where='r.state=?';$args=[$state];if($type!==3){$where.=' AND r.target_type=?';$args[]=$type;}
   $having='';if($cursor){[$count,$latest,$key]=$cursor;$having=' HAVING (COUNT(*)<? OR (COUNT(*)=? AND MAX(rp.created)<?) OR (COUNT(*)=? AND MAX(rp.created)=? AND r.case_key<?))';array_push($args,$count,$count,$latest,$count,$latest,$key);}
   $rows=q('SELECT r.case_key,r.target_type,r.target_id,r.state,r.updated,COUNT(*) reports,MAX(rp.created) latest FROM mv_post_review r JOIN mv_post_reports rp ON rp.target_type=r.target_type AND rp.target_id=r.target_id WHERE '.$where.' GROUP BY r.case_key,r.target_type,r.target_id,r.state,r.updated'.$having.' ORDER BY reports DESC,latest DESC,r.case_key DESC LIMIT 51',$args)->fetchAll();
   $more=count($rows)>50;if($more)array_pop($rows);$last=end($rows);$next=$more?$state.':'.$type.':'.$last['reports'].':'.$last['latest'].':'.$last['case_key']:null;
   foreach($rows as &$r){
     $r['reasons']=q('SELECT reason,COUNT(*) count FROM mv_post_reports WHERE target_type=? AND target_id=? GROUP BY reason',[$r['target_type'],$r['target_id']])->fetchAll();
     $public=p_review_public($r,$uid);$r['pk']=$public['pk']??null;$r['preview']=$public['preview']??null;
     $r['can_decide']=$public&&(int)$public['owner']!==$uid&&(int)$public['author']!==$uid;
     $r['version']=p_review_version($r,$public);
     $r['history']=q('SELECT state,created FROM mv_post_review_log WHERE case_key=? ORDER BY id DESC LIMIT 5',[$r['case_key']])->fetchAll();
     unset($r['target_id']);
   }unset($r);out(['items'=>$rows,'cursor'=>$next]);
 }
 if($a==='p_review_decide'){
   rl('postreviewwrite:'.$uid,30,60);
   $key=p_key($in['case_key']??'');$state=p_enum($in['state']??0,2);$reason=p_text($in['reason']??'',200);if($reason==='')err('Enter a decision reason');
   $version=$in['version']??null;if(!is_string($version)||!preg_match('/^[a-f0-9]{64}$/D',$version))err('Reload the review queue',409);
   $candidate=q('SELECT target_type,target_id FROM mv_post_review WHERE case_key=?',[$key])->fetch();if(!$candidate)err('Case unavailable',404);
   if(function_exists('mv_security_schema'))mv_security_schema();$db->beginTransaction();
   $accountCase=(int)$candidate['target_type']===2;
   if($accountCase){
     if($state===2)err('Account sanctions require separate operator review',409);
     if(!q('SELECT id FROM users WHERE id=? FOR UPDATE',[$candidate['target_id']])->fetchColumn())err('Case unavailable',404);
     $postId=null;
   }else{
     $postId=(int)$candidate['target_type']===0?$candidate['target_id']:q('SELECT post_id FROM mv_post_comments WHERE id=?',[$candidate['target_id']])->fetchColumn();
     if(!$postId||!q('SELECT id FROM mv_posts WHERE id=? FOR UPDATE',[$postId])->fetchColumn())err('Case unavailable',404);
   }
   $r=q('SELECT case_key,target_type,target_id,state FROM mv_post_review WHERE case_key=? FOR UPDATE',[$key])->fetch();if(!$r)err('Case unavailable',404);
   $public=p_review_public($r,$uid);
   if(!hash_equals(p_review_version($r,$public),$version))err('Review changed. Reload the queue.',409);
   if(!$public||(int)$public['owner']===$uid||(int)$public['author']===$uid||($state===2&&$public['preview']===null))err('Public review unavailable',409);
   if((int)$r['state']!==$state){
     q('UPDATE mv_post_review SET state=?,updated=UNIX_TIMESTAMP() WHERE case_key=?',[$state,$key]);
     q('INSERT INTO mv_post_review_log(case_key,moderator,state,reason,created) VALUES(?,?,?,?,UNIX_TIMESTAMP())',[$key,$uid,$state,$reason]);
     if(function_exists('mv_audit_append'))mv_audit_append('operator',$uid,'moderation_decision',(int)$r['target_id'],['decision'=>$state,'ref'=>$key],['post','comment','user'][(int)$r['target_type']]);
     if(function_exists('mv_system_insert')){
       // Notify only participants already entitled to know a report exists; never disclose reporter identity.
       q("INSERT INTO notifs(user_id,type,actor,data,created) SELECT DISTINCT rp.reporter,'rep_upd',0,?,UNIX_TIMESTAMP() FROM mv_post_reports rp JOIN users u ON u.id=rp.reporter WHERE rp.target_type=? AND rp.target_id=?",[(string)$r['target_id'],$r['target_type'],$r['target_id']]);
       if(!$accountCase&&$state===2)mv_system_insert((int)$public['author'],'cont_rm',(string)$r['target_id']);
     }
     if((int)$r['target_type']===1)p_recount_comments($postId);
   }
   $db->commit();out(['ok'=>1]);
 }
 err('Not available',404);
}
// Root depth 0, up to three reply levels. Every ancestor must remain
// in the same post, exist, precede the child, and pass its own visibility gate.
function p_nested_comments(){return (string)q("SELECT v FROM settings WHERE k='mv_nested_comments'")->fetchColumn()==='1';}
function p_comment_chain($alias,$viewer,$remaining=3,$moderation=true,$ownHidden=false){
 $u=$viewer===null?null:(int)$viewer;
 $visible="$alias.deleted_at IS NULL AND (".$alias.".hidden=0".($ownHidden&&$u!==null?" OR $alias.user_id=$u":"").") AND EXISTS(SELECT 1 FROM users cmu WHERE cmu.id=$alias.user_id)";
 if($moderation)$visible.=" AND NOT EXISTS(SELECT 1 FROM mv_post_review cr WHERE cr.target_type=1 AND cr.target_id=$alias.id AND cr.state=2)";
 if($u!==null)$visible.=" AND NOT EXISTS(SELECT 1 FROM blocks cb WHERE (cb.blocker=$u AND cb.blocked=$alias.user_id) OR (cb.blocked=$u AND cb.blocker=$alias.user_id))";
 if($remaining===0)return "($visible AND $alias.parent_id IS NULL)";
 $parent='ca'.$remaining;
 return "($visible AND ($alias.parent_id IS NULL OR EXISTS(SELECT 1 FROM mv_post_comments $parent WHERE $parent.id=$alias.parent_id AND $parent.post_id=$alias.post_id AND $parent.id<$alias.id AND ".p_comment_chain($parent,$viewer,$remaining-1,true,false).")))";
}
function p_comment_visible($alias,$viewer,$moderation=true,$ownHidden=false){
 return p_comment_chain($alias,$viewer,3,$moderation,$ownHidden);
}
function p_recount_comments($id){
 q('UPDATE mv_posts p SET cmt_c=(SELECT COUNT(*) FROM mv_post_comments c WHERE c.post_id=p.id AND '.p_comment_visible('c',null).') WHERE p.id=?',[$id]);
}
// Call after authorization of the requested comment in the same post.
function p_comment_depth($id,$post){
 $depth=0;while($id){$r=q('SELECT id,parent_id FROM mv_post_comments WHERE id=? AND post_id=?',[$id,$post])->fetch();if(!$r)err('Comment unavailable',404);if($r['parent_id']===null)return $depth;if(++$depth>3||(int)$r['parent_id']>=(int)$r['id'])err('Comment unavailable',404);$id=$r['parent_id'];}err('Comment unavailable',404);
}
function p_reply_parent($parent,$post,$uid){
 if(!$parent)return;
 if(!q('SELECT 1 FROM mv_post_comments c WHERE c.id=? AND c.post_id=? AND '.p_comment_visible('c',$uid),[$parent,$post])->fetchColumn())err('Comment unavailable',404);
 $depth=p_comment_depth($parent,$post);
 if($depth>=(p_nested_comments()?3:1))err('Reply depth limit reached',409);
}
// Fixed-size joins permit subtree removal without unbounded recursive queries.
function p_comment_ancestor_joins($depth){
 $sql='';for($i=1;$i<=$depth;$i++){$child='c'.($i-1);$parent='c'.$i;$sql.=" JOIN mv_post_comments $parent ON $parent.id=$child.parent_id AND $parent.post_id=$child.post_id";}return $sql;
}
function p_delete_comment_tree($post,$root){
 for($depth=3;$depth>=0;$depth--){$joins=p_comment_ancestor_joins($depth);$where=" WHERE c0.post_id=? AND c$depth.id=?";
  q('DELETE v FROM mv_post_voice v JOIN mv_post_comments c0 ON c0.id=v.comment_id'.$joins.$where,[$post,$root]);
  q('UPDATE mv_post_comments c0'.$joins.' SET c0.deleted_at=UNIX_TIMESTAMP(),c0.pinned=0'.$where.' AND c0.deleted_at IS NULL',[$post,$root]);
 }
}
function p_mention_names($body){
 preg_match_all('/(?<![\p{L}\p{M}\p{N}_.@])@([A-Za-z0-9_.]{1,20})(?![A-Za-z0-9_.])/u',$body,$m);
 return array_slice(array_unique(array_map('strtolower',$m[1])),0,20);
}
function p_comment_mentions($id,$pk,$cid,$body,$hidden,$uid){
 $names=$hidden?[]:p_mention_names($body);
 $old=array_map('intval',q('SELECT user_id FROM mv_post_comment_mentions WHERE comment_id=?',[$cid])->fetchAll(PDO::FETCH_COLUMN));$users=[];
 if($names){$ph=implode(',',array_fill(0,count($names),'?'));$users=array_map('intval',q('SELECT id FROM users WHERE act=1 AND username IN ('.$ph.') AND id<>?',array_merge($names,[$uid]))->fetchAll(PDO::FETCH_COLUMN));}
 foreach(array_diff($old,$users) as $target)q('DELETE FROM mv_post_comment_mentions WHERE comment_id=? AND user_id=?',[$cid,$target]);
 $push=[];foreach($users as $target){
   if(!q('INSERT IGNORE INTO mv_post_comment_mentions VALUES(?,?)',[$cid,$target])->rowCount())continue;
   if(q('SELECT 1 FROM mv_post_comments cm JOIN mv_posts p ON p.id=cm.post_id JOIN users a ON a.id=p.user_id WHERE cm.id=? AND p.id=? AND '.p_vis($target).' AND '.p_comment_visible('cm',$target),[$cid,$id])->fetchColumn()&&p_notify($target,'pcmention',$pk,$cid))$push[]=$target;
 }
 return $push;
}

function p_caption_mentions($id,$pk,$caption,$uid){
 $names=p_mention_names($caption);$old=q('SELECT user_id FROM mv_post_mentions WHERE post_id=?',[$id])->fetchAll(PDO::FETCH_COLUMN);$users=[];
 if($names){$ph=implode(',',array_fill(0,count($names),'?'));$users=q('SELECT id FROM users WHERE act=1 AND username IN ('.$ph.') AND id<>?',array_merge($names,[$uid]))->fetchAll(PDO::FETCH_COLUMN);}
 $users=array_map('intval',$users);$old=array_map('intval',$old);
 foreach(array_diff($old,$users) as $target)q('DELETE FROM mv_post_mentions WHERE post_id=? AND user_id=?',[$id,$target]);
 $push=[];
 foreach($users as $target){
   $fresh=q('INSERT IGNORE INTO mv_post_mentions VALUES(?,?)',[$id,$target])->rowCount();
   if($fresh&&q('SELECT 1 FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.id=? AND '.p_vis($target),[$id])->fetchColumn()&&p_notify($target,'pmention',$pk))$push[]=$target;
 }
 return $push;
}
function p_push_many($targets,$data){
 if(!$targets)out($data);
 finish($data);set_time_limit(20);foreach(array_slice(array_unique($targets),0,5) as $to){try{push_to($to);}catch(Throwable $e){error_log('Mayuric mention push: '.$e->getMessage());}}exit;
}
// Target-profile permission is independent of the individual post's author.
function p_profile_gate($uid){
 $u=(int)$uid;return "EXISTS(SELECT 1 FROM users profile_owner WHERE profile_owner.username=? AND NOT EXISTS(SELECT 1 FROM blocks pb WHERE (pb.blocker=$u AND pb.blocked=profile_owner.id) OR (pb.blocked=$u AND pb.blocker=profile_owner.id)) AND (profile_owner.id=$u OR profile_owner.priv=0 OR EXISTS(SELECT 1 FROM follows pf WHERE pf.follower_id=$u AND pf.followee_id=profile_owner.id AND pf.status=1)))";
}
function p_creator_summary($uid){
 rl('creator_summary:'.$uid,20,60);
 // Current cumulative counters on the owner's recent eligible posts; not activity recorded during the period.
 $days=p_enum($_GET['days']??30,90);if(!in_array($days,[7,30,90],true))err('Invalid summary period');
 $where='p.user_id=? AND p.publish_at>UNIX_TIMESTAMP()-? AND '.p_vis($uid);$args=[$uid,$days*86400];
 $totals=q('SELECT COUNT(*) posts,COALESCE(SUM(p.like_c),0) likes,COALESCE(SUM(p.cmt_c),0) comments,COALESCE(SUM(p.save_c),0) saves,COALESCE(SUM(p.share_c),0) shares,COALESCE(SUM(p.view_c),0) views FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE '.$where,$args)->fetch();
 $items=q('SELECT p.pk,IF(p.sensitive=1,\'Sensitive post\',LEFT(p.caption,120)) caption,p.publish_at,p.like_c,p.cmt_c,p.save_c,p.share_c,p.view_c FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE '.$where.' ORDER BY (CAST(p.like_c AS UNSIGNED)+p.cmt_c+p.save_c+p.share_c) DESC,p.publish_at DESC,p.id DESC LIMIT 10',$args)->fetchAll();
 out(['days'=>$days,'metric'=>'current_counters_on_recent_posts','totals'=>array_map('intval',$totals),'items'=>$items]);
}
function p_grid_rows($uid){
 return q('SELECT '.p_select().' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.user_id=? AND p.pinned_at IS NULL AND '.p_vis($uid).' ORDER BY COALESCE((SELECT 5000000000+g.rank_no FROM mv_post_grid_order g WHERE g.post_id=p.id),p.publish_at) DESC,p.id DESC LIMIT 100',[$uid])->fetchAll();
}
function p_grid_version($rows){return hash('sha256',json_encode(array_column($rows,'pk'),JSON_THROW_ON_ERROR));}
function p_grid_order($uid,$in){
 global $db;$keys=$in['keys']??null;if(!is_array($keys)||count($keys)>100)err('Reorder up to 100 posts');
 foreach($keys as $k)if(!is_string($k)||!preg_match('/^[A-Za-z0-9]{11}$/D',$k))err('Invalid post');
 if(count(array_unique($keys))!==count($keys))err('Duplicate post');
 $db->beginTransaction();mv_lock_accounts($uid);$rows=[];
 if(array_key_exists('version',$in)){$version=$in['version'];if(!is_string($version)||!preg_match('/^[a-f0-9]{64}$/D',$version)||!hash_equals(p_grid_version(p_grid_rows($uid)),$version))err('Grid changed. Reload before saving.',409);}
 if($keys){$ph=implode(',',array_fill(0,count($keys),'?'));$rows=q('SELECT p.id,p.pk FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.pk IN ('.$ph.') AND p.user_id=? AND p.pinned_at IS NULL AND '.p_vis($uid).' FOR UPDATE',array_merge($keys,[$uid]))->fetchAll();if(count($rows)!==count($keys))err('Only your available unpinned posts can be reordered',404);}
 q('DELETE g FROM mv_post_grid_order g JOIN mv_posts p ON p.id=g.post_id WHERE p.user_id=?',[$uid]);$ids=array_column($rows,'id','pk');$rank=count($keys);
 foreach($keys as $k)q('INSERT INTO mv_post_grid_order VALUES(?,?)',[$ids[$k],$rank--]);
 $db->commit();out(['ok'=>1]);
}

function p_vis($u) {
    // The numeric literal is a server-authenticated integer, never a request string.
    $u=(int)$u;
    return "NOT EXISTS(SELECT 1 FROM mv_post_review rev WHERE rev.target_type=0 AND rev.target_id=p.id AND rev.state=2) AND p.deleted_at IS NULL AND p.archived=0 AND p.publish_at<=UNIX_TIMESTAMP() AND (p.expires IS NULL OR p.expires>UNIX_TIMESTAMP())
    AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=$u AND b.blocked=p.user_id) OR (b.blocker=p.user_id AND b.blocked=$u))
    AND (p.user_id=$u OR NOT EXISTS(SELECT 1 FROM mv_post_collabs c JOIN users cu ON cu.id=c.user_id WHERE c.post_id=p.id AND ".p_collab_active()." AND EXISTS(SELECT 1 FROM blocks vb WHERE (vb.blocker=$u AND vb.blocked=cu.id) OR (vb.blocker=cu.id AND vb.blocked=$u))))
    AND (p.user_id=$u OR ((p.audience IN(0,1,2)) AND
      ((a.priv=0 AND p.audience=0) OR EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=$u AND f.followee_id=p.user_id AND f.status=1))
      AND (p.audience<>2 OR EXISTS(SELECT 1 FROM mv_post_cf c WHERE c.user_id=p.user_id AND c.peer_id=$u))))";
}
function p_available($pk,$viewer,$lock=false) {
    if (!is_string($pk)||!preg_match('/^[A-Za-z0-9]{11}$/D',$pk)) err("This post isn't available",404);
    $r=q('SELECT p.id,p.pk,p.user_id,p.comments_mode,p.hide_likes,p.audience,p.caption,p.archived,p.deleted_at,p.publish_at FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.pk=? AND ('.p_vis($viewer).')'.($lock?' FOR UPDATE':''),[$pk])->fetch();
    if(!$r) err("This post isn't available",404);return $r;
}
function p_owner($pk,$uid,$lock=false) {
    if(!is_string($pk)||!preg_match('/^[A-Za-z0-9]{11}$/D',$pk))err("This post isn't available",404);
    $r=q('SELECT id,pk,user_id,deleted_at,archived,publish_at,expires,caption,audience,comments_mode,hide_likes,`sensitive`,place,vibe FROM mv_posts WHERE pk=? AND user_id=?'.($lock?' FOR UPDATE':''),[$pk,$uid])->fetch();
    if(!$r)err("This post isn't available",404);return $r;
}
function p_dir() {
    $d=defined('POST_PRIVATE_DIR')?POST_PRIVATE_DIR:dirname(__DIR__).'/mayuric-private/posts';
    if(!is_dir($d)&&!mkdir($d,0700,true)&&!is_dir($d))throw new RuntimeException('Post storage unavailable');
    $real=realpath($d);
    if(!$real)throw new RuntimeException('Post storage unavailable');
    // Check both the application directory and the HTTP document root (subdirectory deployments).
    foreach([__DIR__,$_SERVER['DOCUMENT_ROOT']??''] as $candidate){
      if($candidate==='')continue;$root=realpath($candidate);
      if(!$root)throw new RuntimeException('Cannot verify post storage boundary');
      if($real===$root||strpos($real,rtrim($root,DIRECTORY_SEPARATOR).DIRECTORY_SEPARATOR)===0)throw new RuntimeException('Post storage must be outside the web root');
    }
    return $real;
}

// Explicitly enabled only on a suitably isolated, trusted FFmpeg host.
function p_reel_process_available(){foreach(['proc_open','proc_get_status','proc_terminate','proc_close'] as $fn)if(!function_exists($fn))return false;return true;}
function p_reel_renderer(){
 return defined('MV_REEL_FFMPEG')&&defined('MV_REEL_FFPROBE')&&p_reel_process_available()&&is_string(MV_REEL_FFMPEG)&&is_string(MV_REEL_FFPROBE)&&str_starts_with(MV_REEL_FFMPEG,'/')&&str_starts_with(MV_REEL_FFPROBE,'/')&&is_executable(MV_REEL_FFMPEG)&&is_executable(MV_REEL_FFPROBE);
}
function p_reel_process($args,$deadline,$cwd=null){
 if(!p_reel_process_available()||!is_finite((float)$deadline)||microtime(true)>=$deadline||connection_aborted())throw new RuntimeException('Renderer unavailable or deadline elapsed');
 $pipes=[];$proc=proc_open($args,[0=>['pipe','r'],1=>['pipe','w'],2=>['pipe','w']],$pipes,$cwd,null,['bypass_shell'=>true]);if(!is_resource($proc))throw new RuntimeException('Renderer unavailable');
 fclose($pipes[0]);stream_set_blocking($pipes[1],false);stream_set_blocking($pipes[2],false);$stdout='';$code=-1;
 try{while(true){$stdout.=stream_get_contents($pipes[1],65536);stream_get_contents($pipes[2],65536);if(strlen($stdout)>262144)throw new RuntimeException('Renderer response too large');$s=proc_get_status($proc);if(!$s['running']){$code=$s['exitcode'];$stdout.=stream_get_contents($pipes[1],65536);if(strlen($stdout)>262144)throw new RuntimeException('Renderer response too large');break;}if(microtime(true)>$deadline||connection_aborted())throw new RuntimeException('Renderer timed out');usleep(20000);}}
 finally{if($code<0)proc_terminate($proc,9);fclose($pipes[1]);fclose($pipes[2]);$closed=proc_close($proc);if($code<0)$code=$closed;}
 if($code!==0)throw new RuntimeException('Media could not be rendered');return $stdout;
}
function p_reel_number($v,$lo,$hi){if((!is_int($v)&&!is_float($v))||!is_finite((float)$v)||$v<$lo||$v>$hi)err('Invalid timeline value');return (float)$v;}
function p_reel_probe($file,$format,$deadline){
 $data=p_reel_process([MV_REEL_FFPROBE,'-v','error','-max_alloc','67108864','-protocol_whitelist','file','-f',$format,'-show_entries','format=duration:stream=codec_type,width,height,duration','-of','json',$file],$deadline);
 $r=json_decode($data,true,512,JSON_THROW_ON_ERROR);$video=null;$audio=false;
 foreach($r['streams']??[] as $s){if(($s['codec_type']??'')==='video'&&$video===null)$video=$s;if(($s['codec_type']??'')==='audio')$audio=true;}
 $duration=(float)($r['format']['duration']??$video['duration']??0);
 // Browser MediaRecorder WebM often has no duration header. Inspect bounded video
 // packets instead of trusting client elapsed time or accepting unknown duration.
 if($video&&$duration<=0&&$format==='matroska'){
  $packets=p_reel_process([MV_REEL_FFPROBE,'-v','error','-max_alloc','67108864','-protocol_whitelist','file','-f',$format,'-select_streams','v:0','-show_entries','packet=pts_time,duration_time','-of','csv=p=0',$file],$deadline);
  $first=null;$last=0;foreach(explode("\n",$packets) as $line){$parts=explode(',',trim($line));if(!is_numeric($parts[0]??null))continue;$pts=(float)$parts[0];$delta=is_numeric($parts[1]??null)?max(0,(float)$parts[1]):0.033;$first=$first===null?$pts:min($first,$pts);$last=max($last,$pts+$delta);if($first!==null&&$last-$first>120.5)throw new RuntimeException('Clip duration exceeds limit');}
  if($first!==null)$duration=max(0,$last-$first);
 }
 return ['duration'=>$duration,'video'=>$video,'audio'=>$audio];
}
function p_reel_input_format($mime){
 return ['video/mp4'=>'mov','video/quicktime'=>'mov','video/x-m4v'=>'mov','video/3gpp'=>'mov','video/3gpp2'=>'mov','video/webm'=>'matroska','video/x-matroska'=>'matroska','video/x-msvideo'=>'avi','video/avi'=>'avi','video/msvideo'=>'avi','video/mpeg'=>'mpeg','video/mp2t'=>'mpegts','video/x-ms-wmv'=>'asf','video/x-flv'=>'flv','video/ogg'=>'ogg','application/ogg'=>'ogg'][$mime]??null;
}
function p_reel_render($uid,$import=false){
 if(!p_reels_enabled()||!p_reel_renderer())err('Advanced Reel rendering is unavailable',503);
 rl('reelrender:'.$uid,6,3600);
 $raw=$_POST['timeline']??'';if(!is_string($raw)||strlen($raw)>4096)err('Invalid timeline');$data=$import?['clips'=>[['start'=>0,'end'=>1]]]:json_decode($raw,true);
 $clips=$data['clips']??null;if(!is_array($clips)||!array_is_list($clips)||count($clips)<1||count($clips)>5)err('Choose 1 to 5 clips');
 $original=p_reel_number($data['original']??1,0,1);$musicGain=p_reel_number($data['musicGain']??0.5,0,1);$musicStart=p_reel_number($data['musicStart']??0,0,600);$total=0;$bytes=0;$spec=[];$filters=['original'=>'','warm'=>'colorbalance=rs=.08:bs=-.06','cool'=>'colorbalance=rs=-.06:bs=.08','mono'=>'hue=s=0','vivid'=>'eq=saturation=1.35:contrast=1.08','soft'=>'eq=contrast=.9:brightness=.03:saturation=.85'];
 foreach($clips as $i=>$clip){if(!is_array($clip))err('Invalid clip');$start=p_reel_number($clip['start']??null,0,120);$end=p_reel_number($clip['end']??null,0,120);if($end-$start<0.25)err('Each clip must be at least 0.25 seconds');$total+=$end-$start;$filter=$clip['filter']??'original';$transition=$clip['transition']??'cut';if(!is_string($filter)||!array_key_exists($filter,$filters)||!is_string($transition)||!in_array($transition,['cut','fade'],true))err('Invalid video effect');
  $f=$_FILES['clip'.$i]??null;$mime=p_upload_file($f,p_limit());$format=p_reel_input_format($mime);if(!$format)err('Unsupported video format. Choose MP4, MOV, WebM, MKV, AVI or another supported video.');$bytes+=filesize($f['tmp_name']);$spec[]=[$f['tmp_name'],$format,$start,$end,$filters[$filter],$transition];}
 if($total>60.00001)err('Reels can be up to 60 seconds');
 $music=$import?null:($_FILES['music']??null);$musicSpec=null;if($music){$mime=p_upload_file($music,min(6000000,p_limit()));$format=['audio/mpeg'=>'mp3','audio/mp4'=>'mov','audio/x-m4a'=>'mov','audio/wav'=>'wav','audio/x-wav'=>'wav'][$mime]??null;if(!$format)err('Choose MP3, M4A or WAV audio');$musicSpec=[$music['tmp_name'],$format];$bytes+=filesize($music['tmp_name']);}
 if($bytes>p_limit())err('Combined clips and music exceed the upload limit',413);
 $base=p_dir();$lock=fopen($base.'/.reel-render.lock','c');if(!$lock||!flock($lock,LOCK_EX|LOCK_NB)){if(is_resource($lock))fclose($lock);err('Renderer busy. Try again shortly',503);}
 $dir=$base.'/.render-'.bin2hex(random_bytes(16));if(!mkdir($dir,0700)){fclose($lock);err('Renderer storage unavailable',503);}
 $cleaned=false;$cleanup=function()use($dir,$lock,&$cleaned){if($cleaned)return;$cleaned=true;foreach(glob($dir.'/*')?:[] as $file)if(is_file($file))@unlink($file);@rmdir($dir);if(is_resource($lock)){flock($lock,LOCK_UN);fclose($lock);}};register_shutdown_function($cleanup);
 $deadline=microtime(true)+75;$ff=[MV_REEL_FFMPEG,'-nostdin','-hide_banner','-loglevel','error','-y','-max_alloc','67108864','-filter_threads','1','-filter_complex_threads','1'];$fmt=fn($v)=>number_format($v,3,'.','');$list='';
 try{foreach($spec as $i=>[$src,$format,$start,$end,$filter,$transition]){$info=p_reel_probe($src,$format,$deadline);$v=$info['video'];if($import){$end=$total=$info['duration'];if(!is_finite($end)||$end<.25||$end>120)throw new RuntimeException('Import duration outside limits');}if(!$v||$info['duration']<=0||$info['duration']>120.5||$end>$info['duration']+.15||($v['width']??0)<1||($v['height']??0)<1||($v['width']??0)>3840||($v['height']??0)>3840)throw new RuntimeException('Invalid video duration or dimensions');
   $dur=$fmt($end-$start);$vf='scale=540:960:force_original_aspect_ratio=decrease,pad=540:960:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p';if($filter!=='')$vf.=','.$filter;if($transition==='fade'){$fade=min(.25,($end-$start)/3);$vf.=',fade=t=in:st=0:d='.$fmt($fade).',fade=t=out:st='.$fmt($end-$start-$fade).':d='.$fmt($fade);}$dest=$dir.'/clip'.$i.'.mp4';$args=array_merge($ff,['-threads','2','-protocol_whitelist','file','-f',$format,'-ss',$fmt($start),'-i',$src]);
   if(!$info['audio'])$args=array_merge($args,['-f','lavfi','-i','anullsrc=r=48000:cl=stereo']);
   $args=array_merge($args,['-map','0:v:0','-map',$info['audio']?'0:a:0':'1:a:0','-t',$dur,'-vf',$vf,'-af','apad','-c:v','libx264','-preset','veryfast','-threads','2','-b:v','1400k','-maxrate','1800k','-bufsize','3600k','-c:a','aac','-ar','48000','-ac','2','-b:a','128k','-map_metadata','-1','-map_chapters','-1','-fs','24000000',$dest]);p_reel_process($args,$deadline);$list.="file clip".$i.".mp4\n";}
  file_put_contents($dir.'/list.txt',$list);$out=$dir.'/result.mp4';$args=array_merge($ff,['-protocol_whitelist','file','-f','concat','-safe','1','-i',$dir.'/list.txt']);
  if($musicSpec){[$src,$format]=$musicSpec;$info=p_reel_probe($src,$format,$deadline);if(!$info['audio']||$info['video']||$info['duration']<=0||$info['duration']>600||$musicStart>=$info['duration'])throw new RuntimeException('Invalid music segment');$args=array_merge($args,['-protocol_whitelist','file','-f',$format,'-ss',$fmt($musicStart),'-i',$src,'-filter_complex','[0:a]volume='.$fmt($original).'[a];[1:a]volume='.$fmt($musicGain).',aresample=48000,apad[b];[a][b]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[m]','-map','0:v:0','-map','[m]']);}
  else $args=array_merge($args,['-map','0:v:0','-map','0:a:0','-af','volume='.$fmt($original)]);
  $args=array_merge($args,['-t',$fmt($total),'-c:v','copy','-c:a','aac','-b:a','128k','-ar','48000','-ac','2','-movflags','+faststart','-map_metadata','-1','-map_chapters','-1','-fs','24000000',$out]);p_reel_process($args,$deadline);
  $size=filesize($out);$duration=p_mp4_duration($out);if(!$size||$size>max(p_limit(),p_video_limit())||$duration<=0||abs($duration-$total)>.35)throw new RuntimeException('Rendered clip invalid');
  header('Content-Type: video/mp4');header('Content-Length: '.$size);header('Cache-Control: private, no-store');header('Content-Disposition: attachment; filename="reel.mp4"');readfile($out);
 }catch(Throwable $e){error_log('Mayuric Reel renderer: '.$e->getMessage());$cleanup();err($import?'Could not convert this video. Choose a supported video up to 2 minutes and within 4K dimensions.':'Could not render this timeline. Check formats and try a shorter edit.',422);}
 finally{$cleanup();}
 exit;
}

function p_reel_caption_font(){
 return p_reel_renderer()&&defined('MV_REEL_CAPTION_FONT')&&is_string(MV_REEL_CAPTION_FONT)&&str_starts_with(MV_REEL_CAPTION_FONT,'/')&&is_file(MV_REEL_CAPTION_FONT)&&is_readable(MV_REEL_CAPTION_FONT)&&filesize(MV_REEL_CAPTION_FONT)<=10000000;
}
function p_reel_asr(){
 return p_reel_caption_font()&&defined('MV_REEL_TRANSCRIBE')&&is_string(MV_REEL_TRANSCRIBE)&&str_starts_with(MV_REEL_TRANSCRIBE,'/')&&is_executable(MV_REEL_TRANSCRIBE);
}
function p_reel_cues($cues,$duration){
 if(!is_array($cues)||!array_is_list($cues)||count($cues)>40)throw new InvalidArgumentException('Invalid caption list');
 $out=[];$last=0;
 foreach($cues as $cue){
  if(!is_array($cue))throw new InvalidArgumentException('Invalid caption');
  $a=$cue['start']??null;$b=$cue['end']??null;$s=$cue['text']??null;
  if((!is_float($a)&&!is_int($a))||(!is_float($b)&&!is_int($b))||!is_finite((float)$a)||!is_finite((float)$b)||$a<0||$a<$last-.001||$b-$a<.1||$b>$duration+.05||!is_string($s)||!mb_check_encoding($s,'UTF-8')||mb_strlen($s)>100||preg_match('/[\x00-\x1F\x7F]/u',$s)||trim($s)==='')throw new InvalidArgumentException('Invalid caption text or timing');
  $a=round(max($last,$a),3);$b=round(min($duration,$b),3);if($b-$a<.09)throw new InvalidArgumentException('Invalid caption duration');$last=$b;$out[]=['start'=>$a,'end'=>$b,'text'=>trim($s)];
 }return $out;
}
function p_reel_caption_job($uid,$transcribe){
 if(!p_reels_enabled()||!p_reel_caption_font()||($transcribe&&!p_reel_asr()))err('Reel caption processing is unavailable',503);
 rl(($transcribe?'reelasr:':'reelcaption:').$uid,6,3600);
 $f=$_FILES['video']??null;if(p_upload_file($f,p_limit())!=='video/mp4')err('Use a standard MP4 video');
 $src=$f['tmp_name'];$raw=$_POST['cues']??'[]';if(!is_string($raw)||strlen($raw)>16384)err('Invalid captions');
 $base=p_dir();$lock=fopen($base.'/.reel-render.lock','c');if(!$lock||!flock($lock,LOCK_EX|LOCK_NB)){if(is_resource($lock))fclose($lock);err('Renderer busy. Try again shortly',503);}
 $dir=$base.'/.render-'.bin2hex(random_bytes(16));if(!mkdir($dir,0700)){fclose($lock);err('Renderer storage unavailable',503);}
 $cleaned=false;$cleanup=function()use($dir,$lock,&$cleaned){if($cleaned)return;$cleaned=true;foreach(glob($dir.'/*')?:[] as $file)if(is_file($file))@unlink($file);@rmdir($dir);if(is_resource($lock)){flock($lock,LOCK_UN);fclose($lock);}};register_shutdown_function($cleanup);
 $deadline=microtime(true)+75;$ff=[MV_REEL_FFMPEG,'-nostdin','-hide_banner','-loglevel','error','-y','-max_alloc','67108864','-filter_threads','1','-threads','2','-protocol_whitelist','file','-f','mov','-i',$src];
 try{
  $duration=p_mp4_duration($src);$info=p_reel_probe($src,'mov',$deadline);$v=$info['video'];if(!$v||$duration<=0||$duration>60.5||($v['width']??0)<1||($v['height']??0)<1||($v['width']??0)>1920||($v['height']??0)>1920)throw new InvalidArgumentException('Use a rendered Reel up to 60 seconds');
  if($transcribe){if(!$info['audio']){$cleanup();out(['cues'=>[]]);}
   $wav=$dir.'/speech.wav';p_reel_process(array_merge($ff,['-vn','-t','60.5','-ac','1','-ar','16000','-c:a','pcm_s16le',$wav]),$deadline);
   if(!is_file($wav)||filesize($wav)<44||filesize($wav)>2100000)throw new RuntimeException('Speech extraction exceeded limits');
   $json=p_reel_process([MV_REEL_TRANSCRIBE,$wav],$deadline,$dir);$cues=p_reel_cues(json_decode($json,true,512,JSON_THROW_ON_ERROR),$duration);$cleanup();out(['cues'=>$cues]);
  }
  $cues=p_reel_cues(json_decode($raw,true,512,JSON_THROW_ON_ERROR),$duration);
  if(!$cues){header('Content-Type: video/mp4');header('Cache-Control: private, no-store');header('Content-Length: '.filesize($src));readfile($src);$cleanup();exit;}
  if(!copy(MV_REEL_CAPTION_FONT,$dir.'/font.ttf'))throw new RuntimeException('Caption font unavailable');
  $vf=[];$fmt=fn($n)=>number_format($n,3,'.','');
  foreach($cues as $i=>$cue){
   // Text is data, never interpreted as FFmpeg syntax or expansion expressions.
   // Wrap on grapheme clusters; keep captions within the portrait frame.
   $text=implode("\n",mb_str_split($cue['text'],28));$name='cue'.$i.'.txt';if(file_put_contents($dir.'/'.$name,$text)===false)throw new RuntimeException('Caption file unavailable');
   $vf[]="drawtext=fontfile=font.ttf:textfile=$name:expansion=none:fontsize=h/32:fontcolor=white:box=1:boxcolor=black@0.65:boxborderw=8:x=(w-text_w)/2:y=h*0.72-text_h/2:enable='gte(t,".$fmt($cue['start']).")*lt(t,".$fmt($cue['end']).")'";
  }
  $out=$dir.'/captioned.mp4';p_reel_process(array_merge($ff,['-map','0:v:0','-map','0:a:0?','-vf',implode(',',$vf),'-c:v','libx264','-preset','veryfast','-threads','2','-b:v','1400k','-maxrate','1800k','-bufsize','3600k','-pix_fmt','yuv420p','-c:a','aac','-b:a','128k','-movflags','+faststart','-map_metadata','-1','-map_chapters','-1','-fs','24000000',$out]),$deadline,$dir);
  $size=filesize($out);$len=p_mp4_duration($out);if(!$size||$size>max(p_limit(),p_video_limit())||$len<=0||abs($len-$duration)>.35)throw new RuntimeException('Caption output invalid');
  header('Content-Type: video/mp4');header('Cache-Control: private, no-store');header('Content-Length: '.$size);header('Content-Disposition: attachment; filename="reel.mp4"');readfile($out);
 }catch(InvalidArgumentException|JsonException $e){$cleanup();err('Invalid caption text, timing or source video',422);}
 catch(Throwable $e){error_log('Mayuric Reel captions: '.$e->getMessage());$cleanup();err('Caption processing failed. Retry or edit manually.',422);}
 finally{$cleanup();}
 exit;
}
function p_path($f) { if(!preg_match('/^[a-f0-9]{32}\.(jpg|webp|mp4)$/D',$f))throw new RuntimeException('Invalid stored filename');$path=p_dir().'/'.$f;if(is_link($path))throw new RuntimeException('Post storage symlink denied');return $path; }
function p_size($v) { $v=trim((string)$v);if($v==='-1')return PHP_INT_MAX;$n=(float)$v;return (int)($n*(['g'=>1073741824,'m'=>1048576,'k'=>1024][strtolower(substr($v,-1))]??1)); }
function p_limit() { $post=p_size(ini_get('post_max_size'));if($post===0)$post=PHP_INT_MAX;return max(0,min(24000000,p_size(ini_get('upload_max_filesize')),$post-1500000)); }
function p_upload_file($f,$limit) {
    if(!is_array($f)||($f['error']??1)!==UPLOAD_ERR_OK||!is_uploaded_file($f['tmp_name'])||filesize($f['tmp_name'])<1||filesize($f['tmp_name'])>$limit)err('File is empty or exceeds the upload limit',413);
    return (new finfo(FILEINFO_MIME_TYPE))->file($f['tmp_name']);
}
// Generate a tiny server-reencoded PNG from the already validated image.
function p_lqip($im){
 $tiny=imagecreatetruecolor(12,12);if(!$tiny)return null;
 try{
   imagefill($tiny,0,0,imagecolorallocate($tiny,255,255,255));
   imagecopyresampled($tiny,$im,0,0,0,0,12,12,imagesx($im),imagesy($im));
   imagetruecolortopalette($tiny,false,16);
   ob_start();try{$ok=imagepng($tiny,null,9);$bytes=ob_get_contents();}finally{ob_end_clean();}
   if(!$ok||!is_string($bytes)||strlen($bytes)>420)return null;
   return 'data:image/png;base64,'.base64_encode($bytes);
 }finally{imagedestroy($tiny);}
}
function p_image($f,&$made) {
    $mime=p_upload_file($f,min(p_limit(),10000000));
    if(!in_array($mime,['image/jpeg','image/png','image/webp'],true))err('Choose a JPEG, PNG or WebP image (convert HEIC first)');
    if(!function_exists('imagecreatefromstring'))err('Image processing is unavailable',503);
    $sz=getimagesize($f['tmp_name']);$mem=p_size(ini_get('memory_limit'));
    if(!$sz||$sz[0]<1||$sz[1]<1||$sz[0]>16000||$sz[1]>16000||$sz[0]*$sz[1]>20000000||$sz[0]*$sz[1]*8+memory_get_usage(true)+16000000>$mem*.65)err('Image is too large; resize it first',413);
    $im=imagecreatefromstring(file_get_contents($f['tmp_name']));if(!$im)err('Invalid image');
    if($mime==='image/jpeg'&&function_exists('exif_read_data')){
        $ex=@exif_read_data($f['tmp_name']);$o=(int)($ex['Orientation']??1);
        if(in_array($o,[2,4,5,7],true))imageflip($im,in_array($o,[2,5,7],true)?IMG_FLIP_HORIZONTAL:IMG_FLIP_VERTICAL);
        if(in_array($o,[3,5,6,7,8],true)){$rot=imagerotate($im,[3=>180,5=>90,6=>-90,7=>-90,8=>90][$o],0);if($rot){imagedestroy($im);$im=$rot;}}
    }
    $w=imagesx($im);$h=imagesy($im);$ext=function_exists('imagewebp')?'webp':'jpg';$result=[];
    foreach([320,1080,1440] as $edge){
        $crop=$edge===320;$scale=min(1,$edge/max($w,$h));$tw=$crop?320:max(1,(int)round($w*$scale));$th=$crop?320:max(1,(int)round($h*$scale));
        $canvas=imagecreatetruecolor($tw,$th);imagefill($canvas,0,0,imagecolorallocate($canvas,255,255,255));$side=min($w,$h);
        imagecopyresampled($canvas,$im,0,0,$crop?(int)(($w-$side)/2):0,$crop?(int)(($h-$side)/2):0,$tw,$th,$crop?$side:$w,$crop?$side:$h);
        $name=bin2hex(random_bytes(16)).'.'.$ext;$path=p_path($name);$made[]=$name;
        $ok=$ext==='webp'?imagewebp($canvas,$path,82):imagejpeg($canvas,$path,85);imagedestroy($canvas);
        if(!$ok)throw new RuntimeException('Image encode failed');$result[]=$name;
    }
    $preview=p_lqip($im);imagedestroy($im);if($preview!==null)q('INSERT INTO mv_post_lqip(file,preview) VALUES(?,?)',[$result[0],$preview]);return [$result[1],$result[0],$result[2],$w,$h];
}
function p_mp4_duration($file) {
    // Walk bounded ISO BMFF boxes; require a non-fragmented movie header.
    $f=fopen($file,'rb');if(!$f)return 0;$end=filesize($file);
    $walk=function($start,$end,$depth)use($f,&$walk){$at=$start;for($i=0;$at+8<=$end&&$i<4096;$i++){fseek($f,$at);$b=fread($f,8);if(strlen($b)!==8)return 0;$s=unpack('Nsize/a4type',$b);$n=$s['size'];if($n<8||$at+$n>$end)return 0;if($s['type']==='moof')return 0;if($s['type']==='moov'&&$depth===0){$v=$walk($at+8,$at+$n,1);if($v>0)return $v;}if($s['type']==='mvhd'&&$depth===1){$b=fread($f,min(32,$n-8));if(strlen($b)<20)return 0;$version=ord($b[0]);if($version!==0||strlen($b)<20)return 0;$v=unpack('Nscale/Nduration',substr($b,12,8));return $v['scale']?$v['duration']/$v['scale']:0;}$at+=$n;}return 0;};
    try{return $walk(0,$end,0);}finally{fclose($f);}
}
function p_reel_meta_read($file){
 $bytes=@filesize($file);if(!is_int($bytes)||$bytes<8||$bytes>24000000)return null;
 $duration=(int)round(p_mp4_duration($file)*1000);if($duration<250||$duration>120000)return null;
 $f=@fopen($file,'rb');if(!$f)return null;$budget=4096;
 $boxes=function($start,$end)use($f,&$budget){$out=[];for($at=$start;$at<$end;){if(--$budget<0||$end-$at<8||fseek($f,$at)!==0)return null;$raw=fread($f,8);if(strlen($raw)!==8)return null;$b=unpack('Nsize/a4type',$raw);$n=$b['size'];if($n<8||$n>$end-$at)return null;$out[]=[$b['type'],$at+8,$at+$n];$at+=$n;}return $out;};
 try{
  $top=$boxes(0,$bytes);if($top===null)return null;$movie=null;$mdat=null;
  foreach($top as [$type,$start,$end]){if($type==='moof')return null;if($type==='moov'){if($movie!==null)return null;$movie=[$start,$end];}if($type==='mdat'&&$mdat===null)$mdat=$start;}
  if($movie===null||$mdat===null)return null;$children=$boxes(...$movie);if($children===null)return null;
  foreach($children as [$type,$start,$end]){
   if($type!=='trak')continue;$track=$boxes($start,$end);if($track===null)return null;$tkhd=null;$video=false;
   foreach($track as [$kind,$a,$b]){
    if($kind==='tkhd')$tkhd=[$a,$b];
    if($kind==='mdia'){$mdia=$boxes($a,$b);if($mdia===null)return null;foreach($mdia as [$k,$s,$e]){if($k==='hdlr'&&$e-$s>=12&&fseek($f,$s+8)===0&&fread($f,4)==='vide')$video=true;}}
   }
   if(!$video||$tkhd===null)continue;[$a,$b]=$tkhd;if($b-$a<84||fseek($f,$a)!==0)continue;$v=fread($f,1);$offset=$v==="\0"?76:($v==="\1"?88:null);if($offset===null||$b-$a<$offset+8||fseek($f,$a+$offset)!==0)continue;
   $raw=fread($f,8);if(strlen($raw)!==8)continue;$wh=unpack('Nwidth/Nheight',$raw);$w=(int)round($wh['width']/65536);$h=(int)round($wh['height']/65536);if($w<1||$h<1||$w>16384||$h>16384)continue;
   return ['duration_ms'=>$duration,'width'=>$w,'height'=>$h,'bytes'=>$bytes,'moov_first'=>(int)($movie[0]<$mdat)];
  }
  return null;
 }finally{fclose($f);}
}
// Shared-host faststart: bounded, conservative ISO BMFF subset. Unknown
// top-level layouts and offset-bearing extensions are left untouched.
function p_reel_faststart_enabled(){return (string)q("SELECT v FROM settings WHERE k='mv_reel_faststart'")->fetchColumn()==='1';}
function p_faststart_boxes($read,$start,$end,&$budget,$deadline){
 $boxes=[];
 for($at=$start;$at<$end;){
  if(--$budget<0||microtime(true)>$deadline||$end-$at<8)throw new RuntimeException('Unsupported MP4 layout');
  $raw=$read($at,8);if(strlen($raw)!==8)throw new RuntimeException('Truncated MP4');
  $b=unpack('Nsize/a4type',$raw);$n=$b['size'];
  // Extended/zero sizes are intentionally not rewritten by this bounded subset.
  if($n<8||$n>$end-$at)throw new RuntimeException('Unsupported MP4 box');
  $boxes[]=[$b['type'],$at,$n];$at+=$n;
 }
 return $boxes;
}
function p_faststart_patch_moov($movie,$ranges,$insert,$oldMoov,$deadline,&$budget){
 $movieSize=strlen($movie);$read=fn($at,$n)=>substr($movie,$at,$n);$patches=[];$total=0;
 $walk=function($start,$end,$parent,$depth)use(&$walk,$read,$ranges,$insert,$oldMoov,$movieSize,$deadline,&$budget,&$patches,&$total){
  if($depth>6)throw new RuntimeException('Unsupported MP4 depth');
  $allowed=[
   'moov'=>['mvhd','trak','udta','meta','free','skip','iods'],
   'trak'=>['tkhd','edts','mdia','udta','meta','free','skip','tref'],
   'mdia'=>['mdhd','hdlr','minf','elng','free','skip'],
   'minf'=>['vmhd','smhd','hmhd','nmhd','dinf','stbl','free','skip'],
   'stbl'=>['stsd','stts','ctts','stsc','stsz','stz2','stco','co64','stss','stps','sdtp','sbgp','sgpd','subs','padb','stdp','free','skip'],
   'dinf'=>['dref']
  ];
  $tables=0;
  foreach(p_faststart_boxes($read,$start,$end,$budget,$deadline) as [$type,$at,$size]){
   if(!in_array($type,$allowed[$parent]??[],true))throw new RuntimeException('Unsupported MP4 metadata');
   if(in_array($type,['trak','mdia','minf','stbl','dinf'],true)){
    $walk($at+8,$at+$size,$type,$depth+1);continue;
   }
   if($type==='dref'){
    // Only self-contained data references are safe for absolute chunk offsets.
    if($size<16||$read($at+8,4)!=="\0\0\0\0")throw new RuntimeException('Unsupported data reference');
    $count=unpack('N',$read($at+12,4))[1];
    $refs=p_faststart_boxes($read,$at+16,$at+$size,$budget,$deadline);
    if(count($refs)!==$count||$count<1)throw new RuntimeException('Invalid data reference');
    foreach($refs as [$rt,$ra,$rs])if($rt!=='url '||$rs!==12||$read($ra+8,4)!=="\0\0\0\1")throw new RuntimeException('External data reference');
    continue;
   }
   if($type!=='stco'&&$type!=='co64')continue;
   if(++$tables!==1||$size<16||$read($at+8,4)!=="\0\0\0\0")throw new RuntimeException('Invalid chunk offsets');
   $width=$type==='stco'?4:8;$count=unpack('N',$read($at+12,4))[1];
   if($count<1||$count>100000||$size!==16+$count*$width||($total+=$count)>100000)throw new RuntimeException('Chunk offset limit');
   $replacement='';
   for($i=0;$i<$count;$i++){
    if(($i&255)===0&&microtime(true)>$deadline)throw new RuntimeException('MP4 deadline');
    $raw=$read($at+16+$i*$width,$width);
    if($width===8){$p=unpack('Nhi/Nlo',$raw);if($p['hi']!==0)throw new RuntimeException('Chunk offset outside file');$offset=$p['lo'];}
    else $offset=unpack('N',$raw)[1];
    $valid=false;foreach($ranges as [$a,$b])if($offset>=$a&&$offset<$b){$valid=true;break;}
    if(!$valid)throw new RuntimeException('Chunk offset outside media payload');
    // Moving the unchanged-size moov shifts boxes before its original
    // location by the movie length; later media retains its old offset.
    $next=$offset>=$insert&&$offset<$oldMoov?$offset+$movieSize:$offset;
    $replacement.=$width===4?pack('N',$next):pack('NN',0,$next);
   }
   $patches[]=[$at+16,$count*$width,$replacement];
  }
  if($parent==='stbl'&&$tables!==1)throw new RuntimeException('Missing chunk table');
 };
 $walk(8,strlen($movie),'moov',0);
 if($total<1)throw new RuntimeException('Missing chunk offsets');
 foreach($patches as [$at,$n,$value])$movie=substr_replace($movie,$value,$at,$n);
 return $movie;
}
// All failure paths retain the original bytes. No external executable or
// whole-video allocation. Use an exclusive temporary file in private storage.
function p_reel_faststart($path,$seconds=2.0){
 if(PHP_INT_SIZE<8||!is_string($path)||is_link($path))return 'skipped';
 $deadline=microtime(true)+max(.1,min(5.0,(float)$seconds));$src=null;$dst=null;$tmp=null;
 try{
  $before=p_reel_meta_read($path);if(!$before)return 'skipped';if($before['moov_first'])return 'already';
  if(memory_get_usage(true)+12000000>p_size(ini_get('memory_limit'))*.8)return 'skipped';
  $src=@fopen($path,'rb');if(!$src||!flock($src,LOCK_EX|LOCK_NB))return 'skipped';
  $stat=fstat($src);$len=$stat['size']??0;if($len!==$before['bytes']||($stat['mode']&0170000)!==0100000)return 'skipped';
  $read=function($at,$n)use($src){if(fseek($src,$at)!==0)throw new RuntimeException('MP4 seek failed');$b='';while(strlen($b)<$n&&!feof($src)){$part=fread($src,min(65536,$n-strlen($b)));if($part===false||$part==='')break;$b.=$part;}return $b;};
  $budget=4096;$top=p_faststart_boxes($read,0,$len,$budget,$deadline);$movie=null;$ranges=[];$insert=null;
  if(($top[0][0]??null)!=='ftyp')return 'skipped';
  foreach($top as [$type,$at,$size]){
   if(!in_array($type,['ftyp','free','skip','wide','mdat','moov'],true))return 'skipped';
   if($type==='moov'){if($movie!==null||$size>2000000)return 'skipped';$movie=[$at,$size];}
   if($type==='mdat'){if(count($ranges)>=16)return 'skipped';$insert??=$at;$ranges[]=[$at+8,$at+$size];}
  }
  if(!$movie||$insert===null||$movie[0]<$insert)return 'skipped';
  [$oldMoov,$movieSize]=$movie;$data=$read($oldMoov,$movieSize);if(strlen($data)!==$movieSize)return 'skipped';
  $patched=p_faststart_patch_moov($data,$ranges,$insert,$oldMoov,$deadline,$budget);
  if(strlen($patched)!==$movieSize)return 'skipped';
  $tmp=dirname($path).'/.faststart-'.bin2hex(random_bytes(16)).'.tmp';
  $dst=@fopen($tmp,'x+b');if(!$dst)return 'skipped';if(!chmod($tmp,0600))return 'skipped';
  $write=function($bytes)use($dst,$deadline){if(microtime(true)>$deadline||fwrite($dst,$bytes)!==strlen($bytes))throw new RuntimeException('MP4 write failed');};
  foreach($top as [$type,$at,$size]){
   if($at===$insert)$write($patched);
   if($at===$oldMoov)continue;
   for($off=0;$off<$size;){$n=min(65536,$size-$off);$b=$read($at+$off,$n);if(strlen($b)!==$n)throw new RuntimeException('MP4 copy failed');$write($b);$off+=$n;}
  }
  if(ftell($dst)!==$len||!fflush($dst))return 'skipped';
  if(function_exists('fsync')&&!fsync($dst))return 'skipped';
  fclose($dst);$dst=null;clearstatcache(true,$tmp);
  $after=p_reel_meta_read($tmp);$expected=$before;$expected['moov_first']=1;
  if($after!==$expected||microtime(true)>$deadline)return 'skipped';
  clearstatcache(true,$path);$current=@lstat($path);
  if(!$current||is_link($path)||$current['dev']!==$stat['dev']||$current['ino']!==$stat['ino']||$current['size']!==$stat['size']||$current['mtime']!==$stat['mtime']||$current['ctime']!==$stat['ctime'])return 'skipped';
  if(!@rename($tmp,$path))return 'skipped';$tmp=null;clearstatcache(true,$path);return 'rewritten';
 }catch(Throwable $e){return 'skipped';}
 finally{if(is_resource($dst))fclose($dst);if(is_resource($src)){flock($src,LOCK_UN);fclose($src);}if($tmp!==null&&is_file($tmp))@unlink($tmp);}
}
function p_reel_faststart_upload($name){
 if(p_reel_faststart_enabled())p_reel_faststart(p_path($name));
}
function p_reel_meta_enabled(){return (string)q("SELECT v FROM settings WHERE k='mv_reel_meta_enabled'")->fetchColumn()==='1';}
// Called while the publishing transaction owns the post. The digest is private; rendition metadata remains feature-gated.
function p_reel_meta_store($postId,$name,$width=0,$height=0){
 $path=p_path($name);if(!is_file($path))return false;$hash=hash_file('sha256',$path);if(!is_string($hash)||!preg_match('/^[a-f0-9]{64}$/D',$hash))throw new RuntimeException('Video digest unavailable');
 $m=p_reel_meta_read($path);if(!$m){$duration=(int)round(p_mp4_duration($path)*1000);if($duration<1||$duration>120000||$width<1||$height<1)return false;$m=['duration_ms'=>$duration,'width'=>$width,'height'=>$height,'bytes'=>filesize($path),'moov_first'=>0];}
 // Exact matches are an internal abuse signal, not proof of infringement or an automatic rejection.
 $duplicate=(bool)q('SELECT 1 FROM mv_post_reel_meta WHERE content_sha256=? AND post_id<>? LIMIT 1',[$hash,$postId])->fetchColumn();
 q('INSERT INTO mv_post_reel_meta(post_id,duration_ms,width,height,bytes,moov_first,created,content_sha256) VALUES(?,?,?,?,?,?,UNIX_TIMESTAMP(),?) ON DUPLICATE KEY UPDATE duration_ms=VALUES(duration_ms),width=VALUES(width),height=VALUES(height),bytes=VALUES(bytes),moov_first=VALUES(moov_first),content_sha256=VALUES(content_sha256)',[$postId,$m['duration_ms'],$m['width'],$m['height'],$m['bytes'],$m['moov_first'],$hash]);
 if($duplicate)error_log('Mayuric exact Reel re-upload detected');return true;
}
// Count committed hard-purged attempts once, excluding cancellations and live
// posts. The receipt does not retain the post type; conservatively count unknown
// purged posts against the Reel ceiling too. No new personal-data table is needed.
function p_recent_purged_publish_count($uid){
 return (int)q('SELECT COUNT(*) FROM mv_post_publish_attempts r WHERE r.user_id=? AND r.pk IS NOT NULL AND r.created>UNIX_TIMESTAMP()-86400 AND NOT EXISTS(SELECT 1 FROM mv_posts p WHERE p.user_id=r.user_id AND p.client_key=r.client_key)',[$uid])->fetchColumn();
}
// Serialized by the creator account lock. Keep the existing global post limit,
// and a configurable daily Reel-specific ceiling (default 50 for compatibility).
function p_reel_publish_limit($uid,$id){
 $raw=q("SELECT v FROM settings WHERE k='mv_reel_publish_max'")->fetchColumn();$max=is_string($raw)&&preg_match('/^(?:[1-9]|[1-4][0-9]|50)$/D',$raw)?(int)$raw:50;
 if((int)q('SELECT COUNT(*) FROM mv_posts p WHERE p.user_id=? AND p.id<>? AND p.created>UNIX_TIMESTAMP()-86400'.p_reel_filter(),[$uid,$id])->fetchColumn()+p_recent_purged_publish_count($uid)>=$max)err('Daily Reel publishing limit reached',429);
}
// A lifetime seen row remains compatible with Posts. Count at most one public
// Reel view per UTC calendar day; store only the last day and aggregate repeats.
// Claim each milestone once, under the same post lock as the counted view.
function p_reel_counted_milestone($row){
 $n=(int)$row['view_c']+1;if(!in_array($n,[100,1000],true)||!p_reels_enabled())return null;
 if(!q('INSERT IGNORE INTO mv_post_reel_milestones VALUES(?,?,UNIX_TIMESTAMP())',[$row['id'],$n])->rowCount())return null;
 $to=(int)$row['user_id'];if(!p_reel_milestone_enabled($to)||q('SELECT quiet FROM mv_post_prefs WHERE user_id=?',[$to])->fetchColumn())return null;
 notify($to,'prview'.$n,0,$row['pk']);return $to;
}
function p_count_view($row,$uid){
 $id=$row['id'];$reel=(bool)$row['is_reel'];if($reel&&(!(bool)$row['public_reel']||(int)$row['user_id']===(int)$uid))return;
 $now=(int)q('SELECT UNIX_TIMESTAMP()')->fetchColumn();$day=intdiv($now,86400);
 if(q('INSERT IGNORE INTO mv_post_views(post_id,user_id,created) VALUES(?,?,?)',[$id,$uid,$now])->rowCount()){q('UPDATE mv_posts SET view_c=view_c+1 WHERE id=?',[$id]);return $reel?p_reel_counted_milestone($row):null;}
 if(!$reel)return;
 $first=(int)q('SELECT created FROM mv_post_views WHERE post_id=? AND user_id=?',[$id,$uid])->fetchColumn();
 $old=q('SELECT last_day FROM mv_post_reel_view_counts WHERE post_id=? AND user_id=? FOR UPDATE',[$id,$uid])->fetchColumn();
 if($day<=($old===false?intdiv($first,86400):(int)$old))return;
 q('INSERT INTO mv_post_reel_view_counts(post_id,user_id,last_day,extra_count) VALUES(?,?,?,1) ON DUPLICATE KEY UPDATE last_day=VALUES(last_day),extra_count=extra_count+1',[$id,$uid,$day]);
 q('UPDATE mv_posts SET view_c=view_c+1 WHERE id=?',[$id]);return p_reel_counted_milestone($row);
}
// Queue in the same transaction as the removal of the last DB reference.
function p_queue_files($rows){
 global $db;if(!$db->inTransaction())throw new LogicException('File queue requires transaction');
 $names=[];foreach($rows as $r)foreach(['file','thumb','fullfile'] as $k){$f=$r[$k]??null;if(is_string($f)&&preg_match('/^[a-f0-9]{32}\.(jpg|webp|mp4)$/D',$f))$names[$f]=true;}
 foreach(array_keys($names) as $f)q('INSERT IGNORE INTO mv_post_file_gc(file,queued,next_try) VALUES(?,UNIX_TIMESTAMP(),UNIX_TIMESTAMP())',[$f]);
}
// Filenames are generated randomly and never reused. Check both live and staged
// references before unlinking, including historical duplicate references.
function p_gc_files($limit=20){
 global $db;if($db->inTransaction())throw new LogicException('File cleanup requires committed references');
 $limit=max(1,min(100,(int)$limit));
 foreach(q('SELECT file FROM mv_post_file_gc WHERE next_try<=UNIX_TIMESTAMP() ORDER BY next_try,file LIMIT '.$limit)->fetchAll(PDO::FETCH_COLUMN) as $f){
  try{
   // A short claim limits simultaneous cleanup workers; an interrupted claim expires.
   if(!q('UPDATE mv_post_file_gc SET next_try=UNIX_TIMESTAMP()+300 WHERE file=? AND next_try<=UNIX_TIMESTAMP()',[$f])->rowCount())continue;
   $ref=q('SELECT EXISTS(SELECT 1 FROM mv_post_stage WHERE file=?) OR EXISTS(SELECT 1 FROM mv_post_stage WHERE thumb=?) OR EXISTS(SELECT 1 FROM mv_post_stage WHERE fullfile=?) OR EXISTS(SELECT 1 FROM mv_post_media WHERE file=?) OR EXISTS(SELECT 1 FROM mv_post_media WHERE thumb=?) OR EXISTS(SELECT 1 FROM mv_post_media WHERE fullfile=?)',array_fill(0,6,$f))->fetchColumn();
   if($ref){q('UPDATE mv_post_file_gc SET next_try=UNIX_TIMESTAMP()+3600 WHERE file=?',[$f]);continue;}
   p_reel_variant_gc($f);$path=p_path($f);clearstatcache(true,$path);
   if(file_exists($path)&&(!is_file($path)||!@unlink($path)))throw new RuntimeException('File unlink failed');
   mv_db_transaction(function()use($f){q('DELETE FROM mv_post_lqip WHERE file=?',[$f]);q('DELETE FROM mv_post_file_gc WHERE file=?',[$f]);});
  }catch(Throwable $e){
   error_log('Mayuric file cleanup failed: '.$e->getMessage());
   q('UPDATE mv_post_file_gc SET attempts=attempts+1,next_try=UNIX_TIMESTAMP()+3600 WHERE file=?',[$f]);
  }
 }
}
function p_remove_files($r){
 // Compatibility for operator tooling. Prefer p_queue_files inside its transaction.
 global $db;$db->beginTransaction();try{p_queue_files([$r]);$db->commit();}catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}p_gc_files();
}
// Shared bounded retention policy for scheduled and opportunistic maintenance.
// Only fixed internal identifiers are used; all time cutoffs derive from the DB.
function p_reel_retention_batch($apply=false){
 global $db;if($apply&&!$db->inTransaction())throw new LogicException('Retention requires transaction');
 $now=(int)q('SELECT UNIX_TIMESTAMP()')->fetchColumn();
 $policies=['discovery'=>['mv_post_discovery','created',$now-1800,100],
  'reel_watches'=>['mv_post_reel_watches','created',$now-2592000,500],
  'reel_events'=>['mv_post_reel_events','ts',$now-5184000,500],
  'reel_qoe'=>['mv_post_reel_qoe','day_no',intdiv($now,86400)-60,500]];
 $stats=[];foreach($policies as $key=>[$table,$column,$cutoff,$limit]){
  $stats[$key]=$apply?q("DELETE FROM $table WHERE $column<? ORDER BY $column LIMIT $limit",[$cutoff])->rowCount():(int)q("SELECT COUNT(*) FROM (SELECT $column FROM $table WHERE $column<? ORDER BY $column LIMIT $limit) candidates",[$cutoff])->fetchColumn();
 }return $stats;
}
function p_reel_retention_run($apply=false){
 global $db;if(!$apply)return p_reel_retention_batch(false);
 $lock='mv_gc_'.substr(hash('sha256',(string)q('SELECT DATABASE()')->fetchColumn()),0,32);
 if((int)q('SELECT GET_LOCK(?,0)',[$lock])->fetchColumn()!==1)return null;
 try{return mv_db_transaction(fn()=>p_reel_retention_batch(true));}
 finally{q('SELECT RELEASE_LOCK(?)',[$lock]);}
}
// Nonblocking singleton lease: no simultaneous opportunistic/CLI cleanup.
function p_cleanup($force=false){
 global $db;if(!$force&&random_int(1,20)!==1)return null;
 $lock=null;$claimed=false;
 try{
  $lock='mv_gc_'.substr(hash('sha256',(string)q('SELECT DATABASE()')->fetchColumn()),0,32);
  $claimed=(int)q('SELECT GET_LOCK(?,0)',[$lock])->fetchColumn()===1;
  if(!$claimed)return null;
  $db->beginTransaction();
  $stats=p_reel_retention_batch(true)+[
   'drafts'=>q('DELETE FROM mv_post_drafts WHERE updated<UNIX_TIMESTAMP()-86400 ORDER BY updated LIMIT 50')->rowCount(),
   'uploads'=>q('DELETE FROM mv_post_uploads WHERE updated<UNIX_TIMESTAMP()-86400 ORDER BY updated LIMIT 10')->rowCount()];
  $rows=q('SELECT token,file,thumb,fullfile FROM mv_post_stage WHERE created<UNIX_TIMESTAMP()-86400 ORDER BY created LIMIT 20 FOR UPDATE')->fetchAll();
  foreach($rows as $r)q('DELETE FROM mv_post_stage WHERE token=?',[$r['token']]);
  $stats['stages']=count($rows);
  // Indexed aged-deletion path; never combine with an unbounded missing-owner scan.
  $old=q('SELECT id FROM mv_posts WHERE deleted_at<UNIX_TIMESTAMP()-2592000 ORDER BY deleted_at,id LIMIT 10 FOR UPDATE')->fetchAll(PDO::FETCH_COLUMN);
  // Sweep only a bounded primary-key window per scheduled run. No table-wide
  // scan on the publishing request path. Persist cursor after successful commit.
  if($force){
   q("INSERT IGNORE INTO settings(k,v) VALUES('mv_gc_cursor','0')");
   $cursor=q("SELECT v FROM settings WHERE k='mv_gc_cursor' FOR UPDATE")->fetchColumn();
   if(!ctype_digit((string)$cursor))$cursor='0';
   $window=q('SELECT p.id,a.id owner_exists FROM (SELECT id,user_id FROM mv_posts WHERE id>? ORDER BY id LIMIT 100) p LEFT JOIN users a ON a.id=p.user_id ORDER BY p.id',[$cursor])->fetchAll();
   $stats['scanned']=count($window);
   foreach($window as $r)if($r['owner_exists']===null){
    $missing=q('SELECT p.id FROM mv_posts p LEFT JOIN users a ON a.id=p.user_id WHERE p.id=? AND a.id IS NULL FOR UPDATE',[$r['id']])->fetchColumn();
    if($missing)$old[]=$missing;
   }
   q("UPDATE settings SET v=? WHERE k='mv_gc_cursor'",[count($window)<100?'0':(string)end($window)['id']]);
  }
  $old=array_values(array_unique($old));$stats['posts']=count($old);
  if($old){
   $ph=implode(',',array_fill(0,count($old),'?'));
   $rows=array_merge($rows,q('SELECT file,thumb,fullfile FROM mv_post_media WHERE post_id IN ('.$ph.')',$old)->fetchAll());
   q('INSERT IGNORE INTO mv_post_publish_attempts(user_id,client_key,pk,created) SELECT user_id,client_key,pk,created FROM mv_posts WHERE id IN ('.$ph.')',$old);
   p_reel_purge_references($old);
   q('DELETE FROM mv_posts WHERE id IN ('.$ph.')',$old);
  }
  p_queue_files($rows);$db->commit();p_gc_files($force?100:20);return $stats;
 }catch(Throwable $e){if($db->inTransaction())$db->rollBack();if($force)throw $e;error_log('Mayuric post cleanup: '.$e->getMessage());return null;}
 finally{if($claimed){try{q('SELECT RELEASE_LOCK(?)',[$lock]);}catch(Throwable $e){if($force)throw $e;error_log('Mayuric cleanup lock release: '.$e->getMessage());}}}
}
function p_tags($id,$caption) {
    preg_match_all('/#([\p{L}\p{M}\p{N}_]{1,60})/u',$caption,$m);$tags=array_slice(array_unique($m[1]),0,30);
    q('DELETE FROM mv_post_tags WHERE post_id=?',[$id]);
    foreach($tags as $t){if(class_exists('Normalizer'))$t=Normalizer::normalize($t,Normalizer::FORM_KC);q('INSERT IGNORE INTO mv_post_tags VALUES(?,?)',[$id,mb_strtolower($t)]);}
}
// Exact event keys fit the installed legacy VARCHAR(40) without schema changes.
function p_notif_post_key_sql(){
 return "(CASE WHEN n.type IN('pcomment','preply','pcmention') THEN SUBSTRING_INDEX(n.data,'/',1) ELSE n.data END)";
}
function p_notif_comment_match($alias){
 return "(n.data=p.pk OR n.data=CONCAT(p.pk,'/',$alias.id))";
}
function p_notif_pref_key($uid){return 'mpn:'.(int)$uid;}
function p_notif_type_bit($type){return ['plike'=>1,'pcomment'=>2,'preply'=>2,'pmention'=>4,'pcmention'=>4,'pquote'=>8,'pcollab'=>16][$type]??0;}
function p_notif_mask($uid){$raw=q('SELECT v FROM settings WHERE k=?',[p_notif_pref_key($uid)])->fetchColumn();return is_string($raw)&&preg_match('/^(?:[0-9]|[12][0-9]|3[01])$/D',$raw)?(int)$raw:31;}
function p_reel_milestone_pref_key($uid){return 'mprn:'.(int)$uid;}
function p_reel_milestone_enabled($uid){return q('SELECT v FROM settings WHERE k=?',[p_reel_milestone_pref_key($uid)])->fetchColumn()!=='0';}
function p_notif_where($uid) {
 $types="n.type IN('plike','pcomment','preply','pmention','pcmention','pquote','pcollab')";$milestones="n.type IN('prview100','prview1000')";if(!p_enabled())return ' AND NOT ('.$types.' OR '.$milestones.')';$u=(int)$uid;
 $milestoneGate=' AND NOT ('.$milestones.')';
 if(p_reels_enabled()&&p_reel_milestone_enabled($u))$milestoneGate=' AND (NOT ('.$milestones.') OR (n.actor=0 AND n.user_id='.$u.' AND NOT EXISTS(SELECT 1 FROM mv_post_prefs pref WHERE pref.user_id='.$u.' AND pref.quiet=1) AND EXISTS(SELECT 1 FROM mv_posts p JOIN users a ON a.id=p.user_id JOIN mv_post_reel_milestones rm ON rm.post_id=p.id AND rm.threshold=CASE n.type WHEN \'prview100\' THEN 100 ELSE 1000 END WHERE p.pk=n.data AND p.user_id='.$u.' AND a.act=1 AND a.priv=0 AND p.audience=0 AND p.sensitive=0 AND '.p_vis($u).p_reel_filter().')))';$mask=p_notif_mask($u);$allowed=[];foreach(['plike','pcomment','preply','pmention','pcmention','pquote','pcollab'] as $type)if($mask&p_notif_type_bit($type))$allowed[]="'".$type."'";if(!$allowed)return $milestoneGate.' AND NOT ('.$types.')';$category=$milestoneGate.' AND (NOT ('.$types.') OR n.type IN('.implode(',',$allowed).'))';
 // Re-check recipient and actor access. Actor may have unfollowed or been removed from Close Friends.
 return $category.' AND (NOT ('.$types.') OR (EXISTS(SELECT 1 FROM users actor WHERE actor.id=n.actor) AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=n.actor AND b.blocked='.$u.') OR (b.blocked=n.actor AND b.blocker='.$u.')) AND NOT EXISTS(SELECT 1 FROM mv_post_mutes m WHERE m.user_id='.$u.' AND m.peer_id=n.actor) AND NOT EXISTS(SELECT 1 FROM mv_post_prefs pref WHERE pref.user_id='.$u.' AND pref.quiet=1) AND EXISTS(SELECT 1 FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.pk='.p_notif_post_key_sql().' AND '.p_vis($u).' AND (n.type<>\'plike\' OR EXISTS(SELECT 1 FROM mv_post_reacts nr WHERE nr.post_id=p.id AND nr.user_id=n.actor)) AND (n.type NOT IN(\'pcomment\',\'preply\') OR EXISTS(SELECT 1 FROM mv_post_comments nc WHERE nc.post_id=p.id AND nc.user_id=n.actor AND '.p_notif_comment_match('nc').' AND ((n.type=\'pcomment\' AND nc.parent_id IS NULL) OR (n.type=\'preply\' AND nc.parent_id IS NOT NULL)) AND '.p_comment_visible('nc',$u).')) AND (n.type<>\'pcmention\' OR EXISTS(SELECT 1 FROM mv_post_comment_mentions mm JOIN mv_post_comments cm ON cm.id=mm.comment_id WHERE cm.post_id=p.id AND cm.user_id=n.actor AND mm.user_id='.$u.' AND '.p_notif_comment_match('cm').' AND '.p_comment_visible('cm',$u).')) AND (n.type<>\'pmention\' OR EXISTS(SELECT 1 FROM mv_post_mentions pm WHERE pm.post_id=p.id AND pm.user_id='.$u.' AND n.actor=p.user_id)) AND (n.type<>\'pcollab\' OR EXISTS(SELECT 1 FROM mv_post_collabs c JOIN users cu ON cu.id=c.user_id WHERE c.post_id=p.id AND c.user_id='.$u.' AND c.status=0 AND '.p_collab_eligible().')) AND (n.type<>\'pquote\' OR EXISTS(SELECT 1 FROM mv_post_quotes z JOIN mv_posts src ON src.id=z.source_id JOIN users sa ON sa.id=src.user_id JOIN mv_post_remix_prefs mp ON mp.post_id=src.id AND mp.enabled=1 WHERE z.post_id=p.id AND src.user_id='.$u.' AND sa.priv=0 AND src.audience=0 AND src.sensitive=0 AND src.deleted_at IS NULL AND src.archived=0 AND NOT EXISTS(SELECT 1 FROM mv_post_review sr WHERE sr.target_type=0 AND sr.target_id=src.id AND sr.state=2) AND src.publish_at<=UNIX_TIMESTAMP() AND (src.expires IS NULL OR src.expires>UNIX_TIMESTAMP()))) AND NOT EXISTS(SELECT 1 FROM blocks ab WHERE (ab.blocker=n.actor AND ab.blocked=p.user_id) OR (ab.blocked=n.actor AND ab.blocker=p.user_id)) AND (n.actor=p.user_id OR (p.audience IN(0,1,2) AND ((a.priv=0 AND p.audience=0) OR EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=n.actor AND f.followee_id=p.user_id AND f.status=1)) AND (p.audience<>2 OR EXISTS(SELECT 1 FROM mv_post_cf c WHERE c.user_id=p.user_id AND c.peer_id=n.actor)))))))';
}
function p_notify($to,$type,$pk,$comment=null) {
    global $uid;if($to==$uid||is_blocked($uid,$to)||!(p_notif_mask($to)&p_notif_type_bit($type)))return false;
    if(q('SELECT 1 FROM mv_post_mutes WHERE user_id=? AND peer_id=?',[$to,$uid])->fetchColumn())return false;
    if(q('SELECT quiet FROM mv_post_prefs WHERE user_id=?',[$to])->fetchColumn())return false;
    if(in_array($type,['pcomment','preply','pcmention'],true)){if(!preg_match('/^[1-9][0-9]{0,18}$/D',(string)$comment))throw new LogicException('Missing comment event identity');$pk.='/'.$comment;}
    notify($to,$type,$uid,$pk);return true;
}
// Notify the immediate parent author as well as the post owner, but only
// if the exact new comment and every ancestor are visible to that recipient.
function p_reply_notifications($post,$pk,$cid,$parent,$owner,$actor){
 $recipients=[(int)$owner];if($parent){$peer=q('SELECT user_id FROM mv_post_comments WHERE id=? AND post_id=?',[$parent,$post])->fetchColumn();if($peer)$recipients[]=(int)$peer;}
 $targets=[];foreach(array_unique($recipients) as $recipient){
  if($recipient===(int)$actor)continue;
  if(q('SELECT 1 FROM mv_post_comments c JOIN mv_posts p ON p.id=c.post_id JOIN users a ON a.id=p.user_id WHERE c.id=? AND p.id=? AND '.p_vis($recipient).' AND '.p_comment_visible('c',$recipient),[$cid,$post])->fetchColumn()&&p_notify($recipient,$parent?'preply':'pcomment',$pk,$cid))$targets[]=$recipient;
 }return $targets;
}
function p_event_push($to,$data) { global $uid;finish($data);if($to!=$uid){try{push_to($to);}catch(Throwable $e){error_log('Mayuric post push: '.$e->getMessage());}}exit; }
function p_cursor($v) { if(!is_string($v)||!preg_match('/^(\d{1,10}):([A-Za-z0-9]{11})$/D',$v,$m))return [PHP_INT_MAX,PHP_INT_MAX];$id=q('SELECT id FROM mv_posts WHERE pk=?',[$m[2]])->fetchColumn();// A removed boundary must not skip other rows sharing its timestamp.
return [(int)$m[1],$id?(int)$id:PHP_INT_MAX]; }
// Metadata validation is not legal clearance: the operator must verify and retain evidence.
function p_music_validate($dir,$rows,&$errors) {
 $errors=[];$out=[];$seen=[];
 if(!is_array($rows)||!array_is_list($rows)||count($rows)>500){$errors[]='Catalogue must be a list of at most 500 tracks';return [];}
 foreach($rows as $i=>$r){
  $bad=function($reason)use(&$errors,$i){$errors[]='Entry '.($i+1).': '.$reason;};
  if(!is_array($r)||!is_string($r['id']??null)||!preg_match('/^l:([A-Za-z0-9_-][A-Za-z0-9_.-]{0,55}\.(mp3|m4a|aac|ogg|wav))$/Di',$r['id'],$m)){$bad('Invalid local audio ID');continue;}
  $key=strtolower($r['id']);if(isset($seen[$key])){$bad('Duplicate ID');continue;}$seen[$key]=true;
  $path=$dir.'/'.$m[1];if(!is_file($path)||is_link($path)||!is_readable($path)||filesize($path)<1||filesize($path)>24000000){$bad('Missing or invalid local audio file');continue;}
  // Fileinfo checks media type, not the authenticity of rights or full codec validity.
  $ext=strtolower(pathinfo($path,PATHINFO_EXTENSION));
  $types=['mp3'=>['audio/mpeg','audio/mp3'],'m4a'=>['audio/mp4','audio/x-m4a','audio/m4a'],'aac'=>['audio/aac','audio/x-aac'],'ogg'=>['audio/ogg'],'wav'=>['audio/wav','audio/x-wav','audio/vnd.wave','audio/wave']];
  // Disallow ambiguous multi-extension filenames that some web servers treat as scripts.
  if(preg_match('/\.(?:php[0-9]*|phtml|phar|cgi|pl|asp|aspx|jsp|shtml)\./i',$m[1])){$bad('Unsafe audio filename');continue;}
  $mime=function_exists('finfo_open')?(new finfo(FILEINFO_MIME_TYPE))->file($path):false;
  if(!in_array($mime,$types[$ext]??[],true)){$bad('Audio MIME does not match extension');continue;}
  $valid=true;foreach(['title'=>80,'artist'=>80,'license'=>240,'source_url'=>1000,'attribution'=>500] as $field=>$max){
   $v=$r[$field]??null;if(!is_string($v)||!mb_check_encoding($v,'UTF-8')||trim($v)===''||mb_strlen($v)>$max||preg_match('/[\x00-\x1f\x7f]/',$v)){$bad('Invalid or missing '.$field);$valid=false;}
  }
  if(!$valid)continue;
  $url=parse_url($r['source_url']);if(!filter_var($r['source_url'],FILTER_VALIDATE_URL)||!is_array($url)||strtolower($url['scheme']??'')!=='https'||empty($url['host'])||isset($url['user'])||isset($url['pass'])){$bad('Source URL must be HTTPS without credentials');continue;}
  if(($r['approved']??null)!==true){$bad('Explicit operator approval required');continue;}
  $out[$r['id']]=array_intersect_key($r,array_flip(['id','title','artist','license','source_url','attribution']));
 }
 return $errors?[]:$out;
}
function p_music_library() {
 $f=__DIR__.'/music/tracks.json';if(!is_file($f)||filesize($f)>1048576)return [];
 $rows=json_decode((string)file_get_contents($f),true);$errors=[];
 return p_music_validate(__DIR__.'/music',$rows,$errors);
}
function p_audio_catalogue($uid){
 $term=$_GET['q']??'';$mode=$_GET['mode']??'trending';
 if(!is_string($term)||!mb_check_encoding($term,'UTF-8')||mb_strlen($term)>80||!in_array($mode,['trending','all','saved'],true))err('Invalid catalogue query');
 $library=p_music_library();if(!$library)out(['items'=>[]]);
 $where=p_discovery_public_where($uid).p_reel_filter();
 $keys=array_keys($library);$ph=implode(',',array_fill(0,count($keys),'?'));
 $counts=array_column(q("SELECT mu.track,COUNT(*) recent FROM mv_post_music mu JOIN mv_posts p ON p.id=mu.post_id JOIN users a ON a.id=p.user_id WHERE $where AND p.created>=UNIX_TIMESTAMP()-604800 AND mu.track IN ($ph) GROUP BY mu.track",$keys)->fetchAll(),'recent','track');
 $saved=array_fill_keys(q('SELECT audio_key FROM mv_post_audio_saves WHERE user_id=?',[$uid])->fetchAll(PDO::FETCH_COLUMN),true);
 $items=[];foreach($library as $id=>$track){$key='catalogue:'.$id;$isSaved=isset($saved[$key]);if($mode==='saved'&&!$isSaved||trim($term)!==''&&mb_stripos($track['title'],trim($term),0,'UTF-8')===false)continue;$items[]=$track+['audio_id'=>$key,'recent_uses'=>(int)($counts[$id]??0),'saved'=>$isSaved];}
 usort($items,function($a,$b)use($mode){return ($mode==='trending'?($b['recent_uses']<=>$a['recent_uses']):0)?:strcasecmp($a['title'],$b['title'])?:strcmp($a['id'],$b['id']);});
 out(['items'=>$items]);
}
function p_set_music($id,$in) {
    if(!array_key_exists('music',$in))return;
    $track=$in['music'];if($track===''||$track===null){q('DELETE FROM mv_post_music WHERE post_id=?',[$id]);return;}
    if(!is_string($track)||!isset(p_music_library()[$track]))err('Track unavailable',400);
    $start=$in['music_start']??0;if(!is_numeric($start)||(int)$start<0||(int)$start>3600)err('Invalid music start');
    q('INSERT INTO mv_post_music VALUES(?,?,?) ON DUPLICATE KEY UPDATE track=VALUES(track),start_sec=VALUES(start_sec)',[$id,$track,(int)$start]);
}
function p_collection($ck,$uid,$lock=false) {
    if(!is_string($ck)||!preg_match('/^[A-Za-z0-9]{11}$/D',$ck))err('Collection unavailable',404);
    $c=q('SELECT id,ck,name FROM mv_post_collections WHERE ck=? AND user_id=?'.($lock?' FOR UPDATE':''),[$ck,$uid])->fetch();if(!$c)err('Collection unavailable',404);return $c;
}
function p_gif($body) {
    if(strpos($body,'[[gif:')!==0)return false;
    if(!preg_match('/^\[\[gif:(local|giphy):([A-Za-z0-9_-]{1,64})\]\]$/D',$body,$m))err('Invalid GIF');
    if($m[1]==='local'){
      if(!preg_match('/^[a-z0-9_-]{1,64}$/D',$m[2])||!is_file(__DIR__.'/gifs/'.$m[2].'.gif'))err('GIF not available');
      $path=__DIR__.'/gifs/catalog.json';$rows=is_file($path)?json_decode((string)file_get_contents($path),true):[];
      $found=false;foreach(is_array($rows)?$rows:[] as $r)if(($r['id']??null)===$m[2]){$found=true;break;}if(!$found)err('GIF not available');
    }elseif(!defined('GIPHY_PUBLIC_KEY')||!GIPHY_PUBLIC_KEY)err('Online GIFs are not configured');
    return true;
}

function p_remix_source($pk,$uid) {
 $r=p_available($pk,$uid,true);$id=$r['id'];
 if(!q('SELECT 1 FROM mv_posts p JOIN users a ON a.id=p.user_id JOIN mv_post_remix_prefs m ON m.post_id=p.id AND m.enabled=1 WHERE p.id=? AND a.priv=0 AND p.audience=0 AND p.sensitive=0 AND NOT EXISTS(SELECT 1 FROM mv_post_quotes z WHERE z.post_id=p.id)',[$id])->fetchColumn())err('This post is not available for quoting',404);
 return $r;
}
function p_set_remix($id,$in) {
 if(!array_key_exists('allow_remix',$in))return;
 $enabled=!empty($in['allow_remix'])?1:0;
 q('INSERT INTO mv_post_remix_prefs VALUES(?,?) ON DUPLICATE KEY UPDATE enabled=VALUES(enabled)',[$id,$enabled]);
 // Turning off quoting detaches all existing references. Turning it on never restores removed links.
 if(!$enabled)q('DELETE FROM mv_post_quotes WHERE source_id=?',[$id]);
}
function p_quote_create($in,$uid) {
 global $db;
 rl('postcreate:'.$uid,20,3600);$key=p_key($in['client_key']??'');$caption=p_text($in['caption']??'',2200);if($caption==='')err('Add your own thought');
 if(preg_match_all('/#[\p{L}\p{M}\p{N}_]+/u',$caption)>30||preg_match_all('/@[A-Za-z0-9_]+/u',$caption)>20||preg_match_all('~https?://~i',$caption)>8)err('Too many tags, mentions or links');
 $aud=p_enum($in['audience']??0,3);$db->beginTransaction();mv_lock_accounts($uid);
 $receipt=p_publish_receipt($uid,$key);if($receipt['committed']){$db->commit();out(['pk'=>$receipt['pk'],'state'=>$receipt['state']]);}if($receipt['state']==='cancelled')err('Publishing attempt cancelled',409);
 if((int)q('SELECT COUNT(*) FROM mv_posts WHERE user_id=? AND created>UNIX_TIMESTAMP()-86400',[$uid])->fetchColumn()+p_recent_purged_publish_count($uid)>=50)err('Daily post limit reached',429);
 $source=p_remix_source($in['source']??'',$uid);$pk=p_pk();
 q('INSERT INTO mv_posts(pk,user_id,client_key,caption,audience,created,publish_at) VALUES(?,?,?,?,?,UNIX_TIMESTAMP(),UNIX_TIMESTAMP())',[$pk,$uid,$key,$caption,$aud]);$id=$db->lastInsertId();
 q('INSERT INTO mv_post_quotes VALUES(?,?,UNIX_TIMESTAMP())',[$id,$source['id']]);p_tags($id,$caption);
 // Notify only when the original author is also authorized to see the quoting post.
 $to=(int)$source['user_id'];$notify=false;if($to!=$uid&&q('SELECT 1 FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.id=? AND '.p_vis($to),[$id])->fetchColumn())$notify=p_notify($to,'pquote',$pk);
 $targets=p_caption_mentions($id,$pk,$caption,$uid);if($notify)array_unshift($targets,$to);q('INSERT INTO mv_post_publish_attempts VALUES(?,?,?,UNIX_TIMESTAMP())',[$uid,$key,$pk]);$db->commit();p_push_many($targets,['pk'=>$pk,'state'=>'published']);
}

function p_cards($rows,$uid) {
    if(!$rows)return [];$hideForViewer=p_wellbeing($uid)['hide_counts'];$ids=array_column($rows,'id');$ph=implode(',',array_fill(0,count($ids),'?'));$media=$poll=$react=$save=$votes=$music=$quote=$remix=$collabs=$collabState=$previews=$likers=$seenByViewer=[];
    $viewer=(int)$uid;$noteGate='p.sensitive=0 AND '.p_vis($viewer);$tagGate="t.act=1 AND (t.priv=0 OR t.id=$viewer) AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=$viewer AND b.blocked=t.id) OR (b.blocker=t.id AND b.blocked=$viewer) OR (b.blocker=p.user_id AND b.blocked=t.id) OR (b.blocker=t.id AND b.blocked=p.user_id))";
    foreach(q("SELECT m.post_id,m.pos,m.kind,m.w,m.h,m.alt,CASE WHEN m.kind=1 AND p.sensitive=0 AND ".p_vis($uid)." THEN LEFT(SHA2(m.fullfile,256),24) ELSE NULL END cover_rev,CASE WHEN $noteGate THEN n.caption ELSE NULL END media_caption,CASE WHEN $noteGate THEN (SELECT GROUP_CONCAT(CONCAT(t.username,':',COALESCE(td.x,5000),':',COALESCE(td.y,5000)) ORDER BY t.username SEPARATOR ',') FROM mv_post_media_tags mt JOIN users t ON t.id=mt.user_id LEFT JOIN mv_post_media_tag_details td ON td.media_id=mt.media_id AND td.user_id=mt.user_id WHERE mt.media_id=m.id AND COALESCE(td.status,1)=1 AND $tagGate) ELSE NULL END tag_names,CASE WHEN p.sensitive=0 AND ".p_vis($uid)." THEN l.preview ELSE NULL END lqip FROM mv_post_media m JOIN mv_posts p ON p.id=m.post_id JOIN users a ON a.id=p.user_id LEFT JOIN mv_post_lqip l ON l.file=m.thumb LEFT JOIN mv_post_media_notes n ON n.media_id=m.id WHERE m.post_id IN ($ph) ORDER BY m.post_id,m.pos",$ids)->fetchAll() as $m){$id=$m['post_id'];unset($m['post_id']);$m['tags']=[];$m['tag_points']=[];foreach($m['tag_names']!==null?explode(',',$m['tag_names']):[] as $tag){[$name,$x,$y]=explode(':',$tag);$m['tags'][]=$name;$m['tag_points'][$name]=['x'=>(int)$x,'y'=>(int)$y];}unset($m['tag_names']);$media[$id][]=$m;}
    foreach(q("SELECT post_id,pos,label,ends,votes FROM mv_post_options WHERE post_id IN ($ph) ORDER BY post_id,pos",$ids)->fetchAll() as $m){$id=$m['post_id'];unset($m['post_id']);$poll[$id][]=$m;}
    // All one-to-one viewer metadata in a single bounded query, without joining
    // one-to-many media/poll rows. Keep authenticated viewer predicates.
    $u=(int)$uid;
    // Only one currently visible, plain-text root comment; no voice/GIF preview.
    // One followed liker for active public posts only, never hidden counts.
    $previewGate=p_comment_visible('cx',$u);
    $vis=p_vis($u);
    $meta="SELECT p.id post_id,r.emoji,s.post_id saved,v.pos vote,EXISTS(SELECT 1 FROM mv_post_views pv WHERE pv.post_id=p.id AND pv.user_id=$u) seen_by_viewer,m.enabled remix,mu.track,mu.start_sec,preview.id preview_id,preview.body preview_body,pcu.username preview_username,pcu.avatar preview_avatar,pcu.name preview_name,lu.username liker_username,lu.name liker_name,lu.avatar liker_avatar
      FROM mv_posts p JOIN users a ON a.id=p.user_id
      LEFT JOIN mv_post_reacts r ON r.post_id=p.id AND r.user_id=? LEFT JOIN mv_post_saves s ON s.post_id=p.id AND s.user_id=? LEFT JOIN mv_post_votes v ON v.post_id=p.id AND v.user_id=? LEFT JOIN mv_post_remix_prefs m ON m.post_id=p.id LEFT JOIN mv_post_music mu ON mu.post_id=p.id
      LEFT JOIN mv_post_comments preview ON preview.id=(SELECT cx.id FROM mv_post_comments cx WHERE cx.post_id=p.id AND cx.parent_id IS NULL AND cx.body NOT LIKE '[[%' AND NOT EXISTS(SELECT 1 FROM mv_post_voice vx WHERE vx.comment_id=cx.id) AND $previewGate ORDER BY cx.id DESC LIMIT 1) AND p.sensitive=0 AND $vis
      LEFT JOIN users pcu ON pcu.id=preview.user_id
      LEFT JOIN users lu ON lu.id=(SELECT lr.user_id FROM mv_post_reacts lr JOIN users live_liker ON live_liker.id=lr.user_id WHERE lr.post_id=p.id AND lr.user_id<>$u AND (EXISTS(SELECT 1 FROM follows lf WHERE lf.followee_id=lr.user_id AND lf.follower_id=$u AND lf.status=1) OR (live_liker.priv=0 AND EXISTS(SELECT 1 FROM follows lf WHERE lf.follower_id=lr.user_id AND lf.followee_id=$u AND lf.status=1)))
        AND NOT EXISTS(SELECT 1 FROM blocks lb WHERE (lb.blocker=$u AND lb.blocked=lr.user_id) OR (lb.blocked=$u AND lb.blocker=lr.user_id) OR (lb.blocker=p.user_id AND lb.blocked=lr.user_id) OR (lb.blocked=p.user_id AND lb.blocker=lr.user_id))
        AND NOT EXISTS(SELECT 1 FROM mv_post_collabs lc JOIN users cu ON cu.id=lc.user_id WHERE lc.post_id=p.id AND lc.status=1 AND EXISTS(SELECT 1 FROM blocks cb WHERE (cb.blocker=lr.user_id AND cb.blocked=cu.id) OR (cb.blocked=lr.user_id AND cb.blocker=cu.id)))
        ORDER BY EXISTS(SELECT 1 FROM follows pref WHERE pref.followee_id=lr.user_id AND pref.follower_id=$u AND pref.status=1) DESC,lr.user_id LIMIT 1) AND p.audience=0 AND a.priv=0 AND p.sensitive=0 AND p.hide_likes=0 AND $vis
      WHERE p.id IN ($ph)";
    foreach(q($meta,array_merge([$uid,$uid,$uid],$ids))->fetchAll() as $r){
      if($r['preview_id']!==null&&$r['preview_username']!==null)$previews[$r['post_id']]=['id'=>(string)$r['preview_id'],'username'=>$r['preview_username'],'avatar'=>$r['preview_avatar'],'name'=>$r['preview_name'],'body'=>mb_substr($r['preview_body'],0,120)];
      if(!$hideForViewer&&$r['liker_username']!==null)$likers[$r['post_id']]=['username'=>$r['liker_username'],'name'=>$r['liker_name'],'avatar'=>$r['liker_avatar']];
      $id=$r['post_id'];if($r['emoji']!==null)$react[$id]=(int)$r['emoji'];if($r['saved']!==null)$save[$id]=true;if($r['vote']!==null)$votes[$id]=(int)$r['vote'];$remix[$id]=(bool)$r['remix'];$seenByViewer[$id]=(bool)$r['seen_by_viewer'];
      if($r['track']!==null){$library=$library??p_music_library();if(isset($library[$r['track']]))$music[$id]=$library[$r['track']]+['start'=>(int)$r['start_sec']];}
    }
    foreach(q('SELECT z.post_id,p.pk,a.username FROM mv_post_quotes z JOIN mv_posts p ON p.id=z.source_id JOIN mv_posts quoted ON quoted.id=z.post_id JOIN users a ON a.id=p.user_id JOIN mv_post_remix_prefs m ON m.post_id=p.id AND m.enabled=1 WHERE z.post_id IN ('.$ph.') AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=p.user_id AND b.blocked=quoted.user_id) OR (b.blocker=quoted.user_id AND b.blocked=p.user_id)) AND a.priv=0 AND p.audience=0 AND p.sensitive=0 AND '.p_vis($uid),$ids)->fetchAll() as $m){$quote[$m['post_id']]=['pk'=>$m['pk'],'username'=>$m['username']];}
    foreach(q('SELECT c.post_id,cu.username FROM mv_post_collabs c JOIN mv_posts p ON p.id=c.post_id JOIN users a ON a.id=p.user_id JOIN users cu ON cu.id=c.user_id WHERE c.post_id IN ('.$ph.') AND '.p_collab_active().' AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=? AND b.blocked=cu.id) OR (b.blocker=cu.id AND b.blocked=?)) ORDER BY c.created',array_merge($ids,[$uid,$uid]))->fetchAll() as $m)$collabs[$m['post_id']][]=$m['username'];
    foreach(q('SELECT c.post_id,c.status FROM mv_post_collabs c JOIN mv_posts p ON p.id=c.post_id JOIN users a ON a.id=p.user_id JOIN users cu ON cu.id=c.user_id WHERE c.post_id IN ('.$ph.') AND c.user_id=? AND '.p_collab_eligible(),array_merge($ids,[$uid]))->fetchAll() as $m)$collabState[$m['post_id']]=(int)$m['status'];
    $audioMeta=p_audio_metadata(array_values(array_filter($rows,fn($r)=>count($media[$r['id']]??[])===1&&(int)($media[$r['id']][0]['kind']??0)===1)),$uid);foreach($rows as &$r){$id=$r['id'];if(isset($audioMeta[$id]))$r['reel_audio']=$audioMeta[$id];$r['collabs']=$collabs[$id]??[];$r['collab_state']=$collabState[$id]??null;$r['quote']=$quote[$id]??null;$r['allow_remix']=($remix[$id]??false);$r['can_quote']=$r['allow_remix']&&!(int)$r['is_quote']&&!(int)$r['author_private']&&(int)$r['audience']===0&&!(int)$r['sensitive']&&!(int)$r['archived']&&!$r['deleted_at']&&(int)$r['publish_at']<=time()&&($r['expires']===null||(int)$r['expires']>time());unset($r['is_quote'],$r['author_private']);$r['music']=$music[$id]??null;$r['mine']=(int)$r['user_id']==$uid;$r['media']=$media[$id]??[];$r['poll']=$poll[$id]??[];$r['reaction']=$react[$id]??0;$r['saved']=$save[$id]??false;$r['seen']=$seenByViewer[$id]??false;$r['vote']=$votes[$id]??null;$r['comment_preview']=$previews[$id]??null;$r['liker_profile']=$likers[$id]??null;$r['followed_liker']=$r['liker_profile']['username']??null;
      if(($r['hide_likes']||$hideForViewer)&&!$r['mine']){$r['like_c']=null;$r['followed_liker']=null;$r['liker_profile']=null;}
      if(!$r['mine'])unset($r['save_c'],$r['view_c']);unset($r['id'],$r['user_id']);}unset($r);return $rows;
}
function p_select() { return 'p.id,p.pk,p.user_id,p.caption,p.audience,p.comments_mode,p.hide_likes,p.sensitive,p.vibe,p.place,p.publish_at,p.expires,p.edited_at,p.archived,p.deleted_at,p.pinned_at,p.like_c,p.cmt_c,p.save_c,p.share_c,p.view_c,a.username,a.name,a.avatar,a.priv author_private,EXISTS(SELECT 1 FROM mv_post_quotes z WHERE z.post_id=p.id) is_quote'; }

function p_discover_where($uid) {
 $u=(int)$uid;
 return p_vis($u)." AND a.priv=0 AND p.audience=0 AND p.sensitive=0 AND p.user_id<>$u
 AND NOT EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=$u AND f.followee_id=p.user_id AND f.status=1)
 AND NOT EXISTS(SELECT 1 FROM mv_post_collabs c JOIN users cu ON cu.id=c.user_id WHERE c.post_id=p.id AND ".p_collab_active()." AND (cu.id=$u OR EXISTS(SELECT 1 FROM follows cf WHERE cf.follower_id=$u AND cf.followee_id=cu.id AND cf.status=1)))
 AND NOT EXISTS(SELECT 1 FROM mv_post_mutes m WHERE m.user_id=$u AND m.peer_id=p.user_id) AND NOT EXISTS(SELECT 1 FROM mv_post_collabs c JOIN users cu ON cu.id=c.user_id WHERE c.post_id=p.id AND ".p_collab_active()." AND EXISTS(SELECT 1 FROM mv_post_mutes cm WHERE cm.user_id=$u AND cm.peer_id=cu.id))
 AND NOT EXISTS(SELECT 1 FROM mv_post_hidden h WHERE h.user_id=$u AND h.post_id=p.id)";
}
// Optional Reel-only tabs; Home/Explore ranking is intentionally unchanged.
function p_reel_tabs_enabled(){return (string)q("SELECT v FROM settings WHERE k='mv_reel_tabs_on'")->fetchColumn()==='1';}
function p_reel_rank_where($uid,$reels){
 if($reels&&p_reel_tabs_enabled())return p_discovery_public_where($uid).' AND p.user_id<>'.(int)$uid.p_reel_control_gate($uid);
 return p_discover_where($uid).($reels?' AND a.act=1'.p_reel_control_gate($uid):'');
}
function p_reel_social_where($uid,$feed){
 $u=(int)$uid;
 if(!in_array($feed,['following','friends'],true))err('Invalid Reel feed');
 $where=p_discovery_public_where($u).p_reel_filter().p_reel_control_gate($u)." AND p.user_id<>$u AND EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=$u AND f.followee_id=p.user_id AND f.status=1)";
 if($feed==='friends')$where.=" AND EXISTS(SELECT 1 FROM follows rf WHERE rf.follower_id=p.user_id AND rf.followee_id=$u AND rf.status=1)";
 return $where;
}
function p_reel_social_page($uid){
 if(!p_reel_tabs_enabled())err('Reel feeds unavailable',503);
 $feed=$_GET['feed']??null;$where=p_reel_social_where($uid,$feed);
 $raw=$_GET['cursor']??'';
 if(!is_string($raw)||strlen($raw)>42)err('Invalid Reel feed cursor');
 if($raw!==''){
  if(!preg_match('/^(following|friends):([0-9]{1,10}):([A-Za-z0-9]{11})$/D',$raw,$m)||$m[1]!==$feed)err('Invalid Reel feed cursor');
  $raw=$m[2].':'.$m[3];
 }
 [$t,$id]=p_cursor($raw);
 $rows=q('SELECT '.p_select().' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE '.$where.' AND (p.publish_at<? OR (p.publish_at=? AND p.id<?)) ORDER BY p.publish_at DESC,p.id DESC LIMIT 9',[$t,$t,$id])->fetchAll();
 $more=count($rows)>8;if($more)array_pop($rows);$last=end($rows);
 return ['items'=>p_reel_cards($rows,$uid),'cursor'=>$more?$feed.':'.$last['publish_at'].':'.$last['pk']:null,'feed'=>$feed,'generation'=>p_reel_epoch($uid),'now'=>time()];
}
function p_reels_enabled(){return p_enabled()&&(string)q("SELECT v FROM settings WHERE k='mv_reels_enabled'")->fetchColumn()==='1';}
function p_reel_filter(){return ' AND EXISTS(SELECT 1 FROM mv_post_media rm WHERE rm.post_id=p.id AND rm.pos=0 AND rm.kind=1) AND NOT EXISTS(SELECT 1 FROM mv_post_media rm2 WHERE rm2.post_id=p.id AND rm2.pos<>0)';}

// Stable original-audio identity is the source post's public key, never its storage path.
// No reuse/extraction endpoint in Phase 6.1; future reuse must recheck this gate.
function p_audio_preference($value){
 if(!is_bool($value)&&!in_array($value,[0,1],true))err('Invalid audio reuse preference');
 return (int)$value;
}
function p_audio_store($id,$in,$create=false){
 if(!$create&&!array_key_exists('allow_audio_reuse',$in))return;
 $row=q('SELECT m.file FROM mv_posts p JOIN mv_post_media m ON m.post_id=p.id AND m.pos=0 WHERE p.id=?'.p_reel_filter(),[$id])->fetch();
 if(!$row){if(array_key_exists('allow_audio_reuse',$in))err('Audio reuse applies only to single-video posts');return;}
 $enabled=array_key_exists('allow_audio_reuse',$in)?p_audio_preference($in['allow_audio_reuse']):1;
 $duration=null;if($create){$path=p_path($row['file']);if(is_file($path)&&filesize($path)<=24000000){$seconds=p_mp4_duration($path);if(is_finite($seconds)&&$seconds>=.25&&$seconds<=120)$duration=(int)round($seconds*1000);}}
 q('INSERT INTO mv_post_audio(post_id,reuse_enabled,duration_ms,created) VALUES(?,?,?,UNIX_TIMESTAMP()) ON DUPLICATE KEY UPDATE reuse_enabled=VALUES(reuse_enabled)',[$id,$enabled,$duration]);
}
// Reuse references are server checked; derived tracks cannot be re-exported as a new original.
function p_audio_key($raw){
 if(!is_string($raw)||!preg_match('/^(?:original:[A-Za-z0-9]{11}|catalogue:l:[A-Za-z0-9_-][A-Za-z0-9_.-]{0,55}\.(?:mp3|m4a|aac|ogg|wav))$/Di',$raw))err('Audio unavailable',404);
 return $raw;
}
function p_audio_original($pk,$uid,$reuse=false,$lock=false,$optional=false){
 if(!is_string($pk)||!preg_match('/^[A-Za-z0-9]{11}$/D',$pk))err('Audio unavailable',404);
 $r=q('SELECT p.id,p.pk,p.user_id,a.username,m.file,COALESCE(au.reuse_enabled,1) reuse_enabled,COALESCE(au.duration_ms,rm.duration_ms) duration_ms FROM mv_posts p JOIN users a ON a.id=p.user_id JOIN mv_post_media m ON m.post_id=p.id AND m.pos=0 LEFT JOIN mv_post_audio au ON au.post_id=p.id LEFT JOIN mv_post_reel_meta rm ON rm.post_id=p.id WHERE p.pk=? AND '.p_discovery_public_where($uid).p_reel_filter().' AND NOT EXISTS(SELECT 1 FROM mv_post_audio_uses x WHERE x.post_id=p.id) AND NOT EXISTS(SELECT 1 FROM mv_post_music mu WHERE mu.post_id=p.id)'.($reuse?' AND COALESCE(au.reuse_enabled,1)=1':'').($lock?' FOR UPDATE':''),[$pk])->fetch();
 if(!$r){if($optional)return null;err('Audio unavailable',404);}return $r;
}
function p_audio_attach($id,$in,$uid){
 if(!array_key_exists('audio_source',$in))return;
 if(!p_reels_enabled()||!q('SELECT 1 FROM mv_posts p WHERE p.id=?'.p_reel_filter(),[$id])->fetchColumn()||!empty($in['music']))err('Original audio requires one Reel and no catalogue track');
 $source=p_audio_original($in['audio_source'],$uid,true,true);
 $at=$in['audio_start_ms']??0;if(!is_int($at)||$at<0||$at>=60000||($source['duration_ms']!==null&&$at>=(int)$source['duration_ms']))err('Invalid audio start');
 q('INSERT INTO mv_post_audio_uses(post_id,source_id,start_ms) VALUES(?,?,?)',[$id,$source['id'],$at]);
}
function p_audio_metadata($rows,$uid){
 if(!$rows)return [];$ids=array_column($rows,'id');if(count($ids)>100)return [];$ph=implode(',',array_fill(0,count($ids),'?'));$u=(int)$uid;$eligible=p_discovery_public_where($u);
 $items=q("SELECT p.id,p.pk,p.user_id,a.username,COALESCE(au.reuse_enabled,1) reuse_enabled,COALESCE(au.duration_ms,rm.duration_ms) duration_ms,mu.track,x.post_id derived,x.source_id,CASE WHEN $eligible THEN 1 ELSE 0 END public_now FROM mv_posts p JOIN users a ON a.id=p.user_id LEFT JOIN mv_post_audio au ON au.post_id=p.id LEFT JOIN mv_post_reel_meta rm ON rm.post_id=p.id LEFT JOIN mv_post_music mu ON mu.post_id=p.id LEFT JOIN mv_post_audio_uses x ON x.post_id=p.id WHERE p.id IN ($ph) AND (p.user_id=$u OR ($eligible))".p_reel_filter(),$ids)->fetchAll();
 $sources=[];$originalIds=[];$library=p_music_library();$tracks=[];
 foreach($items as $r){if($r['derived']!==null&&$r['source_id']!==null)$sources[$r['source_id']]=true;elseif($r['derived']===null&&$r['track']===null&&$r['public_now'])$originalIds[$r['id']]=true;if($r['public_now']&&isset($library[$r['track']??'']))$tracks[$r['track']]=true;}
 $orig=[];if($sources){$keys=array_keys($sources);$sp=implode(',',array_fill(0,count($keys),'?'));foreach(q("SELECT p.id,p.pk,a.username,COALESCE(au.reuse_enabled,1) reuse_enabled,COALESCE(au.duration_ms,rm.duration_ms) duration_ms FROM mv_posts p JOIN users a ON a.id=p.user_id LEFT JOIN mv_post_audio au ON au.post_id=p.id LEFT JOIN mv_post_reel_meta rm ON rm.post_id=p.id WHERE p.id IN ($sp) AND $eligible".p_reel_filter().' AND NOT EXISTS(SELECT 1 FROM mv_post_music mu WHERE mu.post_id=p.id) AND NOT EXISTS(SELECT 1 FROM mv_post_audio_uses x WHERE x.post_id=p.id)',$keys)->fetchAll() as $r){$orig[$r['id']]=$r;$originalIds[$r['id']]=true;}}
 $uses=[];if($originalIds){$keys=array_keys($originalIds);$sp=implode(',',array_fill(0,count($keys),'?'));$uses=array_column(q("SELECT x.source_id,COUNT(*) uses_count FROM mv_post_audio_uses x JOIN mv_posts p ON p.id=x.post_id JOIN users a ON a.id=p.user_id WHERE x.source_id IN ($sp) AND $eligible".p_reel_filter().' GROUP BY x.source_id',$keys)->fetchAll(),'uses_count','source_id');}
 $counts=[];if($tracks){$args=array_keys($tracks);$tp=implode(',',array_fill(0,count($args),'?'));$counts=array_column(q("SELECT mu.track,COUNT(*) uses_count FROM mv_post_music mu JOIN mv_posts p ON p.id=mu.post_id JOIN users a ON a.id=p.user_id WHERE mu.track IN ($tp) AND $eligible".p_reel_filter().' GROUP BY mu.track',$args)->fetchAll(),'uses_count','track');}
 $out=[];foreach($items as $r){$public=(bool)$r['public_now'];$track=$library[$r['track']??'']??null;
  if($r['derived']!==null){$source=$orig[$r['source_id']]??null;$meta=$source&&$public?['id'=>'original:'.$source['pk'],'kind'=>'original','title'=>'Original audio - @'.$source['username'],'creator'=>$source['username'],'duration_ms'=>$source['duration_ms']===null?null:(int)$source['duration_ms'],'uses_count'=>1+(int)($uses[$source['id']]??0),'can_reuse'=>(bool)$source['reuse_enabled']]:['id'=>null,'kind'=>'unavailable','title'=>'Audio unavailable','uses_count'=>0,'can_reuse'=>false];}
  elseif($r['track']!==null&&!$track)$meta=['id'=>null,'kind'=>'unavailable','title'=>'Audio unavailable','uses_count'=>0,'can_reuse'=>false];
  else $meta=['id'=>$track?'catalogue:'.$track['id']:'original:'.$r['pk'],'kind'=>$track?'catalogue':'original','title'=>$track?$track['title']:'Original audio - @'.$r['username'],'creator'=>$track?$track['artist']:$r['username'],'attribution'=>$track['attribution']??null,'duration_ms'=>$r['duration_ms']===null?null:(int)$r['duration_ms'],'uses_count'=>$public?($track?(int)($counts[$track['id']]??0):1+(int)($uses[$r['id']]??0)):0,'can_reuse'=>$public&&($track||(bool)$r['reuse_enabled'])];
  if((int)$r['user_id']===$u)$meta['allow_audio_reuse']=(bool)$r['reuse_enabled'];$out[$r['id']]=$meta;
 }return $out;
}
function p_audio_page_meta($key,$uid,$optional=false){
 $key=p_audio_key($key);$where=p_discovery_public_where($uid).p_reel_filter();
 if(str_starts_with($key,'original:')){$source=p_audio_original(substr($key,9),$uid,false,false,$optional);if(!$source)return null;$clause='(p.id=? OR EXISTS(SELECT 1 FROM mv_post_audio_uses x WHERE x.post_id=p.id AND x.source_id=?))';$args=[$source['id'],$source['id']];$meta=['id'=>$key,'kind'=>'original','title'=>'Original audio - @'.$source['username'],'creator'=>$source['username'],'duration_ms'=>$source['duration_ms']===null?null:(int)$source['duration_ms'],'can_reuse'=>(bool)$source['reuse_enabled']];}
 else{$track=substr($key,10);$entry=p_music_library()[$track]??null;if(!$entry){if($optional)return null;err('Audio unavailable',404);}$clause='EXISTS(SELECT 1 FROM mv_post_music mu WHERE mu.post_id=p.id AND mu.track=?)';$args=[$track];$meta=['id'=>$key,'kind'=>'catalogue','title'=>$entry['title'],'creator'=>$entry['artist'],'attribution'=>$entry['attribution'],'duration_ms'=>null,'can_reuse'=>true];}
 $meta['uses_count']=(int)q("SELECT COUNT(*) FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE $where AND $clause",$args)->fetchColumn();
 $meta['saved']=(bool)q('SELECT 1 FROM mv_post_audio_saves WHERE user_id=? AND audio_key=?',[$uid,$key])->fetchColumn();
 return [$meta,$where.' AND '.$clause,$args];
}
function p_audio_action($a,$in,$uid){
 global $db;if(!p_reels_enabled())err('Reels unavailable',503);rl('reelaudio:'.$uid,60,60);
 if($a==='p_audio_catalogue')p_audio_catalogue($uid);
 if($a==='p_audio_saved'){$rows=q('SELECT audio_key FROM mv_post_audio_saves WHERE user_id=? ORDER BY created DESC,audio_key LIMIT 50',[$uid])->fetchAll(PDO::FETCH_COLUMN);$items=[];foreach($rows as $key){$result=p_audio_page_meta($key,$uid,true);if($result)$items[]=$result[0];}out(['items'=>$items]);}
 if($a==='p_audio_source'){$key=p_audio_key($_GET['id']??'');if(!str_starts_with($key,'original:'))err('Audio unavailable',404);p_media_account($uid);if(!isset($_GET['account']))err('Audio unavailable',404);$r=p_audio_original(substr($key,9),$uid,true);$path=p_path($r['file']);$f=@fopen($path,'rb');if(!$f)err('Audio unavailable',404);$stat=fstat($f);$len=$stat['size']??0;if($len<1||$len>24000000||($stat['mode']&0170000)!==0100000){fclose($f);err('Audio source exceeds browser limit',413);}header('Content-Type: video/mp4');header('Cache-Control: private, no-store');header('X-Content-Type-Options: nosniff');header('Content-Length: '.$len);p_media_stream_bytes($f,0,$len);fclose($f);exit;}
 $key=p_audio_key($a==='p_audio_save'?($in['id']??''):($_GET['id']??''));
 if($a==='p_audio_save'){$on=p_audio_preference($in['on']??null);$db->beginTransaction();mv_lock_accounts($uid);if($on){p_audio_page_meta($key,$uid);q("DELETE s FROM mv_post_audio_saves s LEFT JOIN mv_posts p ON p.pk=SUBSTRING(s.audio_key,10) WHERE s.user_id=? AND s.audio_key LIKE 'original:%' AND p.id IS NULL",[$uid]);if((int)q('SELECT COUNT(*) FROM mv_post_audio_saves WHERE user_id=?',[$uid])->fetchColumn()>=50&&!q('SELECT 1 FROM mv_post_audio_saves WHERE user_id=? AND audio_key=?',[$uid,$key])->fetchColumn())err('Saved audio limit reached',429);q('INSERT IGNORE INTO mv_post_audio_saves VALUES(?,?,UNIX_TIMESTAMP())',[$uid,$key]);}else q('DELETE FROM mv_post_audio_saves WHERE user_id=? AND audio_key=?',[$uid,$key]);$db->commit();out(['saved'=>(bool)$on]);}
 [$meta,$where,$args]=p_audio_page_meta($key,$uid);$before=isset($_GET['before'])?p_comment_id($_GET['before']):null;if($before!==null){$where.=' AND p.id<?';$args[]=$before;}
 $rows=q('SELECT '.p_select().' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE '.$where.' ORDER BY p.id DESC LIMIT 13',$args)->fetchAll();$more=count($rows)>12;$rows=array_slice($rows,0,12);$next=$more?(string)$rows[count($rows)-1]['id']:null;out(['audio'=>$meta,'items'=>p_cards($rows,$uid),'before'=>$next]);
}
function p_reel_epoch($uid){return (int)q('SELECT generation FROM mv_post_reel_epochs WHERE user_id=?',[$uid])->fetchColumn();}
function p_reel_unseen($uid,$generation){
 return " AND NOT EXISTS(SELECT 1 FROM mv_post_reel_watches rw WHERE rw.user_id=".(int)$uid." AND rw.generation=".(int)$generation." AND rw.post_id=p.id AND rw.watch_ms>=1000 AND rw.created>=UNIX_TIMESTAMP()-2592000)".(p_reel_diversity_enabled()?p_reel_seen_gate($uid,$generation):"");
}
// Aggregate-only, opt-in QoE. No viewer, post, session or device identifiers
// are persisted. Client observations are diagnostic estimates, not analytics truth.
function p_reel_qoe_enabled(){return (string)q("SELECT v FROM settings WHERE k='mv_reel_qoe_enabled'")->fetchColumn()==='1';}
function p_reel_qoe_rows($rows){
 if(!is_array($rows)||!array_is_list($rows)||count($rows)<1||count($rows)>12)err('Invalid QoE batch');
 $out=[];
 foreach($rows as $r){
  if(!is_array($r)||count($r)!==9||!in_array($r['quality']??null,['low','medium','original'],true)||!in_array($r['network']??null,['slow','normal','fast','unknown'],true))err('Invalid QoE dimensions');
  foreach(['plays'=>20,'first_frames'=>20,'ttff_ms'=>600000,'stalls'=>400,'stall_ms'=>12000000,'frames'=>1440000,'dropped'=>1440000] as $k=>$max)if(!is_int($r[$k]??null)||$r[$k]<0||$r[$k]>$max)err('Invalid QoE metric');
  if($r['plays']<1||$r['first_frames']>$r['plays']||$r['ttff_ms']>$r['first_frames']*30000||$r['stalls']>$r['plays']*20||$r['stall_ms']>$r['plays']*600000||$r['frames']>$r['plays']*72000||$r['dropped']>$r['frames'])err('Inconsistent QoE metrics');
  $key=$r['quality'].':'.$r['network'];if(isset($out[$key]))err('Duplicate QoE bucket');$out[$key]=$r;
 }
 ksort($out,SORT_STRING);return array_values($out);
}
function p_reel_qoe_store($rows){
 $day=intdiv(time(),86400);$values=[];$params=[];
 foreach($rows as $r){$values[]='(?,?,?,?,?,?,?,?,?,?)';array_push($params,$day,$r['quality'],$r['network'],$r['plays'],$r['first_frames'],$r['ttff_ms'],$r['stalls'],$r['stall_ms'],$r['frames'],$r['dropped']);}
 q('INSERT INTO mv_post_reel_qoe(day_no,quality,network,plays,first_frames,ttff_ms,stalls,stall_ms,frames,dropped) VALUES '.implode(',',$values).' ON DUPLICATE KEY UPDATE plays=plays+VALUES(plays),first_frames=first_frames+VALUES(first_frames),ttff_ms=ttff_ms+VALUES(ttff_ms),stalls=stalls+VALUES(stalls),stall_ms=stall_ms+VALUES(stall_ms),frames=frames+VALUES(frames),dropped=dropped+VALUES(dropped)',$params);
}
function p_reel_qoe_action($in,$uid){
 if(!p_reels_enabled()||!p_reel_qoe_enabled())err('QoE unavailable',503);
 rl('reelqoe:'.$uid,12,60);rl('reelqoeday:'.$uid,240,86400);
 $rows=p_reel_qoe_rows($in['rows']??null);p_reel_qoe_store($rows);out(['ok'=>1]);
}
// V20: bounded, account-scoped client observations. Never treat them as verified transactions.
function p_reel_events_enabled(){return (string)q("SELECT v FROM settings WHERE k='mv_reel_events_on'")->fetchColumn()==='1';}
// Phase 3.4: opt-in cumulative quality counters; no viewer identifiers in aggregates.
// Watch checkpoints follow the existing watch row lifecycle. All writers run inside
// the originating transaction so retries cannot credit a sample or mutation twice.
function p_reel_stats_enabled(){return p_reel_events_enabled()&&(string)q("SELECT v FROM settings WHERE k='mv_reel_stats_on'")->fetchColumn()==='1';}
function p_reel_stats_add($id,$delta){
 $allowed=['impressions','plays','watch_ms','watch_ratio_ppm','completed','replay_sessions','replays','likes','unlikes','comments','shares','saves','fast_skips','negative_events'];
 $cols=[];$values=[];$updates=[];
 foreach($delta as $col=>$n){if(!in_array($col,$allowed,true)||!is_int($n)||$n<0)throw new LogicException('Invalid Reel stats delta');if(!$n)continue;$cols[]=$col;$values[]=$n;$updates[]="$col=$col+VALUES($col)";}
 if(!$cols)return;
 $ph=implode(',',array_fill(0,count($cols),'?'));
 q('INSERT INTO mv_post_reel_stats(post_id,'.implode(',',$cols).',updated) VALUES(?,'.$ph.',UNIX_TIMESTAMP()) ON DUPLICATE KEY UPDATE '.implode(',',$updates).',updated=UNIX_TIMESTAMP()',array_merge([$id],$values));
}
function p_reel_stats_event($id,$type,$enabled=null){
 static $map=['impression'=>'impressions','like'=>'likes','unlike'=>'unlikes','comment'=>'comments','share'=>'shares','save'=>'saves','fast_skip'=>'fast_skips','hide'=>'negative_events','not_interested'=>'negative_events','report'=>'negative_events'];
 if(isset($map[$type])&&($enabled??p_reel_stats_enabled()))p_reel_stats_add($id,[$map[$type]=>1]);
}
function p_reel_watch_features($ms,$duration){
 if($duration<250||$duration>120000||$ms<250)return ['plays'=>0,'watch_ms'=>0,'watch_ratio_ppm'=>0,'completed'=>0,'replay_sessions'=>0,'replays'=>0];
 $ms=min($ms,$duration*5,600000);$replays=max(0,intdiv($ms,$duration)-1);
 return ['plays'=>1,'watch_ms'=>$ms,'watch_ratio_ppm'=>(int)round(min(1,$ms/$duration)*1000000),'completed'=>(int)($ms*100>=$duration*95),'replay_sessions'=>(int)($replays>0),'replays'=>$replays];
}
function p_reel_stats_credit_watch($session,$id,$duration,$ms){
 if($ms<250||!p_reel_stats_enabled())return;
 $credited=q('SELECT credited_ms FROM mv_post_reel_stat_watches WHERE session_key=? FOR UPDATE',[$session])->fetchColumn();
 $old=$credited===false?0:(int)$credited;if($ms<=$old)return;
 $before=p_reel_watch_features($old,$duration);$after=p_reel_watch_features($ms,$duration);$delta=[];
 foreach($after as $k=>$n)$delta[$k]=$n-$before[$k];
 p_reel_stats_add($id,$delta);
 q('INSERT INTO mv_post_reel_stat_watches(session_key,credited_ms) VALUES(?,?) ON DUPLICATE KEY UPDATE credited_ms=VALUES(credited_ms)',[$session,$ms]);
}
// Beta-prior style smoothing for bounded rates, including cold starts.
// Event counts per impression are clipped proxies, not unique viewer probabilities.
function p_reel_smoothed_rate($n,$d,$prior,$strength=20){
 $d=max(0,(float)$d);$n=max(0,min($d,(float)$n));
 return ($n+$prior*$strength)/($d+$strength);
}
function p_reel_stats_features($row){
 $plays=(int)($row['plays']??0);$impressions=(int)($row['impressions']??0);
 $f=['plays'=>$plays,'impressions'=>$impressions,'avg_watch_ratio'=>p_reel_smoothed_rate(($row['watch_ratio_ppm']??0)/1000000,$plays,.4),'completion_rate'=>p_reel_smoothed_rate($row['completed']??0,$plays,.25),'replay_rate'=>p_reel_smoothed_rate($row['replay_sessions']??0,$plays,.05)];
 foreach(['likes'=>'like_rate','comments'=>'comment_rate','shares'=>'share_rate','saves'=>'save_rate','fast_skips'=>'fast_skip_rate','negative_events'=>'negative_rate'] as $col=>$key)$f[$key]=p_reel_smoothed_rate($row[$col]??0,$impressions,$col==='fast_skips'?.2:($col==='likes'?.05:.01));
 return $f;
}
// Internal ranker input only: one bounded primary-key lookup, never raw-event aggregation.
function p_reel_stats_batch($ids){
 $ids=array_values(array_unique($ids));if(count($ids)>1000)throw new LogicException('Reel stats batch too large');
 if(!$ids||!p_reel_stats_enabled())return [];
 $ph=implode(',',array_fill(0,count($ids),'?'));
 $rows=array_column(q('SELECT * FROM mv_post_reel_stats WHERE post_id IN ('.$ph.')',$ids)->fetchAll(),null,'post_id');
 $out=[];foreach($ids as $id)$out[$id]=p_reel_stats_features($rows[$id]??[]);return $out;
}

function p_reel_event_rows($in){
 $generation=$in['generation']??null;if(!is_int($generation)||$generation<0||$generation>4294967295)err('Invalid event generation');
 p_key($in['session']??'');$rows=$in['rows']??null;
 if(!is_array($rows)||!array_is_list($rows)||count($rows)<1||count($rows)>20)err('Invalid Reel event batch');
 $types=['impression','view_start','comment_open','share_open','profile_open','audio_open','fast_skip','mute','unmute'];
 $seen=[];
 foreach($rows as $r){
  if(!is_array($r)||count($r)!==(array_key_exists('rank_token',$r)?5:4)||!is_string($r['pk']??null)||!preg_match('/^[A-Za-z0-9]{11}$/D',$r['pk'])||!in_array($r['type']??null,$types,true))err('Invalid Reel event');
  if(array_key_exists('rank_token',$r)){if($r['type']!=='impression')err('Unexpected rank token');p_key($r['rank_token']);}
  $key=p_key($r['key']??null);p_key($r['session']??null);if(isset($seen[$key]))err('Duplicate Reel event');$seen[$key]=true;
 }
 return [$generation,$rows];
}
// Adaptive attribution is limited to immutable delivered page boundaries.
function p_reel_delivered_count($ranked){
 $n=count($ranked);if(!empty($ranked[0]['explore_mode'])&&!isset($ranked[0]['pk']))return 0;if(empty($ranked[0]['session_adapt']))return $n;
 $end=0;while($end<$n&&isset($ranked[$end]['page_end'])){$next=(int)$ranked[$end]['page_end'];if($next<=$end||$next>$n)break;$end=$next;}return $end;
}
function p_reel_rank_event_index($ranked,$pk,$generation){
 if(!isset($ranked[0]['ranker_version']))return null;
 $end=p_reel_delivered_count($ranked);
 for($k=0;$k<$end;$k++){if(($ranked[$k]['pk']??null)!==$pk)continue;if(!empty($ranked[$k]['explore_mode'])&&(int)($ranked[$k]['explore_generation']??-1)!==$generation)return null;if(!empty($ranked[$k]['session_adapt'])&&(int)($ranked[$k]['session_generation']??-1)!==$generation)return null;return $k;}return null;
}

function p_reel_events_action($in,$uid){
 global $db;
 if(!p_reels_enabled()||!p_reel_events_enabled())err('Reel events unavailable',503);
 rl('reelevents:'.$uid,60,60);rl('reeleventsday:'.$uid,1000,86400);
 [$generation,$rows]=p_reel_event_rows($in);
 $db->beginTransaction();mv_lock_accounts($uid);if($generation!==p_reel_epoch($uid))err('Refresh Reels',409);
 $keys=array_values(array_unique(array_column($rows,'pk')));$ph=implode(',',array_fill(0,count($keys),'?'));
 $visible=q('SELECT p.id,p.pk,p.user_id FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.pk IN ('.$ph.') AND '.p_discovery_public_where($uid).p_reel_filter(),$keys)->fetchAll();
 $ids=array_column($visible,null,'pk');$accepted=0;$statsEnabled=p_reel_stats_enabled();$rankCache=[];$dirty=[];$opened=[];foreach($rows as $event)if($event['type']==='audio_open'&&isset($ids[$event['pk']]))$opened[]=$ids[$event['pk']]['id'];$openAudio=p_reel_audio_keys($opened,$uid);
 foreach($rows as $r){
  if(!isset($ids[$r['pk']]))continue;
  $row=$ids[$r['pk']];if($r['type']==='audio_open'&&!isset($openAudio[$row['id']]))continue;$value=1;$token=null;$rankIndex=null;
  if($r['type']==='impression'){$value=0;$token=$r['rank_token']??null;if($token!==null){
   if(!array_key_exists($token,$rankCache)){$frozen=q('SELECT ranked FROM mv_post_discovery WHERE token=? AND user_id=? AND created>=UNIX_TIMESTAMP()-1800 FOR UPDATE',[$token,$uid])->fetchColumn();$rankCache[$token]=$frozen?json_decode($frozen,true,512,JSON_THROW_ON_ERROR):[];}
   $rankIndex=p_reel_rank_event_index($rankCache[$token],$r['pk'],$generation);
   if($rankIndex!==null){$entry=$rankCache[$token][$rankIndex];if(!isset($entry['event_session'])||$entry['event_session']===$r['session'])$value=(int)($entry['ranker_version']??0);else $rankIndex=null;}
  }}
  $inserted=q('INSERT INTO mv_post_reel_events(user_id,event_key,post_id,session_key,generation,event_type,value,ts) VALUES(?,?,?,?,?,?,?,UNIX_TIMESTAMP()) ON DUPLICATE KEY UPDATE event_key=event_key',[$uid,$r['key'],$row['id'],$r['session'],$generation,$r['type'],$value])->rowCount();if($inserted===1){if((int)$row['user_id']!==(int)$uid)p_reel_stats_event($row['id'],$r['type'],$statsEnabled);if($rankIndex!==null&&!empty($rankCache[$token][$rankIndex]['session_adapt'])&&!isset($rankCache[$token][$rankIndex]['event_session'])){$rankCache[$token][$rankIndex]['event_session']=$r['session'];$dirty[$token]=true;}}$accepted++;
 }
 foreach($dirty as $token=>$_)q('UPDATE mv_post_discovery SET ranked=? WHERE token=? AND user_id=?',[json_encode($rankCache[$token],JSON_THROW_ON_ERROR),$token,$uid]);
 $db->commit();out(['ok'=>1,'accepted'=>$accepted]);
}

// Capture public Reel mutations at the authoritative transaction boundary.
// A client observation cannot impersonate a committed like/comment/share/report.
function p_reel_follow_event($uid,$target,$in){
 $pk=$in['reel_pk']??null;$session=$in['reel_session']??null;
 if(!is_string($pk)||!preg_match('/^[A-Za-z0-9]{11}$/D',$pk)||!is_string($session)||!preg_match('/^[a-f0-9]{32}$/D',$session)||!p_enabled()||!p_reels_enabled()||!p_reel_events_enabled())return;
 $id=q('SELECT p.id FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.pk=? AND p.user_id=? AND p.user_id<>? AND '.p_discovery_public_where($uid).p_reel_filter(),[$pk,$target,$uid])->fetchColumn();
 if(!$id)return;
 p_reel_mutation_event(['generation'=>p_reel_epoch($uid),'session'=>$session],$uid,$id,'follow_from_reel');
}
function p_reel_mutation_context($uid,$id,$action,$in){
 if(!in_array($action,['p_react','p_save','p_col_item','p_cmt_add','p_share','p_story','p_hide','p_report'],true)||!p_reels_enabled()||!p_reel_events_enabled())return null;
 if(!q('SELECT 1 FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.id=? AND p.user_id<>? AND '.p_discovery_public_where($uid).p_reel_filter(),[$id,$uid])->fetchColumn())return null;
 $session=$in['reel_session']??null;if(!is_string($session)||!preg_match('/^[a-f0-9]{32}$/D',$session))$session=bin2hex(random_bytes(16));
 return ['generation'=>p_reel_epoch($uid),'session'=>$session];
}
function p_reel_mutation_event($ctx,$uid,$id,$type){
 if($ctx===null)return;
 q('INSERT INTO mv_post_reel_events(user_id,event_key,post_id,session_key,generation,event_type,value,ts) VALUES(?,?,?,?,?,?,1,UNIX_TIMESTAMP())',[$uid,bin2hex(random_bytes(16)),$id,$ctx['session'],$ctx['generation'],$type]);
 p_reel_stats_event($id,$type);
}

// Source is a coarse client context hint, not a trusted referrer or a ranking signal.
// Store it once with the accepted watch start, using the existing event schema.
function p_reel_source_codes(){return ['unknown'=>0,'for_you'=>1,'following'=>2,'profile'=>3,'hashtag'=>4,'audio'=>5,'shared_link'=>6,'explore'=>7,'search'=>8];}
function p_reel_source_code($src){
 $codes=p_reel_source_codes();if(!is_string($src)||!array_key_exists($src,$codes))err('Invalid Reel traffic source');return $codes[$src];
}
function p_reel_insights_window(){
 $v=q("SELECT v FROM settings WHERE k='mv_reel_insights_days'")->fetchColumn();
 return is_string($v)&&preg_match('/^(?:[1-9]|[12][0-9]|30)$/D',$v)?(int)$v:30;
}
// Hide the entire partition if any nonempty group is sparse, preventing a
// single hidden cell being reconstructed by subtracting visible counts.
function p_reel_insights_sparse($n){return (int)$n>0&&(int)$n<20;}
function p_reel_insights_partition($rows,$reach){
 if($reach<20)return null;$result=[];
 foreach($rows as $row){if((int)$row['viewers']<20)return null;$result[]=['key'=>(string)$row['bucket'],'viewers'=>(int)$row['viewers'],'plays'=>(int)$row['plays']];}
 return $result;
}
function p_reel_insights_v2($id,$uid){
 $days=p_reel_insights_window();$now=time();$cutoff=$now-$days*86400;
 $where='w.post_id=? AND w.user_id<>? AND w.watch_ms>=250 AND w.duration_ms>=250 AND w.created BETWEEN ? AND ?';
 $args=[$id,$uid,$cutoff,$now];$buckets=[];
 for($i=1;$i<=10;$i++){$buckets[]='COALESCE(SUM(w.watch_ms*10>=w.duration_ms*'.$i.'),0) b'.$i;$buckets[]='COUNT(DISTINCT CASE WHEN w.watch_ms*10>=w.duration_ms*'.$i.' THEN w.user_id END) u'.$i;$buckets[]='COUNT(DISTINCT CASE WHEN w.watch_ms*10<w.duration_ms*'.$i.' THEN w.user_id END) d'.$i;}
 foreach(['r25'=>25,'r50'=>50,'r75'=>75,'completed'=>95] as $metric=>$threshold){$buckets[]='COUNT(DISTINCT CASE WHEN w.watch_ms*100>=w.duration_ms*'.$threshold.' THEN w.user_id END) u_'.$metric;$buckets[]='COUNT(DISTINCT CASE WHEN w.watch_ms*100<w.duration_ms*'.$threshold.' THEN w.user_id END) d_'.$metric;}
 $v=q('SELECT COUNT(*) plays,COUNT(DISTINCT w.user_id) viewers,COALESCE(SUM(w.watch_ms),0) watch_ms,COALESCE(AVG(LEAST(w.watch_ms/w.duration_ms,1)),0) avg_ratio,COALESCE(SUM(w.watch_ms>=w.duration_ms*.25),0) r25,COALESCE(SUM(w.watch_ms>=w.duration_ms*.5),0) r50,COALESCE(SUM(w.watch_ms>=w.duration_ms*.75),0) r75,COALESCE(SUM(w.watch_ms>=w.duration_ms*.95),0) completed,COALESCE(SUM(GREATEST(FLOOR(w.watch_ms/w.duration_ms)-1,0)),0) replays,'.implode(',',$buckets).' FROM mv_post_reel_watches w WHERE '.$where,$args)->fetch();
 $out=[];foreach(['plays','viewers','watch_ms','r25','r50','r75','completed','replays'] as $k)$out[$k]=(int)$v[$k];
 $reach=$out['viewers'];$plays=$out['plays'];$retention=null;
 if($reach>=20){$retention=[];for($i=1;$i<=10;$i++){if(p_reel_insights_sparse($v['u'.$i])||p_reel_insights_sparse($v['d'.$i])){$retention=null;break;}$retention[]=['percent'=>$i*10,'plays'=>(int)$v['b'.$i],'rate'=>$plays?round(100*(int)$v['b'.$i]/$plays,2):0];}}
 // Legacy retention fields are breakdowns too; never expose a sparse cohort through them.
 foreach(['r25'=>25,'r50'=>50,'r75'=>75,'completed'=>95] as $metric=>$threshold){if($reach<20||p_reel_insights_sparse($v['u_'.$metric])||p_reel_insights_sparse($v['d_'.$metric]))$out[$metric]=null;}
 $sources=null;$hours=null;
 if($reach>=20){
  $rows=q("SELECT COALESCE(e.value,0) bucket,COUNT(DISTINCT w.user_id) viewers,COUNT(*) plays FROM mv_post_reel_watches w LEFT JOIN mv_post_reel_events e ON e.user_id=w.user_id AND e.event_key=w.session_key AND e.session_key=w.session_key AND e.post_id=w.post_id AND e.generation=w.generation AND e.event_type='watch_source' WHERE ".$where.' GROUP BY bucket ORDER BY bucket',$args)->fetchAll();
  $sources=p_reel_insights_partition($rows,$reach);if($sources!==null){$names=array_flip(p_reel_source_codes());foreach($sources as &$row)$row['key']=$names[(int)$row['key']]??'unknown';unset($row);}
  $hours=p_reel_insights_partition(q('SELECT MOD(FLOOR(w.created/3600),24) bucket,COUNT(DISTINCT w.user_id) viewers,COUNT(*) plays FROM mv_post_reel_watches w WHERE '.$where.' GROUP BY bucket ORDER BY bucket',$args)->fetchAll(),$reach);
 }
 $engagement=array_fill_keys(['likes','comments','shares','saves','follows'],0);
 $map=['like'=>'likes','comment'=>'comments','share'=>'shares','save'=>'saves','follow_from_reel'=>'follows'];
 foreach(q("SELECT event_type,COUNT(*) n FROM mv_post_reel_events WHERE post_id=? AND user_id<>? AND ts BETWEEN ? AND ? AND event_type IN ('like','comment','share','save','follow_from_reel') GROUP BY event_type",$args)->fetchAll() as $row)$engagement[$map[$row['event_type']]]=(int)$row['n'];
 return $out+['reach'=>$reach,'average_watch_ms'=>$plays?round($out['watch_ms']/$plays,2):0,'average_watch_ratio'=>round((float)$v['avg_ratio'],4),'retention'=>$retention,'traffic_sources'=>$sources,'active_hours_utc'=>$hours,'privacy_min_viewers'=>20,'engagement'=>$engagement,'engagement_tracking'=>p_reel_events_enabled(),'window_days'=>$days,'metric'=>'active_watch_estimate'];
}
function p_reel_watch_actions($a,$in,$uid){
 global $db;
 if(!p_reels_enabled())err('Reels are temporarily unavailable',503);
 if($a==='p_reel_insights'){
  rl('reelinsights:'.$uid,30,60);rl('reelinsightsday:'.$uid,300,86400);$r=p_owner($_GET['pk']??'',$uid);
  if(!q('SELECT 1 FROM mv_posts p WHERE p.id=?'.p_reel_filter(),[$r['id']])->fetchColumn())err('Reel unavailable',404);
  out(mv_db_transaction(function()use($r,$uid){return p_reel_insights_v2($r['id'],$uid);}));
 }
 if($a==='p_reel_reset'){
  rl('reelreset:'.$uid,5,3600);$db->beginTransaction();mv_lock_accounts($uid);
  q('INSERT INTO mv_post_reel_epochs(user_id,generation) VALUES(?,1) ON DUPLICATE KEY UPDATE generation=generation+1',[$uid]);
  q('DELETE FROM mv_post_discovery WHERE user_id=?',[$uid]);if(p_reel_controls_enabled()){$prefs=p_reel_control_read($uid);$prefs['interests']=[];p_reel_control_save($uid,$prefs);}$generation=p_reel_epoch($uid);$db->commit();out(['generation'=>$generation]);
 }
 $key=p_key($in['session']??'');$generation=$in['generation']??null;
 if(!is_int($generation)||$generation<0||$generation>4294967295)err('Invalid recommendation generation');
 if($a==='p_reel_watch_start'){
  rl('reelwatchstart:'.$uid,90,60);rl('reelwatchstartday:'.$uid,1000,86400);p_cleanup();$pk=$in['pk']??'';$src=p_reel_source_code($in['src']??'unknown');
  $db->beginTransaction();mv_lock_accounts($uid);if($generation!==p_reel_epoch($uid))err('Refresh Reels',409);
  $r=p_available($pk,$uid,true);$id=$r['id'];
  $file=q('SELECT m.file FROM mv_posts p JOIN mv_post_media m ON m.post_id=p.id AND m.pos=0 JOIN users a ON a.id=p.user_id WHERE p.id=? AND '.p_discovery_public_where($uid).p_reel_filter(),[$id])->fetchColumn();
  if(!$file)err('Reel unavailable',404);
  $old=q('SELECT post_id,user_id,generation,duration_ms FROM mv_post_reel_watches WHERE session_key=?',[$key])->fetch();
  if($old){if((int)$old['user_id']!==(int)$uid||(string)$old['post_id']!==(string)$id||(int)$old['generation']!==$generation)err('Playback session unavailable',404);$db->commit();out(['duration_ms'=>(int)$old['duration_ms']]);}
  if((int)q('SELECT COUNT(*) FROM mv_post_reel_watches WHERE user_id=? AND post_id=? AND created>=UNIX_TIMESTAMP()-86400',[$uid,$id])->fetchColumn()>=10){$db->rollBack();if(!headers_sent())header('Retry-After: 86400');out(['error'=>'Playback sample limit','code'=>'watch_post_limit'],429);}
  $path=p_path($file);if(!is_file($path))err('Reel unavailable',404);$duration=(int)round(p_mp4_duration($path)*1000);
  if($duration<250||$duration>120000)err('Reel unavailable',404);
  q('INSERT INTO mv_post_reel_watches(session_key,user_id,post_id,generation,duration_ms,created,updated) VALUES(?,?,?,?,?,UNIX_TIMESTAMP(),UNIX_TIMESTAMP())',[$key,$uid,$id,$generation,$duration]);if($src&&p_reel_events_enabled())q("INSERT INTO mv_post_reel_events(user_id,event_key,post_id,session_key,generation,event_type,value,ts) VALUES(?,?,?,?,?,'watch_source',?,UNIX_TIMESTAMP()) ON DUPLICATE KEY UPDATE event_key=event_key",[$uid,$key,$id,$key,$generation,$src]);$db->commit();out(['duration_ms'=>$duration]);
 }
 rl('reelwatch:'.$uid,240,60);
 $seq=$in['seq']??null;$watch=$in['watch_ms']??null;if(!is_int($seq)||$seq<1||$seq>1000||!is_int($watch)||$watch<0||$watch>600000)err('Invalid playback sample');
 $db->beginTransaction();mv_lock_accounts($uid);if($generation!==p_reel_epoch($uid))err('Refresh Reels',409);
 $r=q('SELECT rw.*,p.pk,p.user_id author_id FROM mv_post_reel_watches rw JOIN mv_posts p ON p.id=rw.post_id JOIN users a ON a.id=p.user_id WHERE rw.session_key=? AND rw.user_id=? AND rw.generation=? AND rw.created>=UNIX_TIMESTAMP()-1800 AND '.p_discovery_public_where($uid).p_reel_filter().' FOR UPDATE',[$key,$uid,$generation])->fetch();
 if(!$r)err('Playback session unavailable',404);
 if($seq<=(int)$r['seq']){$db->commit();out(['ok'=>1,'watch_ms'=>(int)$r['watch_ms']]);}
 $max=min((int)$r['duration_ms']*5,600000,max(0,time()-(int)$r['created']+1)*1000);
 if($watch<(int)$r['watch_ms']||$watch>$max)err('Playback sample exceeds elapsed time');
 q('UPDATE mv_post_reel_watches SET seq=?,watch_ms=?,updated=UNIX_TIMESTAMP() WHERE session_key=?',[$seq,$watch,$key]);if((int)$r['author_id']!==(int)$uid)p_reel_stats_credit_watch($key,$r['post_id'],(int)$r['duration_ms'],$watch);$db->commit();out(['ok'=>1,'watch_ms'=>$watch]);
}

// Phase 3.2 opt-in, independently reversible; Home/Explore and social tabs unchanged.
function p_reel_sources_enabled(){return p_reel_tabs_enabled()&&(string)q("SELECT v FROM settings WHERE k='mv_reel_sources_on'")->fetchColumn()==='1';}
function p_reel_follow_expr($uid){$u=(int)$uid;return "EXISTS(SELECT 1 FROM follows rf WHERE rf.follower_id=$u AND rf.followee_id=p.user_id AND rf.status=1)";}
// Timestamped trending candidate retrieval: bounded recent sample, per-viewer/post
// contribution capped; ranking quality itself still reads incremental stats.
function p_reel_trending_ids($now){
 $now=(int)$now;
 return q("SELECT hits.post_id FROM (SELECT e.post_id,e.user_id,MAX(CASE WHEN e.ts>=? THEN CASE e.event_type WHEN 'share' THEN 3 WHEN 'save' THEN 3 WHEN 'comment' THEN 2 WHEN 'like' THEN 1 WHEN 'audio_open' THEN 1 ELSE 0 END ELSE 0 END) recent_weight,MAX(CASE e.event_type WHEN 'share' THEN 3 WHEN 'save' THEN 3 WHEN 'comment' THEN 2 WHEN 'like' THEN 1 WHEN 'audio_open' THEN 1 ELSE 0 END) window_weight FROM (SELECT post_id,user_id,event_type,ts FROM mv_post_reel_events WHERE ts BETWEEN ? AND ? ORDER BY ts DESC LIMIT 10000) e JOIN mv_posts ep ON ep.id=e.post_id JOIN users eu ON eu.id=e.user_id WHERE e.user_id<>ep.user_id AND e.event_type IN ('like','comment','share','save','audio_open') GROUP BY e.post_id,e.user_id) hits GROUP BY hits.post_id ORDER BY SUM(hits.recent_weight)*3+SUM(hits.window_weight) DESC,hits.post_id DESC LIMIT 400",[$now-86400,$now-259200,$now])->fetchAll(PDO::FETCH_COLUMN);
}

function p_reel_candidate_sources($uid,$generation,$now,$history,$authors,$tracks,$exploreMode=false){
 $u=(int)$uid;$now=(int)$now;
 $where=($exploreMode?p_reel_explore_where($u):p_discovery_public_where($u).p_reel_filter()." AND p.user_id<>$u".p_reel_control_gate($u)).p_reel_unseen($u,$generation);
 $follow=p_reel_follow_expr($u);
 $select='SELECT p.id,p.pk,p.user_id,p.publish_at,p.like_c,p.cmt_c,p.save_c,p.share_c,'.$follow.' followed FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE '.$where;
 $recent=' ORDER BY p.publish_at DESC,p.id DESC LIMIT 200';
 $eng='(LEAST(p.like_c,100000)+2*LEAST(p.cmt_c,100000)+3*LEAST(p.save_c,100000)+3*LEAST(p.share_c,100000))';
 $pools=[];
 $clauses=[];$args=[];
 $history=array_slice(array_values(array_unique($history)),0,60);$authors=array_slice(array_keys($authors),0,60);$tracks=array_slice(array_values(array_unique($tracks)),0,60);
 if($history){$clauses[]='EXISTS(SELECT 1 FROM mv_post_tags pt WHERE pt.post_id=p.id AND pt.tag IN ('.implode(',',array_fill(0,count($history),'?')).'))';$args=array_merge($args,$history);}
 if($authors){$clauses[]='p.user_id IN ('.implode(',',array_fill(0,count($authors),'?')).')';$args=array_merge($args,$authors);}
 if($tracks){
  $approved=p_music_library();$catalogue=[];$original=[];foreach($tracks as $track){if(isset($approved[$track]))$catalogue[]=$track;elseif(is_string($track)&&preg_match('/^original:([A-Za-z0-9]{11})$/D',$track,$m))$original[]=$m[1];}
  if($catalogue){$clauses[]='EXISTS(SELECT 1 FROM mv_post_music pm WHERE pm.post_id=p.id AND pm.track IN ('.implode(',',array_fill(0,count($catalogue),'?')).'))';$args=array_merge($args,$catalogue);}
  if($original){$ph=implode(',',array_fill(0,count($original),'?'));$source=q('SELECT p.id FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.pk IN ('.$ph.') AND '.p_discovery_public_where($u).p_reel_filter().' AND NOT EXISTS(SELECT 1 FROM mv_post_music m WHERE m.post_id=p.id) AND NOT EXISTS(SELECT 1 FROM mv_post_audio_uses x WHERE x.post_id=p.id)',$original)->fetchAll(PDO::FETCH_COLUMN);
   if($source){$sp=implode(',',array_fill(0,count($source),'?'));$clauses[]='(p.id IN ('.$sp.') OR EXISTS(SELECT 1 FROM mv_post_audio_uses ax WHERE ax.post_id=p.id AND ax.source_id IN ('.$sp.')))';$args=array_merge($args,$source,$source);}
  }
 }
 $pools['interest']=$clauses?q($select.' AND p.publish_at BETWEEN ? AND ? AND ('.implode(' OR ',$clauses).')'.$recent,array_merge([$now-2592000,$now],$args))->fetchAll():[];
 $pools['followed']=q($select.' AND p.publish_at BETWEEN ? AND ? AND '.$follow.$recent,[$now-2592000,$now])->fetchAll();
 // Timestamped engagement in the last 24/72 hours, including older active Reels.
 $trending=[];
 if(p_reel_events_enabled()){
  $ids=p_reel_trending_ids($now);
  if($ids){$ph=implode(',',array_fill(0,count($ids),'?'));$by=array_column(q($select.' AND p.id IN ('.$ph.')',$ids)->fetchAll(),null,'id');foreach($ids as $id)if(isset($by[$id])){$trending[$id]=$by[$id];if(count($trending)>=200)break;}}
 }
 // Cold-start fallback fills unused slots; current visibility is checked in both paths.
 if(count($trending)<200)foreach(q($select.' AND p.publish_at BETWEEN ? AND ? ORDER BY '.$eng.'/GREATEST(1,(?-p.publish_at)/3600) DESC,p.publish_at DESC,p.id DESC LIMIT 200',[$now-259200,$now,$now])->fetchAll() as $r){$trending[$r['id']]=$r;if(count($trending)>=200)break;}
 $pools['trending']=array_values($trending);
 $freshOrder=p_reel_explore_enabled()?'COALESCE((SELECT rs.impressions FROM mv_post_reel_stats rs WHERE rs.post_id=p.id),0) ASC,':'p.view_c ASC,';
 $pools['fresh']=q($select.' AND p.publish_at BETWEEN ? AND ? ORDER BY '.$freshOrder.'p.publish_at DESC,p.id DESC LIMIT 200',[$now-604800,$now])->fetchAll();
 // The existing widening flag still governs older discovery.
 $pools['evergreen']=p_reel_widen_enabled()?q($select.' AND p.publish_at<? ORDER BY p.publish_at DESC,p.id DESC LIMIT 200',[$now-604800])->fetchAll():[];
 return $pools;
}
function p_reel_merge_sources($pools){
 $unique=[];foreach($pools as $source=>$rows)foreach($rows as $r){$id=$r['id'];if(!isset($unique[$id])){$unique[$id]=$r;$unique[$id]['sources']=[];}$unique[$id]['sources'][]=$source;}
 return array_values($unique);
}
// A followed item can be emitted only after three non-followed items (even on a short page).
function p_reel_follow_slot($size,$followed){return ($followed+1)*4<=$size+1;}

// Phase 3.5: one versioned configuration, bounded features, deterministic scoring.
// Hard privacy, block/mute/hide, and seen gates remain outside the score.
function p_reel_ranker_enabled(){return p_reel_sources_enabled()&&p_reel_stats_enabled()&&(string)q("SELECT v FROM settings WHERE k='mv_reel_rank_on'")->fetchColumn()==='1';}
function p_reel_ranker_config($raw=null){
 $base=['version'=>2,'weights'=>['tag'=>1.6,'creator'=>1.4,'audio'=>1.1,'duration'=>.6,'completion'=>2.0,'watch'=>1.6,'replay'=>.8,'share'=>1.2,'save'=>1.2,'like'=>.35,'freshness'=>.9,'creator_quality'=>.65,'fast_skip'=>2.0,'negative'=>2.5,'personal_negative'=>2.5]];
 if($raw===null)$raw=q("SELECT v FROM settings WHERE k='mv_reel_ranker_v2'")->fetchColumn();
 if(!is_string($raw)||strlen($raw)>4096)return $base;
 $cfg=json_decode($raw,true);if(!is_array($cfg)||!is_int($cfg['version']??null)||$cfg['version']<2||$cfg['version']>65535||!is_array($cfg['weights']??null)||count($cfg['weights'])!==count($base['weights']))return $base;
 foreach($base['weights'] as $k=>$default){$v=$cfg['weights'][$k]??null;if((!is_int($v)&&!is_float($v))||!is_finite($v)||$v<0||$v>10)return $base;}
 return ['version'=>$cfg['version'],'weights'=>$cfg['weights']];
}
function p_reel_rank_decay($seconds){return pow(.5,max(0,$seconds)/604800);}
function p_reel_duration_bucket($ms){return $ms<=0?null:($ms<=15000?'short':($ms<=45000?'medium':'long'));}
function p_reel_rank_add(&$map,$key,$weight){if($key!==null&&$key!=='')$map[$key]=min(3,($map[$key]??0)+max(0,$weight));}
// Ranking keys keep legacy catalogue IDs and resolve original reuse to a visible source.
function p_reel_audio_keys($ids,$uid){
 $ids=array_values(array_unique(array_map('intval',$ids)));if(!$ids)return [];
 $out=[];$library=p_music_library();$gate=p_discovery_public_where((int)$uid).p_reel_filter();
 foreach(array_chunk($ids,250) as $batch){
  $ph=implode(',',array_fill(0,count($batch),'?'));$rows=q("SELECT p.id,p.pk,mu.track,x.post_id derived,x.source_id FROM mv_posts p JOIN users a ON a.id=p.user_id LEFT JOIN mv_post_music mu ON mu.post_id=p.id LEFT JOIN mv_post_audio_uses x ON x.post_id=p.id WHERE p.id IN ($ph) AND $gate",$batch)->fetchAll();
  $sources=[];foreach($rows as $row)if($row['derived']!==null&&$row['source_id']!==null)$sources[(int)$row['source_id']]=true;
  $original=[];if($sources){$keys=array_keys($sources);$sp=implode(',',array_fill(0,count($keys),'?'));$original=array_column(q("SELECT p.id,p.pk FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.id IN ($sp) AND $gate AND NOT EXISTS(SELECT 1 FROM mv_post_music m WHERE m.post_id=p.id) AND NOT EXISTS(SELECT 1 FROM mv_post_audio_uses x WHERE x.post_id=p.id)",$keys)->fetchAll(),'pk','id');}
  foreach($rows as $row){$id=$row['id'];if($row['derived']!==null){if(isset($original[$row['source_id']]))$out[$id]='original:'.$original[$row['source_id']];}elseif($row['track']!==null){if(isset($library[$row['track']]))$out[$id]=$row['track'];}else $out[$id]='original:'.$row['pk'];}
 }
 return $out;
}
function p_reel_rank_profile($uid,$generation,$now){
 $u=(int)$uid;$positive=[];$negative=[];$authors=[];$badAuthors=[];$durations=[];$badPosts=[];$opens=[];
 $watch=q('SELECT rw.post_id,rw.watch_ms,rw.duration_ms,rw.updated,p.user_id FROM (SELECT post_id,watch_ms,duration_ms,updated FROM mv_post_reel_watches WHERE user_id=? AND generation=? AND updated>=? AND watch_ms>=250 ORDER BY updated DESC LIMIT 60) rw JOIN mv_posts p ON p.id=rw.post_id JOIN users a ON a.id=p.user_id WHERE '.p_discovery_public_where($u).p_reel_filter().' AND p.user_id<>'.$u,[$u,$generation,$now-2592000])->fetchAll();
 foreach($watch as $r){$ratio=min(2,$r['watch_ms']/max(1,$r['duration_ms']));if($ratio<.25)continue;$v=$ratio*p_reel_rank_decay($now-$r['updated']);$id=$r['post_id'];$positive[$id]=max($positive[$id]??0,$v);p_reel_rank_add($authors,$r['user_id'],$v);p_reel_rank_add($durations,p_reel_duration_bucket((int)$r['duration_ms']),$v);}
 // Negative events must still be usable after a hide; p_vis checks visibility and blocks,
 // but does not exclude the viewer's hidden list. No private or sensitive source metadata.
 $events=q("SELECT e.post_id,e.event_type,e.ts,p.user_id FROM (SELECT post_id,event_type,ts FROM mv_post_reel_events WHERE user_id=? AND generation=? AND ts>=? ORDER BY ts DESC LIMIT 180) e JOIN mv_posts p ON p.id=e.post_id JOIN users a ON a.id=p.user_id WHERE a.priv=0 AND a.act=1 AND p.audience=0 AND p.sensitive=0 AND ".p_vis($u).p_reel_filter()." AND p.user_id<>$u",[$u,$generation,$now-2592000])->fetchAll();
 foreach($events as $e){$type=$e['event_type'];$id=$e['post_id'];$decay=p_reel_rank_decay($now-$e['ts']);
  if($type==='audio_open'){$opens[$id]=max($opens[$id]??0,.7*$decay);continue;}if(in_array($type,['fast_skip','not_interested','hide','report','unlike'],true)){$v=$decay*(['fast_skip'=>.5,'not_interested'=>2,'hide'=>2,'report'=>3,'unlike'=>.5][$type]);$negative[$id]=max($negative[$id]??0,$v);p_reel_rank_add($badAuthors,$e['user_id'],$v);p_reel_rank_add($badPosts,$id,$v);}
  elseif(in_array($type,['like','comment','share','save'],true)){$v=$decay*(['like'=>.6,'comment'=>.8,'share'=>1.2,'save'=>1.2][$type]);$positive[$id]=max($positive[$id]??0,$v);p_reel_rank_add($authors,$e['user_id'],$v);}
 }
 $tags=[];$audio=[];$badTags=[];$badAudio=[];$ids=array_values(array_unique(array_merge(array_keys($positive),array_keys($negative))));
 if($ids){$ph=implode(',',array_fill(0,count($ids),'?'));
  foreach(q('SELECT post_id,tag FROM mv_post_tags WHERE post_id IN ('.$ph.')',$ids)->fetchAll() as $r){$id=$r['post_id'];p_reel_rank_add($tags,$r['tag'],$positive[$id]??0);p_reel_rank_add($badTags,$r['tag'],$negative[$id]??0);}
 }
 $audioIds=array_values(array_unique(array_merge($ids,array_keys($opens))));$openKeys=[];
 foreach(p_reel_audio_keys($audioIds,$u) as $id=>$key){p_reel_rank_add($audio,$key,$positive[$id]??0);p_reel_rank_add($badAudio,$key,$negative[$id]??0);if(isset($opens[$id]))$openKeys[$key]=max($openKeys[$key]??0,$opens[$id]);}
 foreach($openKeys as $key=>$weight)p_reel_rank_add($audio,$key,$weight);
 foreach([&$tags,&$audio,&$authors,&$durations,&$badTags,&$badAudio,&$badAuthors,&$badPosts] as &$map){$map=array_filter($map,fn($v)=>$v>0);arsort($map);}unset($map);
 return compact('tags','audio','authors','durations','badTags','badAudio','badAuthors','badPosts');
}
// Phase 3.9: bounded account-owned preferences in existing settings storage.
function p_reel_controls_enabled(){return p_reel_ranker_enabled()&&(string)q("SELECT v FROM settings WHERE k='mv_reel_controls_on'")->fetchColumn()==='1';}
function p_reel_control_key($uid){return 'mra:'.(int)$uid;}
function p_reel_control_read($uid){
 $raw=q('SELECT v FROM settings WHERE k=?',[p_reel_control_key($uid)])->fetchColumn();
 $v=is_string($raw)?json_decode($raw,true):null;
 return ['interests'=>is_array($v['interests']??null)?$v['interests']:[],'excluded'=>is_array($v['excluded']??null)?$v['excluded']:[],'sensitive'=>($v['sensitive']??'standard')==='strict'?'strict':'standard'];
}
function p_reel_control_save($uid,$prefs){
 $json=json_encode($prefs,JSON_THROW_ON_ERROR);if(strlen($json)>24000)err('Too many preferences',409);
 q('INSERT INTO settings(k,v) VALUES(?,?) ON DUPLICATE KEY UPDATE v=VALUES(v)',[p_reel_control_key($uid),$json]);
 // Invalidate only discovery sessions containing Reels; Home/Explore sessions stay intact.
 foreach(q('SELECT token,ranked FROM mv_post_discovery WHERE user_id=?',[$uid])->fetchAll() as $row){
  $r=json_decode($row['ranked'],true);if(isset($r[0]['ranker_version']))q('DELETE FROM mv_post_discovery WHERE token=? AND user_id=?',[$row['token'],$uid]);
 }
}
// Pending review with three distinct active reporter accounts limits distribution,
 // not direct access or publication. The reports primary key deduplicates actors.
 // A moderator clearance (state=1) releases this gate until a fresh report reopens it.
function p_reel_report_gate(){
 return " AND NOT EXISTS(SELECT 1 FROM mv_post_review rr WHERE rr.target_type=0 AND rr.target_id=p.id AND rr.state=0 AND EXISTS(SELECT 1 FROM mv_post_reports rp JOIN users ru ON ru.id=rp.reporter AND ru.act=1 WHERE rp.target_type=0 AND rp.target_id=rr.target_id AND rp.reporter<>p.user_id LIMIT 2,1))";
}
function p_reel_control_gate($uid){
 $where=p_reel_report_gate();if(!p_reel_controls_enabled())return $where;$prefs=p_reel_control_read($uid);
 // All values stored by validated server mutations; hex literals avoid SQL interpolation hazards.
 foreach(['reel'=>'p.pk','creator'=>'p.user_id'] as $scope=>$column){
  $vals=[];foreach($prefs['excluded'] as $item)if(($item['scope']??null)===$scope){$v=(string)$item['value'];if($scope==='creator'&&ctype_digit($v))$vals[]=(string)(int)$v;elseif($scope==='reel'&&preg_match('/^[A-Za-z0-9]{11}$/D',$v))$vals[]="X'".bin2hex($v)."'";}
  if($vals)$where.=' AND '.$column.' NOT IN ('.implode(',',array_unique($vals)).')';
 }
 foreach(['topic'=>['mv_post_tags','tag'],'audio'=>['mv_post_music','track']] as $scope=>[$table,$column]){
  $vals=[];foreach($prefs['excluded'] as $item)if(($item['scope']??null)===$scope&&is_string($item['value']??null)&&$item['value']!=='')$vals[]="X'".bin2hex($item['value'])."'";
  if($vals)$where.=' AND NOT EXISTS(SELECT 1 FROM '.$table.' rc WHERE rc.post_id=p.id AND BINARY rc.'.$column.' IN ('.implode(',',array_unique($vals)).'))';
 }
 // Original source feedback is an opaque server-resolved identity. Exclude the source
 // and all its derivatives even if source visibility changes after the preference.
 $original=[];foreach($prefs['excluded'] as $item)if(($item['scope']??null)==='audio'&&is_string($item['value']??null)&&preg_match('/^original:([A-Za-z0-9]{11})$/D',$item['value'],$m))$original[]="X'".bin2hex($m[1])."'";
 if($original){$list=implode(',',array_unique($original));$where.=" AND NOT (BINARY p.pk IN ($list) AND NOT EXISTS(SELECT 1 FROM mv_post_music am WHERE am.post_id=p.id) AND NOT EXISTS(SELECT 1 FROM mv_post_audio_uses au WHERE au.post_id=p.id)) AND NOT EXISTS(SELECT 1 FROM mv_post_audio_uses ax JOIN mv_posts sx ON sx.id=ax.source_id WHERE ax.post_id=p.id AND BINARY sx.pk IN ($list))";}
 // Standard already excludes all marked-sensitive content. Strict also excludes reported content.
 if($prefs['sensitive']==='strict')$where.=" AND NOT EXISTS(SELECT 1 FROM mv_post_review sr WHERE sr.target_type=0 AND sr.target_id=p.id AND sr.state=0)";
 return $where;
}
function p_reel_control_profile(&$profile,$uid){
 if(!p_reel_controls_enabled())return;
 foreach(p_reel_control_read($uid)['interests'] as $tag=>$mode){if($mode==='remove')unset($profile['tags'][$tag]);elseif($mode==='boost')$profile['tags'][$tag]=3;}
 arsort($profile['tags']);
}
function p_reel_control_action($a,$in,$uid){
 global $db;if(!p_reels_enabled()||!p_reel_controls_enabled())err('Reel controls unavailable',503);
 $u=(int)$uid;
 if($a==='p_reel_algorithm'){
  rl('reelalgorithm:'.$u,30,60);$prefs=p_reel_control_read($u);$profile=p_reel_rank_profile($u,p_reel_epoch($u),time());$topics=[];
  foreach(array_slice($profile['tags'],0,20,true) as $tag=>$weight)$topics[]=['tag'=>(string)$tag,'mode'=>$prefs['interests'][$tag]??'auto'];
  foreach($prefs['interests'] as $tag=>$mode)if(!in_array((string)$tag,array_column($topics,'tag'),true))$topics[]=['tag'=>(string)$tag,'mode'=>$mode];
  out(['topics'=>$topics,'sensitive'=>$prefs['sensitive'],'feedback'=>array_values(array_map(fn($r)=>['scope'=>$r['scope'],'label'=>$r['label'],'undo'=>$r['undo']],$prefs['excluded']))]);
 }
 if($a==='p_reel_why'){
  rl('reelwhy:'.$u,60,60);$pk=$_GET['pk']??'';$token=p_key($_GET['rank_token']??'');
  if(!is_string($pk)||!preg_match('/^[A-Za-z0-9]{11}$/D',$pk)||!q('SELECT 1 FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.pk=? AND '.p_discovery_public_where($u).p_reel_filter().p_reel_control_gate($u),[$pk])->fetchColumn())err('Reel unavailable',404);
  $raw=q('SELECT ranked FROM mv_post_discovery WHERE token=? AND user_id=? AND created>=UNIX_TIMESTAMP()-1800',[$token,$u])->fetchColumn();if(!$raw)err('Recommendation expired',404);
  $ranked=json_decode($raw,true,512,JSON_THROW_ON_ERROR);if(!isset($ranked[0]['ranker_version']))err('Recommendation unavailable',404);$limit=count($ranked);if(!empty($ranked[0]['session_adapt'])){$limit=0;while($limit<count($ranked)&&isset($ranked[$limit]['page_end'])){$end=(int)$ranked[$limit]['page_end'];if($end<=$limit||$end>count($ranked))break;$limit=$end;}}foreach(array_slice($ranked,0,$limit) as $r)if(($r['pk']??null)===$pk&& (empty($r['explore_mode'])||(int)($r['explore_generation']??-1)===p_reel_epoch($uid))){out(['reasons'=>$r['why_factors']??[],'exploration'=>!empty($r['exploration_slot'])]);}
  err('Recommendation unavailable',404);
 }
 rl('reelcontrols:'.$u,40,60);$db->beginTransaction();mv_lock_accounts($u);$prefs=p_reel_control_read($u);
 if($a==='p_reel_interest'){
  $tag=$in['tag']??null;$mode=$in['mode']??null;
  if(!is_string($tag)||$tag===''||mb_strlen($tag)>60||!in_array($mode,['auto','boost','remove'],true))err('Invalid interest');
  $profile=p_reel_rank_profile($u,p_reel_epoch($u),time());
  if(!isset($profile['tags'][$tag])&&!isset($prefs['interests'][$tag]))err('Interest unavailable',404);
  if($mode==='auto')unset($prefs['interests'][$tag]);else{$prefs['interests'][$tag]=$mode;if(count($prefs['interests'])>60)err('Too many interests',409);}
 }elseif($a==='p_reel_sensitive'){
  $level=$in['level']??null;if(!in_array($level,['standard','strict'],true))err('Invalid content level');$prefs['sensitive']=$level;
 }elseif($a==='p_reel_feedback'){
  $scope=$in['scope']??null;$pk=$in['pk']??null;
  if(!in_array($scope,['reel','creator','audio','topic'],true)||!is_string($pk)||!preg_match('/^[A-Za-z0-9]{11}$/D',$pk))err('Invalid feedback');
  $row=q('SELECT p.id,p.pk,p.user_id,a.username FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.pk=? AND p.user_id<>? AND '.p_discovery_public_where($u).p_reel_filter(),[$pk,$u])->fetch();if(!$row)err('Reel unavailable',404);
  if($scope==='reel'){$value=$row['pk'];$label='This reel';}
  elseif($scope==='creator'){$value=(string)$row['user_id'];$label='@'.$row['username'];}
  elseif($scope==='audio'){$value=p_reel_audio_keys([$row['id']],$u)[$row['id']]??null;if(!$value)err('Audio unavailable',404);$label='This audio';}
  else{$topic=$in['topic']??null;if(!is_string($topic)||mb_strlen($topic)>60)err('Topic unavailable',404);$value=q('SELECT tag FROM mv_post_tags WHERE post_id=? AND tag=?',[$row['id'],$topic])->fetchColumn();if($value===false)err('Topic unavailable',404);$label='#'.$value;}
  foreach($prefs['excluded'] as $r)if($r['scope']===$scope&&(string)$r['value']===(string)$value){$db->commit();out(['undo'=>$r['undo'],'existing'=>true]);}
  if(count($prefs['excluded'])>=100)err('Too many feedback preferences',409);
  $undo=bin2hex(random_bytes(16));$prefs['excluded'][]=compact('scope','value','label','undo');p_reel_control_save($u,$prefs);$db->commit();out(['undo'=>$undo,'existing'=>false]);
 }elseif($a==='p_reel_feedback_undo'){
  $undo=p_key($in['undo']??'');$prefs['excluded']=array_values(array_filter($prefs['excluded'],fn($r)=>$r['undo']!==$undo));
 }else err('Invalid control');
 p_reel_control_save($u,$prefs);$db->commit();out(['ok'=>1]);
}

function p_reel_rank_match($keys,$map){$best=0;foreach($keys as $key)$best=max($best,(float)($map[$key]??0));return min(1,$best/3);}
function p_reel_rank_score($f,$weights){
 $score=0;foreach($weights as $k=>$w){$sign=in_array($k,['fast_skip','negative','personal_negative'],true)?-1:1;$score+=$sign*$w*max(0,min(1,(float)($f[$k]??0)));}
 return $score;
}
function p_reel_rank_rows(&$rows,$profile,$cfg,$now,$uid=0){
 if(!$rows)return;
 $ids=array_column($rows,'id');$ph=implode(',',array_fill(0,count($ids),'?'));$stats=p_reel_stats_batch($ids);
 $tags=[];$audio=[];$duration=[];$authorQuality=[];
 foreach(q('SELECT post_id,tag FROM mv_post_tags WHERE post_id IN ('.$ph.')',$ids)->fetchAll() as $r)$tags[$r['post_id']][]=$r['tag'];
 foreach(p_reel_audio_keys($ids,$uid) as $id=>$key)$audio[$id]=[$key];
 foreach(q('SELECT post_id,duration_ms FROM mv_post_reel_meta WHERE post_id IN ('.$ph.')',$ids)->fetchAll() as $r)$duration[$r['post_id']]=p_reel_duration_bucket((int)$r['duration_ms']);
 // Candidate-sample creator quality, not an unbounded creator-history aggregation.
 foreach($rows as $r){$s=$stats[$r['id']]??p_reel_stats_features([]);$k=$r['user_id'];$authorQuality[$k]['sum']=($authorQuality[$k]['sum']??0)+($s['completion_rate']+$s['avg_watch_ratio'])/2;$authorQuality[$k]['n']=($authorQuality[$k]['n']??0)+1;}
 foreach($rows as &$r){$id=$r['id'];$author=$r['user_id'];$s=$stats[$id]??p_reel_stats_features([]);$tag=$tags[$id]??[];$track=$audio[$id]??[];$bucket=$duration[$id]??null;
  $f=['tag'=>p_reel_rank_match($tag,$profile['tags']),'creator'=>p_reel_rank_match([$author],$profile['authors']),'audio'=>p_reel_rank_match($track,$profile['audio']),'duration'=>$bucket===null?0:p_reel_rank_match([$bucket],$profile['durations']),
   'completion'=>$s['completion_rate'],'watch'=>$s['avg_watch_ratio'],'replay'=>$s['replay_rate'],'share'=>$s['share_rate'],'save'=>$s['save_rate'],'like'=>$s['like_rate'],'freshness'=>p_reel_rank_decay($now-(int)$r['publish_at']),
   'creator_quality'=>($authorQuality[$author]['sum']+2*.325)/($authorQuality[$author]['n']+2),'fast_skip'=>$s['fast_skip_rate'],'negative'=>$s['negative_rate'],
   'personal_negative'=>max(p_reel_rank_match([$id],$profile['badPosts']),p_reel_rank_match([$author],$profile['badAuthors']),p_reel_rank_match($tag,$profile['badTags']),p_reel_rank_match($track,$profile['badAudio']))];
  $r['why_factors']=[];foreach(['tag','creator','audio','duration','completion','watch','replay','share','save','freshness','creator_quality'] as $factor)if(($f[$factor]??0)*($cfg['weights'][$factor]??0)>.15)$r['why_factors'][$factor]=($f[$factor]??0)*($cfg['weights'][$factor]??0);arsort($r['why_factors']);$r['why_factors']=array_slice(array_keys($r['why_factors']),0,3);$r['score']=p_reel_rank_score($f,$cfg['weights']);$r['reason']=max($f['tag'],$f['creator'],$f['audio'],$f['duration'])>0?'interest':'recent';$r['ranker_version']=$cfg['version'];
 }unset($r);
}

// Phase 3.6: adaptive ranked pages. Previously served page boundaries are immutable.
function p_reel_session_enabled(){return p_reel_ranker_enabled()&&(string)q("SELECT v FROM settings WHERE k='mv_reel_session_on'")->fetchColumn()==='1';}
// Phase 3.7: small, reversible exploration allocation; organic ranking remains separate.
function p_reel_explore_enabled(){return p_reel_session_enabled()&&(string)q("SELECT v FROM settings WHERE k='mv_reel_explore_on'")->fetchColumn()==='1';}
function p_reel_explore_stage($stats){
 $n=(int)($stats['impressions']??0);$plays=(int)($stats['plays']??0);
 $completion=(float)($stats['completion_rate']??.25);$share=(float)($stats['share_rate']??.01);
 if($n>=40)return $plays>=8&&($completion>=.35||$share>=.05)?'promote':'stop';
 // Require sufficient watch evidence before early stop, or a substantial lack of starts.
 if($n>=15&&(($plays>=8&&$completion<.15&&$share<.025)||($n>=25&&$plays<3)))return 'stop';
 return 'test';
}
function p_reel_explore_priority($uid,$pk,$affinity,$newCreator){
 // Deterministic audience variation: roughly 70% interest preference, 30% random.
 $bucket=hexdec(substr(hash('sha256',$uid.':'.$pk.':explore'),0,8))/4294967295;
 return .7*max(0,min(1,(float)$affinity))+.3*$bucket+($newCreator?.15:0);
}
function p_reel_explore_slot($size,$used){return !$used&&$size===6;}
function p_reel_explore_classify(&$rows,$uid,$profile,$now){
 if(!$rows)return;
 $ids=[];foreach($rows as $r)if(in_array('fresh',$r['sources']??[],true)&&$r['publish_at']>=$now-604800&&empty($r['followed']))$ids[]=$r['id'];
 if(!$ids)return;$ph=implode(',',array_fill(0,count($ids),'?'));$stats=p_reel_stats_batch($ids);$tags=[];
 foreach(q('SELECT post_id,tag FROM mv_post_tags WHERE post_id IN ('.$ph.')',$ids)->fetchAll() as $r)$tags[$r['post_id']][]=$r['tag'];
 // New-creator proxy: fewer than four currently published public posts, indexed by owner.
 // No private post counts or external account information enters this classifier.
 $creators=array_column(q('SELECT p.id,NOT EXISTS(SELECT 1 FROM mv_posts np WHERE np.user_id=p.user_id AND np.audience=0 AND np.sensitive=0 AND np.archived=0 AND np.deleted_at IS NULL AND np.publish_at<=? AND (np.expires IS NULL OR np.expires>?) LIMIT 1 OFFSET 3) new_creator FROM mv_posts p WHERE p.id IN ('.$ph.')',array_merge([$now,$now],$ids))->fetchAll(),'new_creator','id');
 foreach($rows as &$r){$id=$r['id'];if(!isset($stats[$id]))continue;$stage=p_reel_explore_stage($stats[$id]);if($stage==='test'){
  $affinity=p_reel_rank_match($tags[$id]??[],$profile['tags']);
  $r['explore_priority']=p_reel_explore_priority($uid,$r['pk'],$affinity,!empty($creators[$id]));
 }elseif($stage==='promote'){$r['score']+=.45;}}
 unset($r);
}
// Pick one eligible exploration candidate for the seventh slot. Normal organic
// selections of new posts are not counted as reserved exploration placements.
function p_reel_explore_pick($eligible,$visible,$stats,$now){
 $best=null;$priority=-1;
 foreach($eligible as $idx=>$candidate){
  $entry=$candidate['entry'];$row=$visible[$entry['pk']];
  if(!isset($entry['explore_priority'])||!empty($row['followed'])||(int)$row['publish_at']<$now-604800||!isset($stats[$row['id']])||p_reel_explore_stage($stats[$row['id']])!=='test')continue;
  $score=(float)$entry['explore_priority'];if($score>$priority){$priority=$score;$best=$idx;}
 }
 return $best;
}

// Phase 3.8: hard sliding-window caps in adaptive For You; duration is a soft preference.
function p_reel_diversity_enabled(){return p_reel_session_enabled()&&(string)q("SELECT v FROM settings WHERE k='mv_reel_diverse_on'")->fetchColumn()==='1';}
function p_reel_diversity_meta($visible,$uid=0){
 if(!$visible)return [];$ids=array_column($visible,'id');$ph=implode(',',array_fill(0,count($ids),'?'));$out=[];
 foreach($visible as $r)$out[$r['pk']]=['creator'=>(string)$r['user_id'],'audio'=>null,'tags'=>[],'duration'=>null];
 $keys=array_column($visible,'pk','id');
 foreach(q('SELECT post_id,tag FROM mv_post_tags WHERE post_id IN ('.$ph.') ORDER BY post_id,tag',$ids)->fetchAll() as $r)$out[$keys[$r['post_id']]]['tags'][]=$r['tag'];
 foreach(p_reel_audio_keys($ids,$uid) as $id=>$key)$out[$keys[$id]]['audio']=$key;
 foreach(q('SELECT post_id,duration_ms FROM mv_post_reel_meta WHERE post_id IN ('.$ph.')',$ids)->fetchAll() as $r)$out[$keys[$r['post_id']]]['duration']=p_reel_duration_bucket((int)$r['duration_ms']);
 return $out;
}
function p_reel_diversity_allows($candidate,$history){
 $window=array_slice($history,-9);$creator=0;$audio=0;
 foreach($window as $r){
  if(($candidate['creator']??null)!==null&&($r['creator']??null)===$candidate['creator'])$creator++;
  if(!empty($candidate['audio'])&&($r['audio']??null)===$candidate['audio'])$audio++;
 }
 if($creator>=2||$audio>=2)return false;
 $last=array_slice($history,-3);if(count($last)===3)foreach($candidate['tags']??[] as $tag){
  $all=true;foreach($last as $r)if(!in_array($tag,$r['tags']??[],true)){$all=false;break;}if($all)return false;
 }
 return true;
}
function p_reel_diversity_duration_repeat($candidate,$history){
 $last=array_slice($history,-2);$duration=$candidate['duration']??null;
 return $duration!==null&&count($last)===2&&($last[0]['duration']??null)===$duration&&($last[1]['duration']??null)===$duration;
}
function p_reel_seen_gate($uid,$generation){
 $u=(int)$uid;$g=(int)$generation;
 return " AND NOT EXISTS(SELECT 1 FROM mv_post_reel_watches fw WHERE fw.user_id=$u AND fw.generation=$g AND fw.post_id=p.id AND fw.created>=UNIX_TIMESTAMP()-2592000 AND (fw.watch_ms>=250 OR fw.watch_ms>=fw.duration_ms*.8)) AND NOT EXISTS(SELECT 1 FROM mv_post_reel_events fe WHERE fe.user_id=$u AND fe.generation=$g AND fe.post_id=p.id AND fe.ts>=UNIX_TIMESTAMP()-2592000 AND fe.event_type IN ('impression','view_start','fast_skip'))";
}

function p_reel_session_adjust($topics,$skips,$good){
 $down=0;$up=0;
 foreach(array_unique($topics) as $topic){if(($skips[$topic]??0)>=3)$down=max($down,1.5);$up=max($up,min(1.0,(float)($good[$topic]??0)));}
 return $up-$down;
}
function p_reel_session_signals($uid,$generation,$created,$prefix){
 $pairs=[];foreach($prefix as $r)if(is_string($r['event_session']??null)&&preg_match('/^[a-f0-9]{32}$/D',$r['event_session']))$pairs[$r['event_session']]=$r['pk'];$keys=array_keys($pairs);$skip=[];$good=[];if(!$keys)return [$skip,$good];
 $u=(int)$uid;$ph=implode(',',array_fill(0,count($keys),'?'));
 $gate=p_discovery_public_where($u).p_reel_filter().' AND p.user_id<>'.$u;
 // Bounded same-account/generation signals from impression-bound served watch sessions.
 $watches=q('SELECT w.post_id,w.watch_ms,w.duration_ms,w.session_key,p.pk FROM mv_post_reel_watches w JOIN mv_posts p ON p.id=w.post_id JOIN users a ON a.id=p.user_id WHERE w.user_id=? AND w.generation=? AND w.created>=? AND w.session_key IN ('.$ph.') AND '.$gate.' ORDER BY w.updated DESC LIMIT 120',array_merge([$u,$generation,$created],$keys))->fetchAll();
 $events=q("SELECT e.post_id,e.session_key,p.pk FROM mv_post_reel_events e JOIN mv_posts p ON p.id=e.post_id JOIN users a ON a.id=p.user_id WHERE e.user_id=? AND e.generation=? AND e.ts>=? AND e.event_type='fast_skip' AND e.session_key IN (".$ph.") AND ".$gate.' ORDER BY e.ts DESC LIMIT 120',array_merge([$u,$generation,$created],$keys))->fetchAll();
 $skipped=[];$completed=[];
 foreach($events as $e)if(($pairs[$e['session_key']]??null)===$e['pk'])$skipped[$e['post_id']]=true;
 foreach($watches as $w){if(($pairs[$w['session_key']]??null)!==$w['pk'])continue;$ratio=$w['watch_ms']/max(1,$w['duration_ms']);if($ratio>=.95)$completed[$w['post_id']]=max($completed[$w['post_id']]??0,$ratio>=2?1.0:.65);}
 $ids=array_values(array_unique(array_merge(array_keys($skipped),array_keys($completed))));
 if(!$ids)return [$skip,$good];$ph=implode(',',array_fill(0,count($ids),'?'));
 foreach(q('SELECT DISTINCT post_id,tag FROM mv_post_tags WHERE post_id IN ('.$ph.')',$ids)->fetchAll() as $r){
  $tag=$r['tag'];$id=$r['post_id'];if(isset($skipped[$id])&&!isset($completed[$id]))$skip[$tag]=($skip[$tag]??0)+1;
  if(isset($completed[$id]))$good[$tag]=max($good[$tag]??0,$completed[$id]);
 }
 return [$skip,$good];
}
function p_reel_session_visible($uid,$generation,$entries){
 if(!$entries)return [];$keys=array_column($entries,'pk');$ph=implode(',',array_fill(0,count($keys),'?'));$u=(int)$uid;
 return array_column(q('SELECT '.p_select().','.p_reel_follow_expr($u).' followed FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.pk IN ('.$ph.') AND '.p_discovery_public_where($u).p_reel_filter().' AND p.user_id<>'.$u.p_reel_unseen($u,$generation).p_reel_control_gate($u),$keys)->fetchAll(),null,'pk');
}
function p_reel_session_page($uid,$token,$start){
 global $db;$u=(int)$uid;$db->beginTransaction();mv_lock_accounts($u);
 $session=q('SELECT ranked,created FROM mv_post_discovery WHERE token=? AND user_id=? AND created>=UNIX_TIMESTAMP()-1800 FOR UPDATE',[$token,$u])->fetch();
 if(!$session){$db->rollBack();out(['error'=>'Refresh For You','code'=>'stale_feed'],404);}
 $ranked=json_decode($session['ranked'],true,512,JSON_THROW_ON_ERROR);$generation=p_reel_epoch($u);$count=count($ranked);
 if(empty($ranked[0]['session_adapt'])||(int)$ranked[0]['session_generation']!==$generation){$db->rollBack();out(['error'=>'Refresh For You','code'=>'stale_feed'],404);}
 // Accept only the original cursor, recorded page starts, or the next frontier.
 $frontier=0;while($frontier<$count&&isset($ranked[$frontier]['page_end'])){$next=(int)$ranked[$frontier]['page_end'];if($next<=$frontier||$next>$count){$db->rollBack();err('Refresh For You',409);}$frontier=$next;}
 if($start>$frontier||($start<$frontier&&!isset($ranked[$start]['page_end']))){$db->rollBack();err('Invalid Reel page cursor',400);}
 if($start===$count){$db->commit();out(['items'=>[],'cursor'=>null,'now'=>time()]);}
 if($start<$frontier){
  $end=(int)$ranked[$start]['page_end'];$page=array_slice($ranked,$start,$end-$start);$visible=p_reel_session_visible($u,$generation,$page);
 }else{
  $prefix=array_slice($ranked,0,$start);$tail=array_slice($ranked,$start);$visible=p_reel_session_visible($u,$generation,$tail);
  $eligible=[];$rest=[];$topics=[];
  if($visible&&p_reel_session_enabled()){
   [$skips,$good]=p_reel_session_signals($u,$generation,(int)$session['created'],$prefix);
   $ids=array_column($visible,'id');$ph=implode(',',array_fill(0,count($ids),'?'));
   foreach(q('SELECT post_id,tag FROM mv_post_tags WHERE post_id IN ('.$ph.')',$ids)->fetchAll() as $r)$topics[$r['post_id']][]=$r['tag'];
  }else{$skips=[];$good=[];}
  foreach($tail as $offset=>$entry){if(!isset($visible[$entry['pk']])){$rest[]=$entry;continue;}$row=$visible[$entry['pk']];$eligible[]=['entry'=>$entry,'offset'=>$offset,'score'=>(float)($entry['base_score']??0)+p_reel_session_adjust($topics[$row['id']]??[],$skips,$good)];}
  if($skips||$good)usort($eligible,fn($a,$b)=>($b['score']<=>$a['score'])?:($a['offset']<=>$b['offset']));
  $page=[];$followed=0;$last=null;$run=0;$reserved=false;$exploreStats=[];$diverse=p_reel_diversity_enabled();$meta=$diverse?p_reel_diversity_meta($visible,$u):[];$history=[];
  if($diverse)foreach(array_slice($prefix,-9) as $prior)$history[]=$prior['diversity_meta']??[];
  if(p_reel_explore_enabled()){$exploreIds=[];foreach($eligible as $candidate)if(isset($candidate['entry']['explore_priority']))$exploreIds[]=$visible[$candidate['entry']['pk']]['id'];$exploreStats=p_reel_stats_batch($exploreIds);}
  while($eligible&&count($page)<8){$chosen=null;$fallback=null;$isExplore=false;
   if($exploreStats&&p_reel_explore_slot(count($page),$reserved)){$pool=array_filter($eligible,fn($candidate)=>($run<2||(string)$visible[$candidate['entry']['pk']]['user_id']!==$last)&&(!$diverse||p_reel_diversity_allows($meta[$candidate['entry']['pk']],$history)));$chosen=p_reel_explore_pick($pool,$visible,$exploreStats,time());$isExplore=$chosen!==null;}
   if($chosen===null){$considered=0;foreach($eligible as $idx=>$candidate){$pk=$candidate['entry']['pk'];$row=$visible[$pk];if(!empty($row['followed'])&&!p_reel_follow_slot(count($page),$followed))continue;if($diverse&&!p_reel_diversity_allows($meta[$pk],$history))continue;if($fallback===null)$fallback=$idx;$considered++;if(($run<2||(string)$row['user_id']!==$last)&&(!$diverse||!p_reel_diversity_duration_repeat($meta[$pk],$history))){$chosen=$idx;break;}if($diverse&&$considered>=5)break;}}
   $chosen=$chosen??$fallback;if($chosen===null)break;$entry=$eligible[$chosen]['entry'];if($diverse){$entry['diversity_meta']=$meta[$entry['pk']];$history[]=$entry['diversity_meta'];$history=array_slice($history,-9);}if($isExplore){$entry['exploration_slot']=1;$reserved=true;}array_splice($eligible,$chosen,1);$row=$visible[$entry['pk']];$author=(string)$row['user_id'];$run=$author===$last?$run+1:1;$last=$author;$followed+=!empty($row['followed'])?1:0;$page[]=$entry;
  }
  // Consume only the selected page. Revoked/seen candidates may be discarded permanently.
  $rest=array_column($eligible,'entry');$ranked=array_merge($prefix,$page,$rest);
  if(!$page){$ranked=$prefix;$end=$start;if($start===0){$db->commit();out(['items'=>[],'cursor'=>null,'now'=>time()]);}}
  else{$end=$start+count($page);$ranked[$start]['page_end']=$end;}
  q('UPDATE mv_post_discovery SET ranked=? WHERE token=? AND user_id=?',[json_encode($ranked,JSON_THROW_ON_ERROR),$token,$u]);
 }
 $rows=[];$followed=0;
 foreach($page as $entry){if(!isset($visible[$entry['pk']]))continue;$row=$visible[$entry['pk']];if(!empty($row['followed'])){if(!p_reel_follow_slot(count($rows),$followed))continue;$followed++;}unset($row['followed']);$row['why']=$entry['reason'];$rows[]=$row;}
 $db->commit();$items=p_reel_cards($rows,$u);foreach($items as &$item)$item['rank_token']=$token;unset($item);
 out(['items'=>$items,'cursor'=>$end<count($ranked)?$token.':'.$end:null,'now'=>time()]);
}

function p_reel_explore_where($uid){return p_discover_where($uid).' AND a.act=1'.p_reel_filter().p_reel_control_gate($uid);}
function p_discover_start($uid,$reels=false,$exploreMode=false) {
 global $db;
 rl('postdiscovery:'.$uid,12,60);
 // Bounded recent candidate pool. Ranking is frozen per session, but authorization is not.
 $u=(int)$uid;$now=time();$cut=$now-7*86400;$generation=$reels?p_reel_epoch($u):0;$unseen=$reels?p_reel_unseen($u,$generation):' AND NOT EXISTS(SELECT 1 FROM mv_post_views v WHERE v.post_id=p.id AND v.user_id='.$u.')';
 $sourcesOn=$reels&&p_reel_sources_enabled();$rankV2=$sourcesOn&&p_reel_ranker_enabled();$adapt=!$exploreMode&&$rankV2&&p_reel_session_enabled();$pageSize=$adapt?8:12;$rows=$sourcesOn?[]:q('SELECT p.id,p.pk,p.user_id,p.publish_at,p.like_c,p.cmt_c,p.save_c,p.share_c FROM (SELECT id FROM mv_posts WHERE publish_at BETWEEN ? AND ? AND deleted_at IS NULL AND archived=0 ORDER BY publish_at DESC,id DESC LIMIT 1000) recent JOIN mv_posts p ON p.id=recent.id JOIN users a ON a.id=p.user_id WHERE '.($exploreMode?p_reel_explore_where($u):p_reel_rank_where($u,$reels).($reels?p_reel_filter():'' )).$unseen,[$cut,$now])->fetchAll();
 // Affinity comes from the user's reactions to the 60 highest-ID posts still visible to them.
 $history=$reels?[]:q('SELECT DISTINCT t.tag FROM (SELECT r.post_id FROM mv_post_reacts r WHERE r.user_id=? ORDER BY r.post_id DESC LIMIT 60) recent JOIN mv_posts p ON p.id=recent.post_id JOIN users a ON a.id=p.user_id JOIN mv_post_tags t ON t.post_id=p.id WHERE '.p_vis($u).' LIMIT 60',[$u])->fetchAll(PDO::FETCH_COLUMN);
 $tags=[];$authors=[];if(!$reels){$affinity=q('SELECT p.user_id,COUNT(*) weight FROM (SELECT post_id FROM mv_post_reacts WHERE user_id=? ORDER BY post_id DESC LIMIT 60) recent JOIN mv_posts p ON p.id=recent.post_id JOIN users a ON a.id=p.user_id WHERE '.p_vis($u).' GROUP BY p.user_id',[$u])->fetchAll();foreach($affinity as $row)$authors[$row['user_id']]=min(2,.4*(int)$row['weight']);$saved=q('SELECT DISTINCT t.tag FROM (SELECT post_id FROM mv_post_saves WHERE user_id=? ORDER BY post_id DESC LIMIT 60) recent JOIN mv_posts p ON p.id=recent.post_id JOIN users a ON a.id=p.user_id JOIN mv_post_tags t ON t.post_id=p.id WHERE '.p_vis($u).' LIMIT 60',[$u])->fetchAll(PDO::FETCH_COLUMN);$history=array_slice(array_unique(array_merge($history,$saved)),0,120);}if($reels){$history=[];$watched=q('SELECT recent.post_id,p.user_id,recent.watch_ms,recent.duration_ms FROM (SELECT post_id,watch_ms,duration_ms FROM mv_post_reel_watches WHERE user_id=? AND generation=? AND updated>=UNIX_TIMESTAMP()-2592000 AND watch_ms>=1000 ORDER BY updated DESC LIMIT 60) recent JOIN mv_posts p ON p.id=recent.post_id JOIN users a ON a.id=p.user_id WHERE a.priv=0 AND p.audience=0 AND p.sensitive=0 AND '.p_vis($u).p_reel_filter(),[$u,$generation])->fetchAll();$weights=[];foreach($watched as $w){$weight=min(2,$w['watch_ms']/max(1,$w['duration_ms']));if($weight<.25)continue;$weights[$w['post_id']]=max($weights[$w['post_id']]??0,$weight);$authors[$w['user_id']]=min(3,($authors[$w['user_id']]??0)+$weight);}if($weights){$ph=implode(',',array_fill(0,count($weights),'?'));$history=q('SELECT DISTINCT tag FROM mv_post_tags WHERE post_id IN ('.$ph.') LIMIT 60',array_keys($weights))->fetchAll(PDO::FETCH_COLUMN);}}$interest=array_fill_keys($history,true);
 if($sourcesOn){
  $tracks=[];if(!empty($weights)){$ph=implode(',',array_fill(0,count($weights),'?'));$tracks=array_values(array_unique(p_reel_audio_keys(array_keys($weights),$u)));}
  if($rankV2){$profile=p_reel_rank_profile($u,$generation,$now);p_reel_control_profile($profile,$u);$history=array_keys($profile['tags']);$authors=$profile['authors'];$tracks=array_keys($profile['audio']);}
  $rows=p_reel_merge_sources(p_reel_candidate_sources($u,$generation,$now,$history,$authors,$tracks,$exploreMode));
 }
 if($rows&&$interest){$ids=array_column($rows,'id');$ph=implode(',',array_fill(0,count($ids),'?'));foreach(q('SELECT post_id,tag FROM mv_post_tags WHERE post_id IN ('.$ph.')',$ids)->fetchAll() as $t)if(isset($interest[$t['tag']]))$tags[$t['post_id']]=true;}
 foreach($rows as &$r){$age=max(0,($now-(int)$r['publish_at'])/3600);$eng=min(100000,(int)$r['like_c']+2*(int)$r['cmt_c']+3*(int)$r['save_c']+3*(int)$r['share_c']);$r['score']=($eng+4)/pow($age+2,1.5)+1/pow($age+2,.5)+(isset($tags[$r['id']])?1.5:0) +($authors[$r['user_id']]??0);$r['reason']=(isset($tags[$r['id']])||isset($authors[$r['user_id']])||in_array('interest',$r['sources']??[],true))?'interest':'recent';}unset($r);
 if($rankV2)p_reel_rank_rows($rows,$profile,p_reel_ranker_config(),$now,$u);
 $explore=$adapt&&p_reel_explore_enabled();if($explore)p_reel_explore_classify($rows,$u,$profile,$now);
 usort($rows,fn($a,$b)=>($b['score']<=>$a['score'])?:((int)$b['publish_at']<=>(int)$a['publish_at'])?:((int)$b['id']<=>(int)$a['id']));
 $ranked=[];$last=null;$run=0;$followCount=0;
 while($rows&&count($ranked)<120){if($sourcesOn){$eligible=[];foreach($rows as $idx=>$candidate)if(empty($candidate['followed'])||p_reel_follow_slot(count($ranked)%$pageSize,$followCount))$eligible[]=$idx;if(!$eligible)break;$i=$eligible[0];$reserved=false;if($explore&&p_reel_explore_slot(count($ranked)%$pageSize,false)){$best=-1;foreach($eligible as $idx)if(isset($rows[$idx]['explore_priority'])&&empty($rows[$idx]['followed'])&&($run<2||(string)$rows[$idx]['user_id']!==$last)&&$rows[$idx]['explore_priority']>$best){$i=$idx;$best=$rows[$idx]['explore_priority'];$reserved=true;}}if(!$reserved&&$run>=2&&(string)$rows[$i]['user_id']===$last)foreach($eligible as $idx)if((string)$rows[$idx]['user_id']!==$last){$i=$idx;break;}$r=$rows[$i];array_splice($rows,$i,1);$author=(string)$r['user_id'];$run=$author===$last?$run+1:1;$last=$author;$followCount+=!empty($r['followed'])?1:0;$ranked[]=['pk'=>$r['pk'],'reason'=>$r['reason']]+($reels?['ranker_version'=>$r['ranker_version']??1]:[])+($adapt?['session_adapt'=>1,'base_score'=>(float)$r['score'],'session_generation'=>$generation]:[])+($explore&&isset($r['explore_priority'])?['explore_priority'=>$r['explore_priority']]:[])+($reels&&isset($r['why_factors'])?['why_factors'=>$r['why_factors']]:[]);if(count($ranked)%$pageSize===0)$followCount=0;continue;}$i=0;if($run>=2&&(string)$rows[0]['user_id']===$last){while($i<count($rows)&&(string)$rows[$i]['user_id']===$last)$i++;if($i===count($rows))$i=0;}$r=$rows[$i];array_splice($rows,$i,1);$author=(string)$r['user_id'];$run=$author===$last?$run+1:1;$last=$author;$ranked[]=['pk'=>$r['pk'],'reason'=>$r['reason']]+($reels?['ranker_version'=>$r['ranker_version']??1]:[])+($adapt?['session_adapt'=>1,'base_score'=>(float)$r['score'],'session_generation'=>$generation]:[])+($explore&&isset($r['explore_priority'])?['explore_priority'=>$r['explore_priority']]:[])+($reels&&isset($r['why_factors'])?['why_factors'=>$r['why_factors']]:[]);}
 if($exploreMode){foreach($ranked as &$entry){$entry['explore_mode']=1;$entry['explore_generation']=$generation;}unset($entry);if(!$ranked)$ranked[]=['explore_mode'=>1,'explore_generation'=>$generation];}
 $token=bin2hex(random_bytes(16));$db->beginTransaction();q('SELECT id FROM users WHERE id=? FOR UPDATE',[$u]);if($reels&&$generation!==p_reel_epoch($u))err('Refresh Reels',409);
 // Keep only the most recent two prior sessions, plus this one.
 $old=q('SELECT token FROM mv_post_discovery WHERE user_id=? ORDER BY created DESC,token DESC',[$u])->fetchAll(PDO::FETCH_COLUMN);foreach(array_slice($old,2) as $t)q('DELETE FROM mv_post_discovery WHERE token=? AND user_id=?',[$t,$u]);
 q('INSERT INTO mv_post_discovery VALUES(?,?,?,?)',[$token,$u,$now,json_encode($ranked,JSON_THROW_ON_ERROR)]);$db->commit();
 out(['cursor'=>$token.':0','generation'=>$generation]);
}
// Explore uses the same bounded Phase 3 ranking, but freezes presentation order.
function p_reel_explore_session($uid,$token,&$generation=null){
 if(!is_string($token)||!preg_match('/^[a-f0-9]{32}$/D',$token))err('Invalid Explore session');
 $raw=q('SELECT ranked FROM mv_post_discovery WHERE token=? AND user_id=? AND created>=UNIX_TIMESTAMP()-1800',[$token,$uid])->fetchColumn();
 if($raw===false)err('Refresh Explore',404);
 $ranked=json_decode($raw,true,512,JSON_THROW_ON_ERROR);
 $generation=p_reel_epoch($uid);if(empty($ranked[0]['explore_mode'])||(int)$ranked[0]['explore_generation']!==$generation)err('Refresh Explore',404);
 return array_values(array_filter($ranked,fn($r)=>isset($r['pk'])));
}
function p_reel_explore_page($uid){
 rl('reelexplore:'.$uid,60,60);
 $cursor=$_GET['cursor']??'';if(!is_string($cursor)||!preg_match('/^([a-f0-9]{32}):([0-9]{1,3})$/D',$cursor,$m)||(int)$m[2]>120)err('Invalid Explore cursor');
 $ranked=p_reel_explore_session($uid,$m[1],$generation);$start=(int)$m[2];$anchor=$_GET['after']??null;
 if($anchor!==null){if(!is_string($anchor)||!preg_match('/^[A-Za-z0-9]{11}$/D',$anchor)||$start!==0)err('Invalid Explore anchor');$index=array_search($anchor,array_column($ranked,'pk'),true);if($index===false)err('Reel unavailable',404);$start=$index+1;}
 $rows=[];$i=$start;
 foreach(array_chunk(array_slice($ranked,$start),24) as $chunk){
  $keys=array_column($chunk,'pk');$ph=implode(',',array_fill(0,count($keys),'?'));
  $visible=q('SELECT '.p_select().' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.pk IN ('.$ph.') AND '.p_reel_explore_where($uid),$keys)->fetchAll();$by=array_column($visible,null,'pk');
  foreach($chunk as $entry){$i++;if(!isset($by[$entry['pk']]))continue;$row=$by[$entry['pk']];$row['why']=$entry['reason'];$rows[]=$row;if(count($rows)>=12)break 2;}
 }
 if($generation!==p_reel_epoch($uid))err('Refresh Explore',404);
 $items=p_profile_reel_cards($rows,$uid);foreach($items as &$item)$item['rank_token']=$m[1];unset($item);
 out(['items'=>$items,'cursor'=>$i<count($ranked)?$m[1].':'.$i:null,'generation'=>$generation,'context'=>'explore','now'=>time()]);
}
function p_discover_page($uid,$reels=false) {
 $cursor=$_GET['cursor']??'';if(!is_string($cursor)||!preg_match('/^([a-f0-9]{32}):(\d{1,3})$/D',$cursor,$m)||(int)$m[2]>120)err('Refresh For You',400);
 $s=q('SELECT ranked FROM mv_post_discovery WHERE token=? AND user_id=? AND created>=UNIX_TIMESTAMP()-1800',[$m[1],$uid])->fetchColumn();if($s===false){if($reels)out(['error'=>'Refresh For You','code'=>'stale_feed'],404);err('Refresh For You',404);}
 $ranked=json_decode($s,true,512,JSON_THROW_ON_ERROR);if(!empty($ranked[0]['explore_mode'])||($ranked&&$reels!==isset($ranked[0]['ranker_version'])))err('Invalid feed context',400);$start=(int)$m[2];if($reels&&!empty($ranked[0]['session_adapt']))p_reel_session_page($uid,$m[1],$start);$remaining=array_slice($ranked,$start);if(!$remaining)out(['items'=>[],'cursor'=>null,'now'=>time()]);
 $u=(int)$uid;$rows=[];$i=$start;$sourcesOn=$reels&&p_reel_sources_enabled();$followCount=0;$unseen=$reels?p_reel_unseen($u,p_reel_epoch($u)):' AND NOT EXISTS(SELECT 1 FROM mv_post_views v WHERE v.post_id=p.id AND v.user_id='.$u.')';
 // Revalidate only the next small window; continue through revoked/seen items
 // until the page is full or the bounded ranked list is exhausted.
 foreach(array_chunk($remaining,24) as $chunk){
  $keys=array_column($chunk,'pk');$ph=implode(',',array_fill(0,count($keys),'?'));
  $visible=q('SELECT '.p_select().($sourcesOn?','.p_reel_follow_expr($u).' followed':'').' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.pk IN ('.$ph.') AND '.p_reel_rank_where($u,$reels) .($reels?p_reel_filter():'').$unseen,$keys)->fetchAll();
  $by=array_column($visible,null,'pk');
  foreach($chunk as $r){$i++;if(!isset($by[$r['pk']]))continue;$row=$by[$r['pk']];if($sourcesOn){if(!empty($row['followed'])){if(!p_reel_follow_slot(count($rows),$followCount))continue;$followCount++;}unset($row['followed']);}$row['why']=$r['reason'];$rows[]=$row;if(count($rows)>=12)break 2;}
 }

 $items=$reels?p_reel_cards($rows,$u):p_cards($rows,$u);if($reels)foreach($items as &$item)$item['rank_token']=$m[1];unset($item);
 out(['items'=>$items,'cursor'=>$i<count($ranked)?$m[1].':'.$i:null,'now'=>time()]);
}

function p_home_following($a,$u){$where='';$u=(int)$u;
    if($a==='p_feed'||$a==='p_feed_new'||$a==='p_close_feed'){$where.=" AND (p.user_id=$u OR EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=$u AND f.followee_id=p.user_id AND f.status=1) OR EXISTS(SELECT 1 FROM mv_post_collabs c JOIN users cu ON cu.id=c.user_id WHERE c.post_id=p.id AND ".p_collab_active()." AND (cu.id=$u OR EXISTS(SELECT 1 FROM follows cf WHERE cf.follower_id=$u AND cf.followee_id=cu.id AND cf.status=1))))";}
    if($a==='p_close_feed')$where.=' AND p.audience=2';
 return $where;
}
function p_feed_exclusions($a,$u){$where='';$u=(int)$u;
    if(in_array($a,['p_feed','p_feed_new','p_explore','p_tag','p_close_feed','p_reels_recent','p_search_posts'],true))$where.=" AND NOT EXISTS(SELECT 1 FROM mv_post_mutes m WHERE m.user_id=$u AND m.peer_id=p.user_id) AND NOT EXISTS(SELECT 1 FROM mv_post_hidden h WHERE h.user_id=$u AND h.post_id=p.id) AND NOT EXISTS(SELECT 1 FROM mv_post_collabs c JOIN users cu ON cu.id=c.user_id WHERE c.post_id=p.id AND ".p_collab_active()." AND EXISTS(SELECT 1 FROM mv_post_mutes cm WHERE cm.user_id=$u AND cm.peer_id=cu.id))";
 return $where;
}
function p_home_restore($uid){
 rl('homerestore:'.$uid,60,60);$mode=$_GET['mode']??'';if(!in_array($mode,['p_feed','p_for_you','p_close_feed'],true))err('Invalid feed');
 $raw=$_GET['keys']??'';if(!is_string($raw)||strlen($raw)>143)err('Invalid restore keys');
 $keys=explode(',',$raw);if(count($keys)>12||count(array_unique($keys))!==count($keys))err('Invalid restore keys');
 foreach($keys as $key)if(!preg_match('/^[A-Za-z0-9]{11}$/D',$key))err('Invalid restore key');
 $where=$mode==='p_for_you'?p_discover_where($uid):p_vis($uid).p_home_following($mode,$uid).p_feed_exclusions($mode,$uid);
 $ph=implode(',',array_fill(0,count($keys),'?'));$rows=q('SELECT '.p_select().' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.pk IN ('.$ph.') AND '.$where,$keys)->fetchAll();$by=array_column($rows,null,'pk');$ordered=[];foreach($keys as $key)if(isset($by[$key]))$ordered[]=$by[$key];
 out(['items'=>p_cards($ordered,$uid)]);
}
// Optional Reel-only fallback. Disjoint time bands share a frozen session anchor.
function p_reel_widen_enabled(){return (string)q("SELECT v FROM settings WHERE k='mv_reel_feed_widen'")->fetchColumn()==='1';}
function p_reel_stage_bounds($stage,$anchor){
 switch($stage){
  case 'recent':return [max(0,$anchor-604800),$anchor+1];
  case 'older14':return [max(0,$anchor-1209600),max(0,$anchor-604800)];
  case 'older30':return [max(0,$anchor-2592000),max(0,$anchor-1209600)];
  case 'all':return [0,max(0,$anchor-2592000)];
  case 'rewatch':return [0,$anchor+1];
  default:return null;
 }
}
function p_reel_fallback($uid){
 if(!p_reel_widen_enabled())err('Reel feed widening is unavailable',503);
 rl('reelfallback:'.$uid,90,60);
 $now=time();$raw=$_GET['anchor']??(string)$now;
 if(!is_string($raw)||!preg_match('/^[1-9][0-9]{0,9}$/D',$raw)||($anchor=(int)$raw)>$now)err('Invalid reel feed anchor');
 $stage=$_GET['stage']??'';$bounds=p_reel_stage_bounds($stage,$anchor);
 if($bounds===null)err('Invalid reel feed stage');
 $cursor=$_GET['cursor']??'';if(!is_string($cursor)||($cursor!==''&&!preg_match('/^[0-9]{1,10}:[A-Za-z0-9]{11}$/D',$cursor)))err('Invalid reel feed cursor');
 [$t,$id]=p_cursor($cursor);$u=(int)$uid;$generation=p_reel_epoch($u);
 $where=p_discovery_public_where($u).p_reel_filter().p_reel_control_gate($u);
 // A reset starts a new recommendation generation. Within it, older unseen
 // means no meaningful watch recorded, including short completed clips.
 $watch="rw.user_id=$u AND rw.post_id=p.id AND rw.generation=$generation";
 if($stage==='rewatch'){
  $where.=" AND EXISTS(SELECT 1 FROM mv_post_reel_watches rw WHERE $watch AND rw.watch_ms>=rw.duration_ms*.8 AND rw.updated<=UNIX_TIMESTAMP()-259200)"
     ." AND NOT EXISTS(SELECT 1 FROM mv_post_reel_watches rw WHERE $watch AND rw.watch_ms>0 AND rw.updated>UNIX_TIMESTAMP()-259200)";
 }else{
  $where.=" AND NOT EXISTS(SELECT 1 FROM mv_post_reel_watches rw WHERE $watch AND (rw.watch_ms>=1000 OR rw.watch_ms>=rw.duration_ms*.8))";if(p_reel_diversity_enabled())$where.=p_reel_seen_gate($u,$generation);
 }
 $rows=q('SELECT '.p_select().' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE '.$where.' AND p.publish_at>=? AND p.publish_at<? AND (p.publish_at<? OR (p.publish_at=? AND p.id<?)) ORDER BY p.publish_at DESC,p.id DESC LIMIT 13',[$bounds[0],$bounds[1],$t,$t,$id])->fetchAll();
 $more=count($rows)>12;if($more)array_pop($rows);$last=end($rows);$next=$more?$last['publish_at'].':'.$last['pk']:null;
 foreach($rows as &$row)$row['reel_rewatch']=$stage==='rewatch';unset($row);
 out(['items'=>p_reel_cards($rows,$u),'cursor'=>$next,'anchor'=>$anchor,'stage'=>$stage,'now'=>$now]);
}
function p_feed($a,$uid){out(p_feed_page($a,$uid));}
function p_search_term($raw){
 if(!is_string($raw)||strlen($raw)>480||!mb_check_encoding($raw,'UTF-8'))err('Invalid search');
 $term=trim(preg_replace('/[\p{Z}\s]+/u',' ',$raw)??'');if(mb_strlen($term)>80)err('Search up to 80 characters');return $term;
}
function p_discovery_public_where($uid){return p_vis($uid).' AND a.priv=0 AND p.audience=0 AND p.sensitive=0 AND a.act=1'.p_feed_exclusions('p_explore',$uid);}
function p_search_prefix($term){return str_replace(['!','%','_'],['!!','!%','!_'],$term).'%';}
// Bounded account discovery: relevance dominates relationship signals.
function p_ranked_accounts($uid,$term){
 $term=mb_strtolower(ltrim($term,'@'),'UTF-8');if($term==='')return [];
 $esc=fn($x)=>str_replace(['!','%','_'],['!!','!%','!_'],$x);
 $like='%'.$esc($term).'%';$prefix=$esc($term).'%';
 $fuzzy=preg_match('/^[a-z0-9_.]{3,20}$/D',$term)===1;
 $first=$fuzzy?$esc($term[0]).'%':$prefix;
 $second=$fuzzy?$esc($term[1]).'%':$prefix;
 $rows=q("SELECT a.id,a.username,a.name,a.avatar,a.priv,COALESCE((SELECT status+1 FROM follows WHERE follower_id=? AND followee_id=a.id),0) rel,COALESCE((SELECT status+1 FROM follows WHERE follower_id=a.id AND followee_id=?),0) incoming_rel FROM users a WHERE a.act=1 AND a.id<>? AND (a.username LIKE ? ESCAPE '!' OR a.name LIKE ? ESCAPE '!' OR a.username LIKE ? ESCAPE '!' OR a.username LIKE ? ESCAPE '!') AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=? AND b.blocked=a.id) OR (b.blocked=? AND b.blocker=a.id)) ORDER BY (a.username=?) DESC,(a.username LIKE ? ESCAPE '!') DESC,(a.name LIKE ? ESCAPE '!') DESC,(a.username LIKE ? ESCAPE '!' OR a.name LIKE ? ESCAPE '!') DESC,a.username LIMIT 300",[$uid,$uid,$uid,$like,$like,$first,$second,$uid,$uid,$term,$prefix,$prefix,$like,$like])->fetchAll();
 $ranked=[];foreach($rows as $a){
  $un=strtolower($a['username']);$name=mb_strtolower($a['name'],'UTF-8');$score=0;
  if($un===$term)$score=1000;elseif(str_starts_with($un,$term))$score=800;elseif($name===$term)$score=760;elseif(str_starts_with($name,$term))$score=700;elseif(str_contains($un,$term))$score=600;elseif(str_contains($name,$term))$score=500;
  elseif($fuzzy){$d=min(levenshtein($term,$un),levenshtein($term,substr($un,0,strlen($term))));if($d<= (strlen($term)>=6?2:1))$score=350-$d*50;}
  if(!$score)continue;
  $a['_rank']=$score+((int)$a['rel']===2?20:0)+((int)$a['incoming_rel']===2?10:0);$ranked[]=$a;
 }
 usort($ranked,fn($a,$b)=>($b['_rank']<=>$a['_rank'])?:strcmp($a['username'],$b['username'])?:($a['id']<=>$b['id']));
 return array_map(function($a){unset($a['_rank']);return $a;},array_slice($ranked,0,60));
}
function p_reel_search($uid){
 if(!p_reels_enabled())err('Reels unavailable',503);rl('reelsearch:'.$uid,60,60);
 $term=p_search_term($_GET['q']??'');$mode=$_GET['mode']??'';$cursor=$_GET['cursor']??'';
 if(!is_string($cursor)||strlen($cursor)>260||!in_array($mode,['reels','tag','hashtags','audio','accounts'],true))err('Invalid search');
 $where=p_discovery_public_where($uid).p_reel_filter();$args=[];$items=[];$next=null;
 if($mode==='reels'||$mode==='tag'){
  if($mode==='tag'){$tag=mb_strtolower(ltrim($term,'#'));if(!preg_match('/^[\p{L}\p{M}\p{N}_]{1,60}$/uD',$tag))err('Invalid hashtag');$where.=' AND EXISTS(SELECT 1 FROM mv_post_tags h WHERE h.post_id=p.id AND h.tag=?)';$args[]=$tag;}
  else{if(mb_strlen($term)<2)out(['items'=>[],'cursor'=>null,'now'=>time()]);$where.=' AND p.publish_at>=UNIX_TIMESTAMP()-2592000 AND (LOCATE(?,p.caption)>0 OR EXISTS(SELECT 1 FROM mv_post_tags h WHERE h.post_id=p.id AND h.tag=?))';$args[]=$term;$args[]=mb_strtolower(ltrim($term,'#'));}
  if($cursor!==''&&!preg_match('/^[0-9]{1,10}:[A-Za-z0-9]{11}$/D',$cursor))err('Invalid search cursor');[$at,$id]=p_cursor($cursor);
  $rows=q('SELECT '.p_select().' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE '.$where.' AND (p.publish_at<? OR (p.publish_at=? AND p.id<?)) ORDER BY p.publish_at DESC,p.id DESC LIMIT 13',array_merge($args,[$at,$at,$id]))->fetchAll();
  $more=count($rows)>12;if($more)array_pop($rows);$last=end($rows);out(['items'=>p_profile_reel_cards($rows,$uid),'cursor'=>$more?$last['publish_at'].':'.$last['pk']:null,'now'=>time()]);
 }
 if($mode==='hashtags'){
  $tag=mb_strtolower(ltrim($term,'#'));if($tag!==''&&!preg_match('/^[\p{L}\p{M}\p{N}_]{1,60}$/uD',$tag))out(['items'=>[],'cursor'=>null]);
  if($cursor!==''&&!preg_match('/^[\p{L}\p{M}\p{N}_]{1,60}$/uD',$cursor))err('Invalid search cursor');
  $rows=q("SELECT DISTINCT h.tag FROM mv_post_tags h JOIN mv_posts p ON p.id=h.post_id JOIN users a ON a.id=p.user_id WHERE h.tag LIKE ? ESCAPE '!' AND h.tag>? AND ".p_discovery_public_where($uid).' ORDER BY h.tag LIMIT 13',[p_search_prefix($tag),$cursor])->fetchAll();
  $more=count($rows)>12;if($more)array_pop($rows);$last=end($rows);out(['items'=>$rows,'cursor'=>$more?$last['tag']:null]);
 }
 if($mode==='accounts'){
  if($term==='')out(['items'=>[],'cursor'=>null]);
  if($cursor!==''&&!preg_match('/^a:(?:12|24|36|48)$/D',$cursor))err('Invalid search cursor');
  $offset=$cursor===''?0:(int)substr($cursor,2);$rows=p_ranked_accounts($uid,$term);
  $items=array_slice($rows,$offset,12);out(['items'=>$items,'cursor'=>count($rows)>$offset+12?'a:'.($offset+12):null]);
 }
 // Catalogue is bounded to 500 approved tracks. Original sources are paged
 // separately in descending publish order and never expose storage paths.
 if($cursor===''||preg_match('/^c:[0-9]{1,3}$/D',$cursor)){
  $offset=$cursor===''?0:(int)substr($cursor,2);if($offset>500)err('Invalid search cursor');
  $tracks=array_values(array_filter(p_music_library(),fn($v)=>$term===''||mb_stripos($v['title'],$term,0,'UTF-8')!==false||mb_stripos($v['artist'],$term,0,'UTF-8')!==false));
  usort($tracks,fn($a,$b)=>strcmp($a['id'],$b['id']));
  foreach(array_slice($tracks,$offset,12) as $v)$items[]=['id'=>'catalogue:'.$v['id'],'title'=>$v['title'],'creator'=>$v['artist'],'kind'=>'catalogue'];
  if(count($items)===12)out(['items'=>$items,'cursor'=>$offset+12<count($tracks)?'c:'.($offset+12):'o:']);
  $cursor='o:';
 }
 if(!preg_match('/^o:(?:[0-9]{1,10}:[A-Za-z0-9]{11})?$/D',$cursor))err('Invalid search cursor');[$at,$id]=p_cursor(substr($cursor,2));$limit=13-count($items);
 $where.=' AND p.publish_at>=UNIX_TIMESTAMP()-2592000 AND NOT EXISTS(SELECT 1 FROM mv_post_music mu WHERE mu.post_id=p.id) AND NOT EXISTS(SELECT 1 FROM mv_post_audio_uses x WHERE x.post_id=p.id)';
 if($term!==''){$where.=" AND (LOCATE(?,CONCAT('Original audio - @',a.username))>0 OR LOCATE(?,a.name)>0)";$args=[$term,$term];}
 $rows=q('SELECT p.pk,p.publish_at,a.username FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE '.$where.' AND (p.publish_at<? OR (p.publish_at=? AND p.id<?)) ORDER BY p.publish_at DESC,p.id DESC LIMIT '.$limit,array_merge($args,[$at,$at,$id]))->fetchAll();
 $more=count($rows)===$limit;if($more)array_pop($rows);$last=end($rows);foreach($rows as $v)$items[]=['id'=>'original:'.$v['pk'],'title'=>'Original audio - @'.$v['username'],'creator'=>$v['username'],'kind'=>'original'];
 out(['items'=>$items,'cursor'=>$more?'o:'.$last['publish_at'].':'.$last['pk']:null]);
}
function p_search_trending($uid,$reels=false){
 // Bounded sample, not an all-time global ranking. Aggregate only authorized rows.
 $where=p_discovery_public_where($uid).($reels?p_reel_filter():'');
 return q('SELECT h.tag,COUNT(*) posts FROM (SELECT p.id FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE '.$where.' AND p.publish_at>UNIX_TIMESTAMP()-604800 ORDER BY p.publish_at DESC,p.id DESC LIMIT 500) recent JOIN mv_post_tags h ON h.post_id=recent.id GROUP BY h.tag ORDER BY posts DESC,h.tag ASC LIMIT 12')->fetchAll();
}
function p_feed_page($a,$uid) {
    [$t,$id]=p_cursor($_GET['cursor']??'');$u=(int)$uid;$where=p_vis($u);$params=[];
    $discover=in_array($a,['p_explore','p_tag','p_reels_recent','p_search_posts'],true);if($a==='p_reels_recent'){$where.=' AND a.act=1'.p_reel_filter().p_reel_control_gate($u);if(p_reel_diversity_enabled())$where.=p_reel_seen_gate($u,p_reel_epoch($u));}
    if($discover){$where.=' AND a.priv=0 AND p.audience=0 AND p.sensitive=0';if($a==='p_tag'){$tag=p_text($_GET['tag']??'',60);$where.=' AND EXISTS(SELECT 1 FROM mv_post_tags h WHERE h.post_id=p.id AND h.tag=?)';$params[]=mb_strtolower($tag);}}
    if($a==='p_search_posts'){$term=p_search_term($_GET['q']??'');if(mb_strlen($term)<2)return ['items'=>[],'cursor'=>null,'now'=>time()];$where.=' AND a.act=1 AND p.publish_at>UNIX_TIMESTAMP()-2592000 AND LOCATE(?,p.caption)>0';$params[]=$term;}
    $where.=p_home_following($a,$u);
    if($a==='p_user'){$name=p_text($_GET['u']??'',20);$mode=$_GET['kind']??'all';if(!in_array($mode,['all','reels','quotes'],true))err('Invalid profile tab');$where.=' AND '.p_profile_gate($u).' AND (a.username=? OR EXISTS(SELECT 1 FROM mv_post_collabs c JOIN users cu ON cu.id=c.user_id WHERE c.post_id=p.id AND '.p_collab_active().' AND cu.username=?))';$params[]=$name;$params[]=$name;$params[]=$name;if($mode==='reels'){$where.=' AND a.username=? AND '.p_discovery_public_where($u).p_reel_filter();$params[]=$name;if(!p_reels_enabled())$where.=' AND 1=0';}if($mode==='quotes')$where.=' AND EXISTS(SELECT 1 FROM mv_post_quotes z WHERE z.post_id=p.id)';}
    if($a==='p_tagged'){$name=p_text($_GET['u']??'',20);$where.=' AND '.p_profile_gate($u);$params[]=$name;$where.=" AND p.sensitive=0 AND EXISTS(SELECT 1 FROM mv_post_media m JOIN mv_post_media_tags mt ON mt.media_id=m.id JOIN users t ON t.id=mt.user_id LEFT JOIN mv_post_media_tag_details td ON td.media_id=mt.media_id AND td.user_id=mt.user_id WHERE m.post_id=p.id AND t.username=? AND t.act=1 AND (t.priv=0 OR t.id=$u) AND COALESCE(td.status,1)=1 AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=$u AND b.blocked=t.id) OR (b.blocker=t.id AND b.blocked=$u) OR (b.blocker=p.user_id AND b.blocked=t.id) OR (b.blocker=t.id AND b.blocked=p.user_id)))";$params[]=$name;}
    if($a==='p_saved'){$where.=" AND EXISTS(SELECT 1 FROM mv_post_saves s WHERE s.user_id=$u AND s.post_id=p.id)";if(isset($_GET['collection'])&&$_GET['collection']!==''){$c=p_collection($_GET['collection'],$uid);$where.=' AND EXISTS(SELECT 1 FROM mv_post_collection_items ci WHERE ci.user_id=? AND ci.collection_id=? AND ci.post_id=p.id)';$params[]=$uid;$params[]=$c['id'];}}
    if($a==='p_manage'){$mode=$_GET['mode']??'archive';if(!in_array($mode,['archive','deleted','scheduled'],true))err('Invalid view');$where="p.user_id=$u AND ".($mode==='deleted'?'p.deleted_at IS NOT NULL AND p.deleted_at>=UNIX_TIMESTAMP()-2592000':($mode==='scheduled'?'p.deleted_at IS NULL AND p.publish_at>UNIX_TIMESTAMP() AND p.archived=0':'p.deleted_at IS NULL AND (p.archived=1 OR p.expires<=UNIX_TIMESTAMP())'));}
    $where.=p_feed_exclusions($a,$u);
    if($a==='p_feed_new'){$since=(int)($_GET['since']??0);$boundary=$_GET['boundary']??'';$id=PHP_INT_MAX;if(is_string($boundary)&&preg_match('/^[A-Za-z0-9]{11}$/D',$boundary)){$found=q('SELECT id FROM mv_posts WHERE pk=? AND publish_at=?',[$boundary,$since])->fetchColumn();if($found)$id=(int)$found;}return ['new'=>(bool)q('SELECT 1 FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE '.$where.' AND (p.publish_at>? OR (p.publish_at=? AND p.id>?)) LIMIT 1',array_merge($params,[$since,$since,$id]))->fetchColumn()];}
    $sort='p.publish_at';if($a==='p_user'){$profileId=(int)q('SELECT id FROM users WHERE username=?',[p_text($_GET['u']??'',20)])->fetchColumn();$sort=$mode==='reels'?p_profile_reel_sort():'CASE WHEN p.pinned_at IS NOT NULL THEN 9000000000 WHEN p.user_id='.$profileId.' THEN COALESCE((SELECT 5000000000+g.rank_no FROM mv_post_grid_order g WHERE g.post_id=p.id),p.publish_at) ELSE p.publish_at END';}
    $rows=q('SELECT '.p_select().',('.$sort.') sort_value FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE '.$where.' AND ('.$sort.'<? OR ('.$sort.'=? AND p.id<?)) ORDER BY '.$sort.' DESC,p.id DESC LIMIT 13',array_merge($params,[$t,$t,$id]))->fetchAll();
    $more=count($rows)>12;if($more)array_pop($rows);$last=end($rows);$next=$more?$last['sort_value'].':'.$last['pk']:null;foreach($rows as &$row)unset($row['sort_value']);unset($row);return ['items'=>$a==='p_user'&&$mode==='reels'?p_profile_reel_cards($rows,$uid):($a==='p_reels_recent'?p_reel_cards($rows,$uid):p_cards($rows,$uid)),'cursor'=>$next,'now'=>time()];
}

// Optional private progressive MP4 variants; never transcode during an HTTP read.
function p_reel_variants_enabled(){return defined('MV_REEL_VARIANTS')&&MV_REEL_VARIANTS===true;}
function p_reel_variant_path($name,$quality,$create=false){
 if(!preg_match('/^[a-f0-9]{32}\.mp4$/D',$name)||!in_array($quality,['low','medium'],true))throw new RuntimeException('Invalid variant');
 $dir=p_dir().'/.reel-variants-v1';
 if(is_link($dir))throw new RuntimeException('Variant storage symlink denied');
 if(!is_dir($dir)){if(!$create)return null;if(!mkdir($dir,0700)&&!is_dir($dir))throw new RuntimeException('Variant storage unavailable');}
 $file=$dir.'/'.substr($name,0,32).'-'.$quality.'.mp4';
 if(is_link($file))throw new RuntimeException('Variant symlink denied');
 return $file;
}
function p_reel_variant_available($name,$quality){
 $path=p_reel_variant_path($name,$quality);return $path&&is_file($path)&&filesize($path)>0?$path:null;
}
function p_reel_cards($rows,$uid){
 $cards=p_cards($rows,$uid);if(!$cards)return $cards;
 // Cards deliberately omit internal user_id. Map from the already-authorized rows.
 $authors=array_values(array_unique(array_column($rows,'user_id')));$ph=implode(',',array_fill(0,count($authors),'?'));
 $follows=array_column(q('SELECT followee_id,status FROM follows WHERE follower_id=? AND followee_id IN ('.$ph.')',array_merge([$uid],$authors))->fetchAll(),'status','followee_id');$owners=array_column($rows,'user_id','pk');
 foreach($cards as &$card){$owner=(int)$owners[$card['pk']];$card['reel_creator_id']=$owner;$card['reel_follow_rel']=isset($follows[$owner])?(int)$follows[$owner]+1:0;$card['reel_followed']=$card['reel_follow_rel']===2;}unset($card);
 if(p_reel_controls_enabled()){$ids=array_column($rows,'id');$ph=implode(',',array_fill(0,count($ids),'?'));$topics=[];foreach(q('SELECT t.post_id,t.tag FROM mv_post_tags t JOIN mv_posts p ON p.id=t.post_id JOIN users a ON a.id=p.user_id WHERE t.post_id IN ('.$ph.') AND '.p_discovery_public_where($uid).p_reel_filter().' ORDER BY t.post_id,t.tag',$ids)->fetchAll() as $r)$topics[$r['post_id']][]=$r['tag'];$byPk=array_column($rows,'id','pk');foreach($cards as &$card)$card['reel_topics']=array_slice($topics[$byPk[$card['pk']]]??[],0,12);unset($card);}
 if(!p_reel_meta_enabled())return $cards;
 $keys=array_column($rows,'id');if(count($keys)>12)return $cards;$ph=implode(',',array_fill(0,count($keys),'?'));
 $meta=q('SELECT p.pk,m.file,r.duration_ms,r.width,r.height,r.bytes,r.moov_first FROM mv_posts p JOIN users a ON a.id=p.user_id JOIN mv_post_media m ON m.post_id=p.id AND m.pos=0 JOIN mv_post_reel_meta r ON r.post_id=p.id WHERE p.id IN ('.$ph.') AND r.duration_ms>=250 AND '.p_discovery_public_where($uid).p_reel_filter(),$keys)->fetchAll();
 $variants=p_reel_variants_enabled();$by=[];foreach($meta as $r){$qualities=['original'];if($variants)foreach(['low','medium'] as $quality)if(p_reel_variant_available($r['file'],$quality))$qualities[]=$quality;$by[$r['pk']]=['qualities'=>$qualities,'duration_ms'=>(int)$r['duration_ms'],'width'=>(int)$r['width'],'height'=>(int)$r['height'],'bytes'=>(int)$r['bytes'],'moov_first'=>(bool)$r['moov_first'],'url'=>'api.php?a=p_media&pk='.$r['pk'].'&pos=0&v=feed&account='.(int)$uid.'&reel=1'];}
 foreach($cards as &$card)if(isset($by[$card['pk']]))$card['reel_sources']=$by[$card['pk']];unset($card);return $cards;
}
// Public-only single-video links. Reuse discovery visibility for all callers.
function p_reel_link_row($pk,$uid){
 if(!p_reels_enabled()||!is_string($pk)||!preg_match('/^[A-Za-z0-9]{11}$/D',$pk))err('Reel unavailable',404);
 $row=q('SELECT '.p_select().' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.pk=? AND '.p_discovery_public_where($uid).p_reel_filter(),[$pk])->fetch();
 if(!$row)err('Reel unavailable',404);return $row;
}
function p_profile_reel_sort(){return 'CASE WHEN p.pinned_at IS NOT NULL THEN 9000000000 ELSE p.publish_at END';}
function p_profile_reel_cards($rows,$uid){
 $counts=array_column($rows,'view_c','pk');$cards=p_reel_cards($rows,$uid);
 foreach($cards as &$card)$card['reel_view_count']=max(0,(int)($counts[$card['pk']]??0));unset($card);return $cards;
}
// Continue from an authorized public source in the same creator's grid order.
function p_reel_profile($uid){
 rl('reelprofile:'.$uid,60,60);$anchor=p_reel_link_row($_GET['pk']??'',$uid);
 $boundary=isset($_GET['cursor'])?p_reel_link_row($_GET['cursor'],$uid):$anchor;
 if((int)$anchor['user_id']!==(int)$boundary['user_id'])err('Reel unavailable',404);
 $sort=p_profile_reel_sort();$at=$boundary['pinned_at']!==null?9000000000:(int)$boundary['publish_at'];
 $rows=q('SELECT '.p_select().' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.user_id=? AND '.p_discovery_public_where($uid).p_reel_filter().' AND ('.$sort.'<? OR ('.$sort.'=? AND p.id<?)) ORDER BY '.$sort.' DESC,p.id DESC LIMIT 13',[$anchor['user_id'],$at,$at,$boundary['id']])->fetchAll();
 $more=count($rows)>12;if($more)array_pop($rows);$last=end($rows);
 out(['items'=>p_profile_reel_cards($rows,$uid),'cursor'=>$more?$last['pk']:null,'generation'=>p_reel_epoch($uid),'creator'=>$anchor['username']]);
}
function p_reel_get($uid){
 $row=p_reel_link_row($_GET['pk']??'', $uid);
 if(isset($_GET['explore'])){$token=$_GET['explore'];$ranked=p_reel_explore_session($uid,$token,$generation);if(!in_array($row['pk'],array_column($ranked,'pk'),true)||!q('SELECT 1 FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.id=? AND '.p_reel_explore_where($uid),[$row['id']])->fetchColumn()||$generation!==p_reel_epoch($uid))err('Reel unavailable',404);$row['rank_token']=$token;}
 if(isset($_GET['feed'])){if(!p_reel_tabs_enabled())err('Reel feeds unavailable',503);if(!q('SELECT 1 FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.id=? AND '.p_reel_social_where($uid,$_GET['feed']),[$row['id']])->fetchColumn())err('Reel unavailable',404);}
 out(p_reel_cards([$row],$uid)[0]);
}
function p_reel_sources($uid){
 if(!p_reels_enabled())err('Reels are temporarily unavailable',503);
 rl('reelsources:'.$uid,180,60);
 $pk=$_GET['pk']??'';if(!is_string($pk)||!preg_match('/^[A-Za-z0-9]{11}$/D',$pk))err('Reel unavailable',404);
 $file=q('SELECT m.file FROM mv_posts p JOIN users a ON a.id=p.user_id JOIN mv_post_media m ON m.post_id=p.id AND m.pos=0 WHERE p.pk=? AND '.p_discovery_public_where($uid).p_reel_filter(),[$pk])->fetchColumn();
 if(!$file)err('Reel unavailable',404);
 $qualities=['original'];if(p_reel_variants_enabled())foreach(['low','medium'] as $quality)if(p_reel_variant_available($file,$quality))$qualities[]=$quality;
 out(['qualities'=>$qualities]);
}
function p_reel_variant_done($name,$create=false){
 $path=p_reel_variant_path($name,'low',$create);if(!$path)return null;$done=dirname($path).'/'.substr($name,0,32).'.done';if(is_link($done))throw new RuntimeException('Variant marker symlink denied');return $done;
}
function p_reel_variant_gc($name){
 if(!str_ends_with($name,'.mp4'))return;
 $done=p_reel_variant_done($name);if($done&&file_exists($done)&&(!is_file($done)||!@unlink($done)))throw new RuntimeException('Variant marker unlink failed');
 foreach(['low','medium'] as $quality){$path=p_reel_variant_path($name,$quality);if($path&&file_exists($path)&&(!is_file($path)||!@unlink($path)))throw new RuntimeException('Variant unlink failed');}
}
// Explicit operator smoke test, never invoked by HTTP capability discovery.
function p_reel_capabilities_cli(){
 if(PHP_SAPI!=='cli')throw new RuntimeException('CLI only');
 $result=['renderer_configured'=>p_reel_renderer(),'variants_configured'=>p_reel_variants_enabled(),'captions_configured'=>p_reel_caption_font(),'asr_configured'=>p_reel_asr(),'avc_aac'=>false,'faststart'=>false,'drawtext'=>false];
 if(!$result['renderer_configured'])return $result;
 $lock=fopen(p_dir().'/.reel-render.lock','c');if(!$lock||!flock($lock,LOCK_EX|LOCK_NB)){if(is_resource($lock))fclose($lock);throw new RuntimeException('Renderer busy');}
 $dir=p_dir().'/.render-'.bin2hex(random_bytes(16));$out=$dir.'/probe.mp4';
 try{if(!mkdir($dir,0700))throw new RuntimeException('Probe storage unavailable');$deadline=microtime(true)+15;
  p_reel_process([MV_REEL_FFMPEG,'-nostdin','-hide_banner','-loglevel','error','-max_alloc','67108864','-filter_threads','1','-f','lavfi','-i','color=c=black:s=64x64:r=10:d=1','-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-t','1','-c:v','libx264','-threads','2','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart','-fs','1000000',$out],$deadline);
  $meta=p_reel_meta_read($out);$probe=p_reel_probe($out,'mov',$deadline);$result['avc_aac']=!!($meta&&$probe['video']&&$probe['audio']&&$probe['duration']>=.9&&$probe['duration']<=1.2);$result['faststart']=!!($meta&&$meta['moov_first']);
  $filters=p_reel_process([MV_REEL_FFMPEG,'-hide_banner','-filters'],$deadline);$result['drawtext']=preg_match('/\bdrawtext\s/',$filters)===1;
  return $result;
 }finally{if(is_file($out))@unlink($out);if(is_dir($dir))@rmdir($dir);flock($lock,LOCK_UN);fclose($lock);}
}
// CLI caller must have explicitly approved DB and processing environment.
function p_reel_make_variants($pk,$batchDeadline=null){
 global $db;
 if(PHP_SAPI!=='cli'||!p_reel_variants_enabled()||!p_reel_renderer())throw new RuntimeException('Variant generation unavailable');
 if(!is_string($pk)||!preg_match('/^[A-Za-z0-9]{11}$/D',$pk))throw new InvalidArgumentException('Invalid Reel key');
 $row=q('SELECT p.id,m.file FROM mv_posts p JOIN users a ON a.id=p.user_id JOIN mv_post_media m ON m.post_id=p.id AND m.pos=0 WHERE p.pk=? AND a.priv=0 AND p.audience=0 AND p.sensitive=0 AND '.p_vis(0).p_reel_filter(),[$pk])->fetch();if(!$row)return [];
 $source=p_path($row['file']);if(!is_file($source)||filesize($source)>24000000)return [];
 $lock=fopen(p_dir().'/.reel-render.lock','c');if(!$lock||!flock($lock,LOCK_EX|LOCK_NB)){if(is_resource($lock))fclose($lock);throw new RuntimeException('Renderer busy');}
 $result=[];$temp=null;$deadline=min(microtime(true)+75,$batchDeadline??PHP_FLOAT_MAX);
 try{
  $duration=p_mp4_duration($source);if($duration<.25||$duration>120)return [];
  $probe=p_reel_probe($source,'mov',$deadline);$v=$probe['video'];if(!$v||($v['width']??0)<2||($v['height']??0)<2||$v['width']>3840||$v['height']>3840)return [];
  foreach(['low'=>[360,640,350,500,64],'medium'=>[540,960,700,900,96]] as $quality=>[$width,$height,$bitrate,$maxrate,$audio]){
   $dest=p_reel_variant_path($row['file'],$quality,true);if(is_file($dest)&&filesize($dest)>0){$result[]=$quality;continue;}
   $temp=dirname($dest).'/.tmp-'.bin2hex(random_bytes(16)).'.mp4';
   $vf="scale=w='min($width,iw)':h='min($height,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,fps=24,format=yuv420p";
   p_reel_process([MV_REEL_FFMPEG,'-nostdin','-hide_banner','-loglevel','error','-y','-max_alloc','67108864','-filter_threads','1','-threads','2','-protocol_whitelist','file','-f','mov','-i',$source,'-map','0:v:0','-map','0:a:0?','-vf',$vf,'-c:v','libx264','-preset','veryfast','-threads','2','-b:v',$bitrate.'k','-maxrate',$maxrate.'k','-bufsize',($maxrate*2).'k','-c:a','aac','-b:a',$audio.'k','-ac','2','-movflags','+faststart','-map_metadata','-1','-map_chapters','-1','-fs','24000000',$temp],$deadline);
   $size=filesize($temp);$len=p_mp4_duration($temp);$meta=p_reel_meta_read($temp);if(!$size||$size>24000000||!$meta||!$meta['moov_first']||$meta['width']>$width||$meta['height']>$height||$size>=filesize($source)*.9||abs($len-$duration)>.35){unlink($temp);$temp=null;continue;}
   chmod($temp,0600);$db->beginTransaction();
   $still=q('SELECT m.file FROM mv_posts p JOIN users a ON a.id=p.user_id JOIN mv_post_media m ON m.post_id=p.id AND m.pos=0 WHERE p.id=? AND a.priv=0 AND p.audience=0 AND p.sensitive=0 AND '.p_vis(0).p_reel_filter().' FOR UPDATE',[$row['id']])->fetchColumn();
   if($still===$row['file']&&is_file($source)){if(!rename($temp,$dest))throw new RuntimeException('Variant publish failed');$temp=null;$result[]=$quality;}
   $db->commit();if($temp!==null){unlink($temp);$temp=null;}
  }
  $db->beginTransaction();$still=q('SELECT m.file FROM mv_posts p JOIN users a ON a.id=p.user_id JOIN mv_post_media m ON m.post_id=p.id AND m.pos=0 WHERE p.id=? AND a.priv=0 AND p.audience=0 AND p.sensitive=0 AND '.p_vis(0).p_reel_filter().' FOR UPDATE',[$row['id']])->fetchColumn();if($still===$row['file']&&is_file($source)){$done=p_reel_variant_done($row['file'],true);if(file_put_contents($done,'v1',LOCK_EX)===false)throw new RuntimeException('Variant marker write failed');chmod($done,0600);}$db->commit();return $result;
 }finally{if($db->inTransaction())$db->rollBack();if($temp!==null&&is_file($temp))@unlink($temp);flock($lock,LOCK_UN);fclose($lock);}
}

// Opt-in, browser-private Reel cache. Missing TTL defaults to 120s; 0 disables.
function p_reel_cache_ttl($enabled,$raw=null){
 if($enabled!=='1')return 0;
 if($raw===null)return 120;
 if(!is_string($raw)||!preg_match('/^\d{1,6}$/D',$raw))return 0;
 return min(120,(int)$raw);
}
function p_reel_cache_etag($f,$len,$uid,$pk,$quality){
 // Hash the actual opened representation, not just timestamps. Bound I/O;
 // oversized legacy files remain no-store. Rewind before sending any bytes.
 if($len<1||$len>32000000||!is_resource($f)||fseek($f,0)!==0)return null;
 $ctx=hash_init('sha256');hash_update($ctx,"mayuric-reel-v1\0".$uid."\0".$pk."\0".$quality."\0");
 $read=hash_update_stream($ctx,$f,$len);$digest=hash_final($ctx);
 if(fseek($f,0)!==0||$read!==$len)return null;
 $stat=fstat($f);if(($stat['size']??null)!==$len)return null;
 return '"'.$digest.'"';
}
function p_reel_cache_not_modified($header,$etag){
 if(!is_string($header)||strlen($header)>4096||!is_string($etag))return false;
 $header=trim($header);if($header==='*')return true;
 // GET If-None-Match uses weak comparison; reject malformed lists.
 if(!preg_match('/^(?:W\/)?"[\x21\x23-\x7e\x80-\xff]*"(?:[ \t]*,[ \t]*(?:W\/)?"[\x21\x23-\x7e\x80-\xff]*")*$/D',$header))return false;
 preg_match_all('/(?:W\/)?("[\x21\x23-\x7e\x80-\xff]*")/',$header,$matches);
 return in_array($etag,$matches[1],true);
}
function p_reel_cache_range($range,$ifRange,$etag){
 if(!is_string($range)||$range==='')return '';
 // Only a matching strong ETag authorizes a conditional partial response.
 // Dates, weak validators, or disabled cache fall back to a full response.
 if($ifRange!==null&&(!is_string($ifRange)||!is_string($etag)||trim($ifRange)!==$etag))return '';
 return $range;
}
// One indexed media identity and authorization query; preserve legacy variant gate.
function p_media_lookup_sql($uid,$reel,$variant){
 $gate=$reel?p_discovery_public_where($uid).p_reel_filter():p_vis($uid);
 if($variant&&!$reel)$gate.=' AND a.priv=0 AND p.audience=0 AND p.sensitive=0'.p_reel_filter();
 if(defined('MAYURIC_NATIVE_INTERNAL'))$gate.=' AND p.sensitive=0';
 return 'SELECT m.kind,m.file,m.thumb,m.fullfile FROM mv_post_media m JOIN mv_posts p ON p.id=m.post_id JOIN users a ON a.id=p.user_id WHERE p.pk=? AND m.pos=? AND '.$gate;
}
function p_media_byte_range($range,$len){
 if(!is_int($len)||$len<1)return null;
 if($range==='')return [0,$len-1,false];
 if(!is_string($range)||strlen($range)>128||!preg_match('/^bytes=(\d*)-(\d*)$/D',$range,$x)||($x[1]===''&&($x[2]===''||(int)$x[2]===0)))return null;
 if($x[1]===''){$start=max(0,$len-(int)$x[2]);$end=$len-1;}
 else{$start=(int)$x[1];$end=$x[2]===''?$len-1:min($len-1,(int)$x[2]);}
 return $start<=$end&&$start<$len?[$start,$end,true]:null;
}
// Offload only a verified regular file below the private root. LiteSpeed uses
// an operator-verified internal URI mapping, not arbitrary filesystem paths.
function p_media_offload_target($mode,$server,$root,$path,$stat,$prefix=null){
 if(!is_string($mode)||!is_string($server)||!is_string($root)||!is_string($path)||!is_array($stat))return null;
 if(!in_array($mode,['apache','litespeed'],true)||!preg_match('/^[\/A-Za-z0-9_.-]+$/D',$path)||is_link($path)||realpath($path)!==$path||realpath($root)!==$root)return null;
 $root=rtrim($root,DIRECTORY_SEPARATOR);if($root===''||!str_starts_with($path,$root.DIRECTORY_SEPARATOR))return null;
 $relative=substr($path,strlen($root)+1);
 if(!preg_match('/^(?:[a-f0-9]{32}\.mp4|\.reel-variants-v1\/[a-f0-9]{32}-(?:low|medium)\.mp4)$/D',$relative))return null;
 clearstatcache(true,$path);$current=@lstat($path);
 if(!$current||($current['mode']&0170000)!==0100000||($stat['mode']&0170000)!==0100000)return null;
 foreach(['dev','ino','size','mtime','ctime'] as $field)if(($current[$field]??null)!==($stat[$field]??null))return null;
 if($mode==='apache'&&stripos($server,'Apache')!==false&&stripos($server,'LiteSpeed')===false)return ['X-Sendfile',$path];
 if($mode==='litespeed'&&stripos($server,'LiteSpeed')!==false&&is_string($prefix)&&preg_match('/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\/$/D',$prefix))return ['X-LiteSpeed-Location',$prefix.$relative];
 return null;
}
function p_media_stream_bytes($f,$start,$length){
 if(fseek($f,$start)!==0)return false;$left=$length;
 while($left>0&&!feof($f)&&!connection_aborted()){$b=fread($f,min(65536,$left));if($b===false||$b==='')break;echo $b;$left-=strlen($b);}
 return $left===0;
}
function p_media($uid) {
    $pk=$_GET['pk']??'';$pos=filter_var($_GET['pos']??null,FILTER_VALIDATE_INT);$v=$_GET['v']??'feed';$quality=$_GET['quality']??'original';p_media_account($uid);
    if(!is_string($quality)||!in_array($quality,['original','low','medium'],true))err("This post isn't available",404);
    if(!is_string($pk)||!preg_match('/^[A-Za-z0-9]{11}$/D',$pk)||$pos===false||$pos===null||$pos<0||$pos>9||!in_array($v,['feed','thumb','full'],true))err("This post isn't available",404);
    // Reel-bound media requests must satisfy current public Reel visibility, not just ordinary post visibility.
    $reel=array_key_exists('reel',$_GET);if($reel&&($_GET['reel']!=='1'||$pos!==0||!p_reels_enabled()||!isset($_GET['account'])))err("This post isn't available",404);
    $variant=$quality!=='original';
    if($variant&&($v!=='feed'||$pos!==0||!p_reel_variants_enabled()||(!$reel&&!p_reels_enabled())))err("This post isn't available",404);
    $m=q(p_media_lookup_sql($uid,$reel,$variant),[$pk,$pos])->fetch();
    if(!$m||defined('MAYURIC_NATIVE_INTERNAL')&&$v==='feed'&&(int)$m['kind']!==1)err("This post isn't available",404);
    $name=$m[['feed'=>'file','thumb'=>'thumb','full'=>'fullfile'][$v]];$path=p_path($name);
    if($variant&&((int)$m['kind']!==1||!($path=p_reel_variant_available($name,$quality))))err("This post isn't available",404);
    $f=@fopen($path,'rb');if(!$f)err("This post isn't available",404);
    $stat=fstat($f);$len=$stat['size']??0;if($len<1||($stat['mode']&0170000)!==0100000){fclose($f);err("This post isn't available",404);}
    if(defined('MAYURIC_NATIVE_INTERNAL')&&$v==='feed'&&($len>24000000||pathinfo($name,PATHINFO_EXTENSION)!=='mp4')){fclose($f);err('Native video unavailable',413);}
    // Native cache reuse is never an authorization shortcut. Hash the opened bytes
    // after the exact same visibility and file gates as the full download.
    if(defined('MAYURIC_NATIVE_INTERNAL')&&$reel&&$v==='feed'){
      $revision=p_reel_cache_etag($f,$len,$uid,$pk,$quality);
      if($revision===null){fclose($f);err('Native Reel unavailable',503);}
      $revision=trim($revision,'"');
      if(isset($_GET['reel_check'])){fclose($f);header('Cache-Control: private, no-store');out(['revision'=>$revision,'bytes'=>$len]);}
      header('X-Mayuric-Reel-Revision: '.$revision);
    }
    // Authorization, rendition selection and file validation precede ALL
    // cache validators, including 304 and conditional ranges.
    $ttl=0;$etag=null;
    if($reel&&$v==='feed'&&(int)$m['kind']===1&&pathinfo($name,PATHINFO_EXTENSION)==='mp4'){
      $settings=q("SELECT k,v FROM settings WHERE k IN ('mv_reel_cache_on','mv_reel_cache_ttl')")->fetchAll(PDO::FETCH_KEY_PAIR);
      $ttl=p_reel_cache_ttl($settings['mv_reel_cache_on']??null,$settings['mv_reel_cache_ttl']??null);
      if($ttl>0)$etag=p_reel_cache_etag($f,$len,$uid,$pk,$quality);
      if($etag===null)$ttl=0;
    }
    $cache=$ttl>0?'private, max-age='.$ttl:'private, no-store';
    if($etag!==null&&p_reel_cache_not_modified($_SERVER['HTTP_IF_NONE_MATCH']??null,$etag)){
      fclose($f);header('Cache-Control: '.$cache);header('Vary: Cookie',false);header('ETag: '.$etag);header('Accept-Ranges: bytes');header_remove('Content-Length');http_response_code(304);exit;
    }
    $range=p_reel_cache_range($_SERVER['HTTP_RANGE']??'',$_SERVER['HTTP_IF_RANGE']??null,$etag);
    $bounds=p_media_byte_range($range,$len);
    if($bounds===null){fclose($f);header("Content-Range: bytes */$len");header('Cache-Control: private, no-store');http_response_code(416);exit;}
    [$start,$end,$partial]=$bounds;$ext=pathinfo($name,PATHINFO_EXTENSION);
    header('Content-Type: '.(['jpg'=>'image/jpeg','webp'=>'image/webp','mp4'=>'video/mp4'][$ext]));
    header('Cache-Control: '.$cache);header('Accept-Ranges: bytes');header('Content-Disposition: inline; filename="'.$name.'"');header('X-Content-Type-Options: nosniff');
    // Never delegate ranges, conditional requests or cacheable responses.
    if(!defined('MAYURIC_NATIVE_INTERNAL')&&$reel&&$v==='feed'&&$ext==='mp4'&&$ttl===0&&!$partial&&
      !isset($_SERVER['HTTP_RANGE'])&&!isset($_SERVER['HTTP_IF_RANGE'])&&!isset($_SERVER['HTTP_IF_NONE_MATCH'])&&
      !isset($_SERVER['HTTP_IF_MODIFIED_SINCE'])&&!isset($_SERVER['HTTP_IF_MATCH'])&&!isset($_SERVER['HTTP_IF_UNMODIFIED_SINCE'])&&defined('MV_REEL_MEDIA_OFFLOAD')){
      $target=p_media_offload_target(MV_REEL_MEDIA_OFFLOAD,$_SERVER['SERVER_SOFTWARE']??'',p_dir(),$path,$stat,defined('MV_REEL_LITESPEED_INTERNAL_PREFIX')?MV_REEL_LITESPEED_INTERNAL_PREFIX:null);
      if($target!==null){fclose($f);header_remove('Content-Length');header($target[0].': '.$target[1]);exit;}
    }
    if($etag!==null){header('ETag: '.$etag);header('Vary: Cookie',false);}
    if($partial){http_response_code(206);header("Content-Range: bytes $start-$end/$len");}
    header('Content-Length: '.($end-$start+1));p_media_stream_bytes($f,$start,$end-$start+1);fclose($f);exit;
}

function p_chunk_size(){return max(0,min(524288,p_limit()));}
function p_video_limit(){return p_chunk_size()>=65536?24000000:0;}
function p_upload_row($token,$uid,$lock=false){
 $r=q('SELECT token,total,received,completed,updated FROM mv_post_uploads WHERE token=? AND user_id=? AND updated>UNIX_TIMESTAMP()-86400'.($lock?' FOR UPDATE':''),[$token,$uid])->fetch();
 if(!$r)err('Upload session expired or unavailable',404);return $r;
}
function p_stage_bytes($uid){
 return (int)q('SELECT COALESCE(SUM(bytes),0) FROM mv_post_stage WHERE user_id=? AND created>UNIX_TIMESTAMP()-86400',[$uid])->fetchColumn();
}
function p_pending_bytes($uid,$except=''){
 return (int)q('SELECT COALESCE(SUM(total),0) FROM mv_post_uploads WHERE user_id=? AND completed=0 AND updated>UNIX_TIMESTAMP()-86400 AND token<>?',[$uid,$except])->fetchColumn();
}
function p_upload_actions($a,$in,$uid){
 global $db;
 if($a==='p_chunk_status'){rl('postchunkstatus:'.$uid,120,60);$r=p_upload_row(p_key($_GET['token']??''),$uid);out(['received'=>(int)$r['received'],'total'=>(int)$r['total'],'completed'=>(bool)$r['completed']]);}
 $multipart=in_array($a,['p_chunk_put','p_chunk_finish'],true);$input=$multipart?$_POST:$in;
 $token=p_key($input['token']??'');
 if($a==='p_chunk_start'){
   rl('postchunkstart:'.$uid,30,3600);$total=filter_var($in['total']??null,FILTER_VALIDATE_INT);if(!$total||$total<1||$total>p_video_limit())err('Video exceeds upload limit',413);
   $db->beginTransaction();mv_lock_accounts($uid);
   $old=q('SELECT user_id,total,received,completed,updated FROM mv_post_uploads WHERE token=? FOR UPDATE',[$token])->fetch();
   if($old){if((int)$old['user_id']!==(int)$uid)err('Upload session unavailable',404);if((int)$old['total']!==$total)err('Upload size changed',409);
      if((int)$old['updated']<=time()-86400)err('Upload session expired or unavailable',404);
      $db->commit();out(['received'=>(int)$old['received'],'completed'=>(bool)$old['completed']]);}
   if(p_stage_bytes($uid)+p_pending_bytes($uid)+$total>100000000)err('Upload quota reached',429);
   if((int)q('SELECT COUNT(*) FROM mv_post_uploads WHERE user_id=? AND completed=0 AND updated>UNIX_TIMESTAMP()-86400',[$uid])->fetchColumn()>=10)err('Too many active uploads',429);
   q('INSERT INTO mv_post_uploads(token,user_id,total,created,updated) VALUES(?,?,?,UNIX_TIMESTAMP(),UNIX_TIMESTAMP())',[$token,$uid,$total]);$db->commit();out(['received'=>0,'completed'=>false]);
 }
 if($a==='p_chunk_cancel'){
   $db->beginTransaction();mv_lock_accounts($uid);
   // Cancellation is intentionally idempotent and does not disclose foreign tokens.
   q('DELETE FROM mv_post_uploads WHERE token=? AND user_id=? AND completed=0',[$token,$uid]);$db->commit();out(['ok'=>1]);
 }
 if($a==='p_chunk_put'){
   $f=$_FILES['chunk']??null;p_upload_file($f,p_chunk_size());$data=file_get_contents($f['tmp_name']);if($data===false)throw new RuntimeException('Chunk read failed');
   $offset=filter_var($input['offset']??null,FILTER_VALIDATE_INT);if($offset===false||$offset<0)err('Invalid upload offset');
   $digest=hash('sha256',$data);$n=strlen($data);
   $db->beginTransaction();$r=p_upload_row($token,$uid,true);$received=(int)$r['received'];$total=(int)$r['total'];
   if($r['completed']){$db->commit();out(['received'=>$received,'completed'=>true]);}
   if($offset<$received){$old=q('SELECT digest FROM mv_post_chunks WHERE token=? AND off=?',[$token,$offset])->fetchColumn();if($old!==$digest)err('Chunk conflicts with saved bytes',409);$db->commit();out(['received'=>$received]);}
   if($offset!==$received||$n!==min(p_chunk_size(),$total-$received))err('Unexpected upload offset or chunk length',409);
   q('INSERT INTO mv_post_chunks VALUES(?,?,?,?)',[$token,$offset,$data,$digest]);q('UPDATE mv_post_uploads SET received=received+?,updated=UNIX_TIMESTAMP() WHERE token=?',[$n,$token]);$db->commit();out(['received'=>$received+$n]);
 }
 if($a==='p_chunk_finish'){
   $db->beginTransaction();mv_lock_accounts($uid);$r=p_upload_row($token,$uid,true);
   if($r['completed']){if(!q('SELECT 1 FROM mv_post_stage WHERE token=? AND user_id=? AND created>UNIX_TIMESTAMP()-86400',[$token,$uid])->fetchColumn())err('Upload expired or unavailable',409);$db->commit();out(['token'=>$token]);}
   if((int)$r['received']!==(int)$r['total'])err('Upload incomplete',409);
   $poster=$_FILES['poster']??null;p_upload_file($poster,min(p_limit(),10000000));
   $tmp=tmpfile();if(!$tmp)throw new RuntimeException('Video staging unavailable');$made=[];
   try{
     // Fetch one bounded chunk at a time, not the entire movie into PHP memory.
     $at=0;$total=(int)$r['total'];while($at<$total){$b=q('SELECT data FROM mv_post_chunks WHERE token=? AND off=?',[$token,$at])->fetchColumn();if(!is_string($b)||$b===''||strlen($b)>p_chunk_size()||$at+strlen($b)>$total||fwrite($tmp,$b)!==strlen($b))throw new RuntimeException('Chunk assembly failed');$at+=strlen($b);}
     fflush($tmp);$path=stream_get_meta_data($tmp)['uri'];$mime=(new finfo(FILEINFO_MIME_TYPE))->file($path);$dur=p_mp4_duration($path);if($mime!=='video/mp4'||$dur<=0||$dur>120){fclose($tmp);err('Use a standard MP4 video up to 2 minutes');}
     [$unused,$thumb,$full,$w,$h]=p_image($poster,$made);unlink(p_path($unused));$made=array_values(array_diff($made,[$unused]));
     $file=bin2hex(random_bytes(16)).'.mp4';$made[]=$file;if(!copy($path,p_path($file)))throw new RuntimeException('Video store failed');p_reel_faststart_upload($file);
     $bytes=0;foreach($made as $name)$bytes+=filesize(p_path($name));
     if(p_stage_bytes($uid)+p_pending_bytes($uid,$token)+$bytes>100000000){foreach($made as $name)if(is_file(p_path($name)))unlink(p_path($name));fclose($tmp);$db->rollBack();err('Upload quota reached',429);}
     q('INSERT INTO mv_post_stage VALUES(?,?,?,?,?,?,?,?,?,UNIX_TIMESTAMP())',[$token,$uid,1,$file,$thumb,$full,$w,$h,$bytes]);
     q('DELETE FROM mv_post_chunks WHERE token=?',[$token]);q('UPDATE mv_post_uploads SET completed=1,updated=UNIX_TIMESTAMP() WHERE token=?',[$token]);
     $db->commit();fclose($tmp);out(['token'=>$token]);
   }catch(Throwable $e){if(is_resource($tmp))fclose($tmp);if($db->inTransaction())$db->rollBack();foreach($made as $name)if(is_file(p_path($name)))unlink(p_path($name));throw $e;}
 }
 err('Unknown upload action',404);
}
function p_draft_actions($a,$in,$uid){
 global $db;
 if($a==='p_draft_get'){
   rl('postdraftread:'.$uid,60,60);$r=q('SELECT client_key,revision,payload,updated FROM mv_post_drafts WHERE user_id=? AND updated>UNIX_TIMESTAMP()-86400',[$uid])->fetch();if(!$r)out(['draft'=>null]);
   $data=json_decode($r['payload'],true,512,JSON_THROW_ON_ERROR);$tokens=array_column($data['media'],'token');$available=[];
   if($tokens){$ph=implode(',',array_fill(0,count($tokens),'?'));foreach(q('SELECT token,kind,created FROM mv_post_stage WHERE user_id=? AND created>UNIX_TIMESTAMP()-86400 AND token IN ('.$ph.')',array_merge([$uid],$tokens))->fetchAll() as $m)$available[$m['token']]=$m;}
   foreach($data['media'] as &$m){$m['available']=isset($available[$m['token']]);$m['created']=$available[$m['token']]['created']??0;$m['kind']=$available[$m['token']]['kind']??null;}unset($m);
   out(['draft'=>['client_key'=>$r['client_key'],'revision'=>$r['revision'],'updated'=>(int)$r['updated'],'data'=>$data]]);
 }
 if($a==='p_draft_media'){
   rl('postdraftmedia:'.$uid,60,60);$token=p_key($_GET['token']??'');$v=$_GET['v']??'feed';if(!in_array($v,['feed','full'],true))err('Draft media unavailable',404);
   $m=q('SELECT file,fullfile FROM mv_post_stage WHERE token=? AND user_id=? AND created>UNIX_TIMESTAMP()-86400',[$token,$uid])->fetch();if(!$m)err('Draft media unavailable',404);
   $name=$m[$v==='full'?'fullfile':'file'];$path=p_path($name);if(!is_file($path))err('Draft media unavailable',404);
   header('Content-Type: '.(['jpg'=>'image/jpeg','webp'=>'image/webp','mp4'=>'video/mp4'][pathinfo($name,PATHINFO_EXTENSION)]));header('Cache-Control: private, no-store');header('X-Content-Type-Options: nosniff');header('Content-Disposition: inline; filename="'.$name.'"');header('Content-Length: '.filesize($path));readfile($path);exit;
 }
 rl('postdraft:'.$uid,60,3600);$db->beginTransaction();mv_lock_accounts($uid);
 $old=q('SELECT client_key,revision,updated FROM mv_post_drafts WHERE user_id=? FOR UPDATE',[$uid])->fetch();
 if($old&&(int)$old['updated']<=time()-86400){q('DELETE FROM mv_post_drafts WHERE user_id=?',[$uid]);$old=false;}
 $rev=$in['revision']??null;if(($old&&$old['revision']!==$rev)||(!$old&&$rev!==null))err('Cloud draft changed on another device',409);
 if($a==='p_draft_del'){q('DELETE FROM mv_post_drafts WHERE user_id=?',[$uid]);$db->commit();out(['ok'=>1]);}
 $key=p_key($in['client_key']??'');if(q('SELECT 1 FROM mv_posts WHERE user_id=? AND client_key=?',[$uid,$key])->fetchColumn())err('This draft has already been published',409);
 $data=$in['data']??null;if(!is_array($data))err('Invalid draft');$slides=$data['media']??[];$poll=$data['poll']??[];
 if(!is_array($slides)||count($slides)>10||!is_array($poll)||count($poll)>4)err('Invalid draft');
 $media=[];$seen=[];foreach($slides as $m){if(!is_array($m))err('Invalid slide');$token=p_key($m['token']??'');if(isset($seen[$token]))err('Duplicate slide');$seen[$token]=true;if(!q('SELECT 1 FROM mv_post_stage WHERE token=? AND user_id=? AND created>UNIX_TIMESTAMP()-86400',[$token,$uid])->fetchColumn())err('Upload expired or unavailable',409);$media[]=['token'=>$token,'alt'=>p_text($m['alt']??'',300)]+p_media_note($m);}
 $safe=['caption'=>p_text($data['caption']??'',2200),'place'=>p_text($data['place']??'',60),'vibe'=>p_text($data['vibe']??'',24),'audience'=>p_enum($data['audience']??0,3),'comments_mode'=>p_enum($data['comments_mode']??0,2),'hide_likes'=>!empty($data['hide_likes']),'sensitive'=>!empty($data['sensitive']),'allow_remix'=>!empty($data['allow_remix']),'music'=>p_text($data['music']??'',64),'music_start'=>max(0,min(3600,(int)($data['music_start']??0))),'expire_days'=>p_enum($data['expire_days']??0,7),'poll'=>array_map(fn($v)=>p_text($v,40),array_values($poll)),'poll_days'=>p_enum($data['poll_days']??1,7),'schedule'=>p_text($data['schedule']??'',32),'media'=>$media];
 if(array_key_exists('allow_audio_reuse',$data))$safe['allow_audio_reuse']=(bool)p_audio_preference($data['allow_audio_reuse']);if(isset($data['audio_source'])){$source=p_audio_original($data['audio_source'],$uid,true);$at=$data['audio_start_ms']??0;if(!is_int($at)||$at<0||$at>=60000)err('Invalid audio start');$safe['audio_source']=$source['pk'];$safe['audio_start_ms']=$at;}
 $sourceKey=$data['remix_source']??'';if($sourceKey!==''){if(!is_string($sourceKey)||!preg_match('/^[A-Za-z0-9]{11}$/D',$sourceKey))err('Invalid remix source');$safe['remix_source']=$sourceKey;}
 $new=bin2hex(random_bytes(16));q('INSERT INTO mv_post_drafts VALUES(?,?,?,?,UNIX_TIMESTAMP()) ON DUPLICATE KEY UPDATE client_key=VALUES(client_key),revision=VALUES(revision),payload=VALUES(payload),updated=VALUES(updated)',[$uid,$key,$new,json_encode($safe,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE)]);$db->commit();out(['revision'=>$new,'updated'=>time()]);
}



/* Never use chat voice URLs: each playback is authorized against current
 * post, comment, parent and block state. The 1 MB cap bounds BLOB reads. */
function p_voice_allowed($owner) {
 return (bool)q('SELECT 1 FROM mv_post_voice_policy v LEFT JOIN mv_post_prefs pref ON pref.user_id=v.user_id WHERE v.user_id=? AND v.enabled=1 AND COALESCE(TRIM(pref.hidden_words),\'\')=\'\'',[$owner])->fetchColumn();
}
function p_voice_media($uid){
 p_media_account($uid);
 $pk=$_GET['pk']??'';$cid=filter_var($_GET['comment']??null,FILTER_VALIDATE_INT);
 if(!is_string($pk)||!preg_match('/^[A-Za-z0-9]{11}$/D',$pk)||!$cid||$cid<1)err('Comment unavailable',404);
 $u=(int)$uid;
 // One snapshot for bytes, post audience, author policy and reply visibility.
 $v=q('SELECT v.mime,v.audio FROM mv_post_voice v JOIN mv_post_comments c ON c.id=v.comment_id JOIN users ca ON ca.id=c.user_id JOIN mv_posts p ON p.id=c.post_id JOIN users a ON a.id=p.user_id JOIN mv_post_voice_policy vp ON vp.user_id=p.user_id AND vp.enabled=1 LEFT JOIN mv_post_prefs pref ON pref.user_id=p.user_id WHERE c.id=? AND p.pk=? AND COALESCE(TRIM(pref.hidden_words),\'\')=\'\' AND '.p_vis($u).' AND '.p_comment_visible('c',$u),[$cid,$pk])->fetch();
 if(!$v)err('Comment unavailable',404);$data=$v['audio'];$len=strlen($data);$start=0;$end=$len-1;$range=$_SERVER['HTTP_RANGE']??'';
 if($range!==''){if(!preg_match('/^bytes=(\d*)-(\d*)$/D',$range,$x)||($x[1]===''&&$x[2]==='')){header("Content-Range: bytes */$len");http_response_code(416);exit;}if($x[1]==='')$start=max(0,$len-(int)$x[2]);else{$start=(int)$x[1];if($x[2]!=='')$end=min($end,(int)$x[2]);}if($start>$end||$start>=$len){header("Content-Range: bytes */$len");http_response_code(416);exit;}http_response_code(206);header("Content-Range: bytes $start-$end/$len");}
 header('Content-Type: '.$v['mime']);header('Content-Disposition: inline');header('Cache-Control: private, no-store');header('Accept-Ranges: bytes');header('X-Content-Type-Options: nosniff');header('Content-Length: '.($end-$start+1));echo substr($data,$start,$end-$start+1);exit;
}
function p_voice_add($uid){
 global $db;
 rl('postvoice:'.$uid,10,3600);$pk=$_POST['pk']??'';$key=p_key($_POST['client_key']??'');$parent=p_comment_id($_POST['parent']??0,true);
 $f=$_FILES['voice']??null;$mime=p_upload_file($f,min(p_limit(),1000000));$types=['audio/webm'=>'audio/webm','video/webm'=>'audio/webm','audio/mp4'=>'audio/mp4','audio/x-m4a'=>'audio/mp4','video/mp4'=>'audio/mp4','audio/ogg'=>'audio/ogg','application/ogg'=>'audio/ogg'];
 if(!isset($types[$mime]))err('Unsupported recording format');$data=file_get_contents($f['tmp_name']);if($data===false)throw new RuntimeException('Recording read failed');$hash=hash('sha256',$data);
 $db->beginTransaction();mv_lock_accounts($uid);$r=p_available($pk,$uid,true);$id=$r['id'];$to=(int)$r['user_id'];
 if(!p_voice_allowed($to)||($uid!=$to&&($r['comments_mode']==2||($r['comments_mode']==1&&!p_follow($uid,$to)))))err('Voice comments are not enabled',403);
 p_reply_parent($parent,$id,$uid);
 $old=q('SELECT c.id,c.post_id,c.parent_id,v.digest FROM mv_post_comments c LEFT JOIN mv_post_voice v ON v.comment_id=c.id WHERE c.user_id=? AND c.client_key=?',[$uid,$key])->fetch();
 if($old){if((int)$old['post_id']!==(int)$id||(int)$old['parent_id']!==$parent||$old['digest']!==$hash)err('Comment attempt already used',409);$db->commit();out(['ok'=>1]);}
 p_comment_spam_guard($uid,$id);
 if(((int)q('SELECT COALESCE(SUM(OCTET_LENGTH(v.audio)),0) FROM mv_post_voice v JOIN mv_post_comments c ON c.id=v.comment_id WHERE c.user_id=?',[$uid])->fetchColumn())+strlen($data)>20000000)err('Voice comment storage limit reached',429);
 q('INSERT INTO mv_post_comments(post_id,user_id,parent_id,client_key,body,created,hidden) VALUES(?,?,?,?,?,UNIX_TIMESTAMP(),0)',[$id,$uid,$parent?:null,$key,'Voice comment']);
 $cid=$db->lastInsertId();q('INSERT INTO mv_post_voice VALUES(?,?,?,?)',[$cid,$hash,$types[$mime],$data]);q('UPDATE mv_posts SET cmt_c=cmt_c+1 WHERE id=?',[$id]);$targets=p_reply_notifications($id,$pk,$cid,$parent,$to,$uid);$db->commit();p_push_many($targets,['ok'=>1]);
}

function p_wellbeing($uid){
 $r=q('SELECT memories,prompts,hide_counts,reminder FROM mv_post_wellbeing WHERE user_id=?',[$uid])->fetch();
 return $r?['memories'=>(bool)$r['memories'],'prompts'=>(bool)$r['prompts'],'hide_counts'=>(bool)$r['hide_counts'],'reminder'=>(int)$r['reminder']]:['memories'=>false,'prompts'=>false,'hide_counts'=>false,'reminder'=>0];
}
function p_daily_prompt(){
 $prompts=['A small thing that made you smile','A photo from your everyday life','Something you are grateful for','A song that fits your mood','A place that feels like home','Something you learned recently','A quiet moment worth remembering','Your favourite colour today','A little win worth celebrating','Something beautiful you noticed','A moment with your people','A memory from this week','A meal you enjoyed','One thing you are looking forward to'];
 $day=(int)floor(time()/86400);return ['text'=>$prompts[$day%count($prompts)],'tag'=>'MayuricDaily','date'=>gmdate('Y-m-d')];
}
function p_memories($uid){
 if(!p_wellbeing($uid)['memories'])out(['items'=>[]]);
 // Own published content only. Do not resurrect expired, archived or deleted content.
 $zone=new DateTimeZone('UTC');$today=new DateTimeImmutable('today',$zone);$ranges=[];$args=[$uid];
 for($years=1;$years<=10;$years++){
   $year=(int)$today->format('Y')-$years;$month=(int)$today->format('m');$day=(int)$today->format('d');
   if(!checkdate($month,$day,$year))continue;
   $at=$today->setDate($year,$month,$day);$ranges[]='(p.publish_at>=? AND p.publish_at<?)';$args[]=$at->getTimestamp();$args[]=$at->modify('+1 day')->getTimestamp();
 }
 $rows=q('SELECT '.p_select().' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.user_id=? AND p.sensitive=0 AND ('.implode(' OR ',$ranges).') AND '.p_vis($uid).' ORDER BY p.publish_at DESC,p.id DESC LIMIT 8',$args)->fetchAll();
 out(['items'=>p_cards($rows,$uid)]);
}

// Minimal owner-scoped receipts survive hard purge and fence cancelled attempts.
function p_publish_receipt($uid,$key){
 // One statement, so a commit between queries cannot look like a removed post.
 $r=q('SELECT pk,publish_at,deleted_at,archived,0 receipt_only FROM mv_posts WHERE user_id=? AND client_key=? UNION ALL SELECT pk,NULL,NULL,NULL,1 FROM mv_post_publish_attempts WHERE user_id=? AND client_key=? ORDER BY receipt_only LIMIT 1',[$uid,$key,$uid,$key])->fetch();
 if(!$r)return ['committed'=>false,'pk'=>null,'state'=>'missing'];
 return ['committed'=>$r['pk']!==null,'pk'=>$r['pk'],'state'=>$r['receipt_only']?($r['pk']===null?'cancelled':'removed'):($r['deleted_at']?'deleted':($r['archived']?'archived':((int)$r['publish_at']>time()?'scheduled':'published')))];
}
// Owner-only structured export. Never return credentials, undo/session tokens,
// stored filenames, raw ranking snapshots or another viewer's activity.
function p_reel_data_export($uid,$section,$offset){
 $u=(int)$uid;
 if(!is_string($section)||!is_string($offset)&&!is_int($offset)||!preg_match('/^(0|[1-9][0-9]{0,6})$/D',(string)$offset))err('Invalid export page');
 $offset=(int)$offset;$visible="CASE WHEN p.user_id=$u OR (a.act=1 AND p.sensitive=0 AND ".p_vis($u).") THEN p.pk ELSE NULL END";
 $join=' JOIN mv_posts p ON p.id=x.post_id JOIN users a ON a.id=p.user_id ';
 $queries=[
  'reels'=>['SELECT p.pk,p.caption,p.audience,p.sensitive,p.created,p.publish_at,p.edited_at,p.archived,p.deleted_at,p.view_c,r.duration_ms,r.width,r.height,r.bytes,r.moov_first,au.reuse_enabled,au.duration_ms audio_duration_ms,mu.track,ax.start_ms,CASE WHEN src.user_id='.$u.' THEN src.pk ELSE NULL END own_audio_source FROM mv_posts p LEFT JOIN mv_post_reel_meta r ON r.post_id=p.id LEFT JOIN mv_post_audio au ON au.post_id=p.id LEFT JOIN mv_post_music mu ON mu.post_id=p.id LEFT JOIN mv_post_audio_uses ax ON ax.post_id=p.id LEFT JOIN mv_posts src ON src.id=ax.source_id WHERE p.user_id=?'.p_reel_filter().' ORDER BY p.id',[$u]],
  // Creator-owned aggregate metrics only; never export raw audience identities or ranking feedback counters.
  'creator_stats'=>['SELECT p.pk,s.plays,s.watch_ms,s.completed,s.replays,s.likes,s.comments,s.shares,s.saves,s.updated FROM mv_post_reel_stats s JOIN mv_posts p ON p.id=s.post_id WHERE p.user_id=? ORDER BY p.id',[$u]],
  'watches'=>['SELECT '.$visible.' reel,x.generation,x.duration_ms,x.watch_ms,x.created,x.updated,c.credited_ms FROM mv_post_reel_watches x'.$join.' LEFT JOIN mv_post_reel_stat_watches c ON c.session_key=x.session_key WHERE x.user_id=? ORDER BY x.created,x.session_key',[$u]],
  'events'=>['SELECT '.$visible.' reel,x.generation,x.event_type,x.value,x.ts FROM mv_post_reel_events x'.$join.' WHERE x.user_id=? ORDER BY x.ts,x.event_key',[$u]],
  'views'=>['SELECT '.$visible.' reel,x.created,COALESCE(v.last_day,FLOOR(x.created/86400)) last_day,COALESCE(v.extra_count,0) extra_count FROM mv_post_views x'.$join.' LEFT JOIN mv_post_reel_view_counts v ON v.post_id=x.post_id AND v.user_id=x.user_id WHERE x.user_id=?'.p_reel_filter().' ORDER BY x.created,x.post_id',[$u]],
  'reactions'=>['SELECT '.$visible.' reel,x.emoji FROM mv_post_reacts x'.$join.' WHERE x.user_id=?'.p_reel_filter().' ORDER BY x.post_id',[$u]],
  'saved_reels'=>['SELECT '.$visible.' reel,x.created FROM mv_post_saves x'.$join.' WHERE x.user_id=?'.p_reel_filter().' ORDER BY x.created,x.post_id',[$u]],
  'comments'=>['SELECT '.$visible.' reel,x.body,x.created,x.edited_at,x.deleted_at FROM mv_post_comments x'.$join.' WHERE x.user_id=?'.p_reel_filter().' ORDER BY x.created,x.id',[$u]],
  'comment_likes'=>['SELECT '.$visible.' reel FROM mv_post_comment_likes x JOIN mv_post_comments c ON c.id=x.comment_id JOIN mv_posts p ON p.id=c.post_id JOIN users a ON a.id=p.user_id WHERE x.user_id=?'.p_reel_filter().' ORDER BY x.comment_id',[$u]],
  'shares'=>['SELECT '.$visible.' reel FROM mv_post_shares x'.$join.' WHERE x.user_id=?'.p_reel_filter().' ORDER BY x.post_id,x.client_key',[$u]],
  'hidden_reels'=>['SELECT '.$visible.' reel FROM mv_post_hidden x'.$join.' WHERE x.user_id=?'.p_reel_filter().' ORDER BY x.post_id',[$u]],
  'audio_saves'=>["SELECT CASE WHEN x.audio_key LIKE 'original:%' THEN CASE WHEN ".p_discovery_public_where($u).p_reel_filter()." AND NOT EXISTS(SELECT 1 FROM mv_post_audio_uses au WHERE au.post_id=p.id) AND NOT EXISTS(SELECT 1 FROM mv_post_music mu WHERE mu.post_id=p.id) THEN x.audio_key ELSE NULL END ELSE x.audio_key END audio_key,x.created FROM mv_post_audio_saves x LEFT JOIN mv_posts p ON x.audio_key=CONCAT('original:',p.pk) LEFT JOIN users a ON a.id=p.user_id WHERE x.user_id=? ORDER BY x.created,x.audio_key",[$u]],
  'milestones'=>['SELECT p.pk,x.threshold,x.created FROM mv_post_reel_milestones x JOIN mv_posts p ON p.id=x.post_id WHERE p.user_id=? ORDER BY x.created,x.post_id,x.threshold',[$u]],
  'discovery'=>['SELECT created,JSON_LENGTH(IF(JSON_VALID(ranked),ranked,\'[]\')) candidate_count FROM mv_post_discovery WHERE user_id=? ORDER BY created,token',[$u]],
  'reports'=>['SELECT reason,created FROM mv_post_reports WHERE reporter=? ORDER BY created,target_type,target_id',[$u]]
 ];
 if($section==='preferences'){
  if($offset!==0)err('Invalid export page');$prefs=p_reel_control_read($u);
  $feedback=[];foreach($prefs['excluded'] as $item)$feedback[]=['scope'=>$item['scope']??null,'label'=>($item['scope']??null)==='topic'?($item['label']??null):null];
  return ['section'=>$section,'items'=>[['wellbeing'=>p_wellbeing($u),'milestone_notifications'=>p_reel_milestone_enabled($u),'notification_mask'=>p_notif_mask($u),'quiet_notifications'=>(bool)q('SELECT quiet FROM mv_post_prefs WHERE user_id=?',[$u])->fetchColumn(),'generation'=>p_reel_epoch($u),'sensitive'=>$prefs['sensitive'],'interests'=>$prefs['interests'],'feedback'=>$feedback]],'next_offset'=>null];
 }
 if(!isset($queries[$section]))err('Invalid export section');
 [$sql,$args]=$queries[$section];$rows=q($sql.' LIMIT 101 OFFSET '.$offset,$args)->fetchAll();$more=count($rows)>100;if($more)array_pop($rows);
 return ['section'=>$section,'items'=>$rows,'next_offset'=>$more?$offset+100:null];
}
function posts_action($a,$in,$post) {
 global $uid,$db;
 $reads=['p_reel_data_export','p_config','p_feed','p_feed_new','p_get','p_user','p_profile_count','p_saved','p_manage','p_explore','p_tag','p_media','p_cmt_list','p_likers','p_places','p_suggest','p_insights','p_cf_list','p_prefs_get','p_preview','p_collections','p_music','p_for_you','p_close_feed','p_quotes','p_collab_list','p_collab_inbox','p_chunk_status','p_draft_get','p_draft_media','p_wellbeing_get','p_memories','p_prompt','p_voice_media','p_review_list','p_grid_get','p_publish_status','p_reels','p_reels_recent','p_reel_insights','p_reel_sources','p_reel_get','p_reel_profile','p_reel_explore','p_tag_policy_get','p_tag_inbox','p_tagged','p_home_restore','p_home_suggestions','p_tag_suggest','p_search_posts','p_search_trending','p_reel_search','p_creator_summary','p_reel_algorithm','p_reel_why','p_audio_get','p_audio_saved','p_audio_source','p_audio_catalogue'];
 if(!is_array($in))err('Invalid request body');
 if(!(int)$uid||!q('SELECT 1 FROM users WHERE id=?',[$uid])->fetchColumn())err('Please log in',401);
 $read=in_array($a,$reads,true);
 if(!$read&&!$post)err('POST required',405);
 if($read&&$post)err('GET required',405);
 // Shared read budgets stop action hopping; media has its own budget for Range requests.
 if($read){$media=in_array($a,['p_media','p_voice_media','p_draft_media'],true);rl(($media?'postsmedia:':'postsread:').$uid,$media?360:240,60);}
 if($a==='p_config')out(['enabled'=>p_enabled(),'nested_comments'=>p_nested_comments(),'reels'=>p_reels_enabled(),'reel_feed_widen'=>p_reels_enabled()&&p_reel_widen_enabled(),'reel_meta'=>p_reels_enabled()&&p_reel_meta_enabled(),'reel_qoe'=>p_reels_enabled()&&p_reel_qoe_enabled(),'reel_events'=>p_reels_enabled()&&p_reel_events_enabled(),'reel_stats'=>p_reels_enabled()&&p_reel_stats_enabled(),'reel_ranker_v2'=>p_reels_enabled()&&p_reel_ranker_enabled(),'reel_session_adapt'=>p_reels_enabled()&&p_reel_session_enabled(),'reel_exploration'=>p_reels_enabled()&&p_reel_explore_enabled(),'reel_diversity'=>p_reels_enabled()&&p_reel_diversity_enabled(),'reel_controls'=>p_reels_enabled()&&p_reel_controls_enabled(),'reel_tabs'=>p_reels_enabled()&&p_reel_tabs_enabled(),'reel_editor'=>p_reels_enabled()&&p_reel_renderer(),'reel_variants'=>p_reels_enabled()&&p_reel_variants_enabled(),'reel_captions'=>p_reels_enabled()&&p_reel_caption_font(),'reel_asr'=>p_reels_enabled()&&p_reel_asr(),'reel_audio'=>p_reels_enabled(),'moderator'=>p_moderator($uid),'max_bytes'=>p_limit(),'image_bytes'=>min(p_limit(),10000000),'video_seconds'=>120,'voice_bytes'=>min(p_limit(),1000000),'chunk_bytes'=>p_chunk_size(),'video_bytes'=>max(p_limit(),p_video_limit()),'images'=>function_exists('imagecreatefromstring'),'max_slides'=>10]+(defined('MAYURIC_NATIVE_INTERNAL')?['native_gallery'=>mv_native_gallery_enabled()]:[]));
 if($a==='p_reel_data_export'){if(!p_migration_ready())err('Export unavailable',503);rl('reelexport:'.$uid,30,60);header('Cache-Control: private, no-store');if(isset($_GET['user_id'])||isset($_GET['uid']))err('Export is account scoped');out(p_reel_data_export($uid,$_GET['section']??'preferences',$_GET['offset']??'0'));}
 if(!p_enabled())err('Posts are temporarily unavailable',503);
 if($a==='p_reel_qoe')p_reel_qoe_action($in,$uid);
 if($a==='p_reel_events')p_reel_events_action($in,$uid);
 if(in_array($a,['p_reel_algorithm','p_reel_why','p_reel_interest','p_reel_sensitive','p_reel_feedback','p_reel_feedback_undo'],true))p_reel_control_action($a,$in,$uid);
 if(in_array($a,['p_reel_watch_start','p_reel_watch','p_reel_reset','p_reel_insights'],true))p_reel_watch_actions($a,$in,$uid);
 if($a==='p_reel_render'||$a==='p_reel_import')p_reel_render($uid,$a==='p_reel_import');
 if(in_array($a,['p_reel_transcribe','p_reel_caption_burn'],true))p_reel_caption_job($uid,$a==='p_reel_transcribe');
 if($a==='p_publish_status')out(p_publish_receipt($uid,p_key($_GET['client_key']??'')));
 if($a==='p_publish_cancel'){
   rl('postcancel:'.$uid,30,3600);$key=p_key($in['client_key']??'');
   $result=mv_db_transaction(function()use($uid,$key){
     mv_lock_accounts($uid);$r=p_publish_receipt($uid,$key);
     if($r['state']==='missing'){q('INSERT INTO mv_post_publish_attempts VALUES(?,?,NULL,UNIX_TIMESTAMP())',[$uid,$key]);$r['state']='cancelled';}
     return $r;
   });out($result);
 }
 if($a==='p_media')p_media($uid);
 if($a==='p_reel_sources')p_reel_sources($uid);
 if(in_array($a,['p_audio_get','p_audio_save','p_audio_saved','p_audio_source','p_audio_catalogue'],true))p_audio_action($a,$in,$uid);
 if($a==='p_reel_get')p_reel_get($uid);
 if($a==='p_reel_profile')p_reel_profile($uid);
 if($a==='p_music')out(['tracks'=>array_values(p_music_library())]);
 if($a==='p_voice_media')p_voice_media($uid);
 if($a==='p_review_list')p_review_actions($a,$in,$uid);
 if($a==='p_account_report'){
   rl('postreport:'.$uid,20,3600);rl('postreportday:'.$uid,100,86400);
   $name=p_text($in['username']??'',20);if(!preg_match('/^[A-Za-z0-9_]{1,20}$/D',$name))err('Account unavailable',404);
   $reason=p_text($in['reason']??'',24);if(!in_array($reason,['spam','harassment','violence','nudity','other'],true))err('Choose a report reason');
   $peer=q('SELECT id FROM users WHERE username=?',[$name])->fetchColumn();if(!$peer||(int)$peer===(int)$uid)err('Account unavailable',404);
   mv_db_transaction(function()use($uid,$peer,$name,$reason){
     // Current visible profile only; no existence distinction for blocked users.
     mv_lock_accounts($uid,$peer);$target=q('SELECT id FROM users WHERE id=? AND username=? FOR UPDATE',[$peer,$name])->fetchColumn();
     if(!$target||is_blocked($uid,(int)$target))err('Account unavailable',404);
     $fresh=q('INSERT IGNORE INTO mv_post_reports VALUES(?,?,?,?,UNIX_TIMESTAMP())',[$uid,2,$target,$reason])->rowCount();
     p_review_enqueue(2,$target);if($fresh){q('UPDATE mv_post_review SET state=0,updated=UNIX_TIMESTAMP() WHERE target_type=2 AND target_id=? AND state=1',[$target]);if(function_exists('mv_system_insert'))mv_system_insert($uid,'rep_ack',(string)$target);}
   });out(['ok'=>1]);
 }
 if($a==='p_grid_get'){$rows=p_grid_rows($uid);out(['items'=>p_cards($rows,$uid),'version'=>p_grid_version($rows)]);}
 if($a==='p_wellbeing_get'){rl('wellbeingread:'.$uid,60,60);out(p_wellbeing($uid)+['voice_comments'=>(bool)q('SELECT enabled FROM mv_post_voice_policy WHERE user_id=?',[$uid])->fetchColumn()]);}
 if($a==='p_prompt')out(['prompt'=>p_wellbeing($uid)['prompts']?p_daily_prompt():null]);
 if($a==='p_memories')p_memories($uid);
 if(in_array($a,['p_reels','p_reels_recent','p_reels_start'],true)){if(!p_reels_enabled())err('Reels are temporarily unavailable',503);if($a==='p_reels_start')p_discover_start($uid,true);if($a==='p_reels')p_discover_page($uid,true);if(isset($_GET['feed'])){if(isset($_GET['stage']))err('Invalid Reel feed');out(p_reel_social_page($uid));}if(isset($_GET['stage']))p_reel_fallback($uid);p_feed($a,$uid);}
 if(in_array($a,['p_reel_explore_start','p_reel_explore'],true)){if(!p_reels_enabled())err('Reels unavailable',503);if($a==='p_reel_explore_start')p_discover_start($uid,true,true);p_reel_explore_page($uid);}
 if($a==='p_for_you')p_discover_page($uid);
 if(in_array($a,['p_chunk_status','p_draft_get','p_draft_media'],true)){if($a==='p_chunk_status')p_upload_actions($a,$in,$uid);else p_draft_actions($a,$in,$uid);}
 if($a==='p_places'){$term=p_text($_GET['q']??'',60);if(mb_strlen($term)<2)out(['items'=>[]]);rl('postplaces:'.$uid,60,60);$rows=q('SELECT p.place,COUNT(*) c FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE a.priv=0 AND p.audience=0 AND p.sensitive=0 AND p.place<>\'\' AND LOCATE(?,p.place)>0 AND '.p_vis($uid).' GROUP BY p.place ORDER BY c DESC,p.place LIMIT 8',[$term])->fetchAll();out(['items'=>array_column($rows,'place')]);}
 if($a==='p_preview'){
  $keys=explode(',',(string)($_GET['keys']??''));$keys=array_values(array_unique(array_filter(array_slice($keys,0,30),fn($v)=>preg_match('/^[A-Za-z0-9]{11}$/D',$v))));if(!$keys)out(['items'=>[]]);$ph=implode(',',array_fill(0,count($keys),'?'));out(['items'=>q('SELECT p.pk,a.username,a.name,a.avatar,p.sensitive,CASE WHEN p.sensitive=0 THEN LEFT(p.caption,160) ELSE NULL END caption,CASE WHEN p.sensitive=0 THEN (SELECT MIN(m.pos) FROM mv_post_media m WHERE m.post_id=p.id) ELSE NULL END thumb_pos,CASE WHEN p.sensitive=0 THEN (SELECT COUNT(*) FROM mv_post_media m WHERE m.post_id=p.id) ELSE 0 END media_count FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.pk IN ('.$ph.') AND '.p_vis($uid),$keys)->fetchAll()]);
 }
 if($post){rl('posts:'.$uid,180,60);if($a!=='p_chunk_put')p_cleanup();}
 if($a==='p_voice_add')p_voice_add($uid);
 if($a==='p_review_decide')p_review_actions($a,$in,$uid);
 if($a==='p_grid_order')p_grid_order($uid,$in);
 if($a==='p_creator_summary')p_creator_summary($uid);
 if($a==='p_voice_policy'){q('INSERT INTO mv_post_voice_policy VALUES(?,?) ON DUPLICATE KEY UPDATE enabled=VALUES(enabled)',[$uid,!empty($in['enabled'])?1:0]);out(['ok'=>1]);}
 if($a==='p_wellbeing_set'){
  rl('wellbeingwrite:'.$uid,20,60);
  $prefs=mv_db_transaction(function()use($uid,$in){
   mv_lock_accounts($uid);$old=p_wellbeing($uid);
   $minutes=p_enum($in['reminder']??$old['reminder'],120);if(!in_array($minutes,[0,15,30,45,60,90,120],true))err('Invalid reminder');
   foreach(['memories','prompts','hide_counts'] as $key){if(array_key_exists($key,$in)&&!in_array($in[$key],[true,false,0,1],true))err('Invalid wellbeing preference');}
   q('INSERT INTO mv_post_wellbeing VALUES(?,?,?,?,?) ON DUPLICATE KEY UPDATE memories=VALUES(memories),prompts=VALUES(prompts),hide_counts=VALUES(hide_counts),reminder=VALUES(reminder)',[$uid,(int)($in['memories']??$old['memories']),(int)($in['prompts']??$old['prompts']),(int)($in['hide_counts']??$old['hide_counts']),$minutes]);return p_wellbeing($uid);
  });out($prefs);
 }
 if(in_array($a,['p_chunk_start','p_chunk_put','p_chunk_finish','p_chunk_cancel'],true))p_upload_actions($a,$in,$uid);
 if(in_array($a,['p_draft_save','p_draft_del'],true))p_draft_actions($a,$in,$uid);
 if(in_array($a,['p_collab_list','p_collab_inbox','p_collab_invite','p_collab_remove','p_collab_accept','p_collab_leave'],true))p_collab_actions($a,$in,$uid);
 if($a==='p_discover_start')p_discover_start($uid);
 if($a==='p_quote_create')p_quote_create($in,$uid);
 if($a==='p_quotes'){$r=p_owner($_GET['pk']??'',$uid);$u=(int)$uid;out(['items'=>q('SELECT p.pk,a.username,p.publish_at FROM mv_post_quotes z JOIN mv_posts p ON p.id=z.post_id JOIN users a ON a.id=p.user_id WHERE z.source_id=? AND '.p_vis($u).' ORDER BY z.post_id DESC LIMIT 100',[$r['id']])->fetchAll()]);}
 if($a==='p_quote_remove'){$db->beginTransaction();$r=p_owner($in['pk']??'',$uid,true);$quote=$in['quote']??'';if(!is_string($quote)||!preg_match('/^[A-Za-z0-9]{11}$/D',$quote))err('Quote unavailable',404);q('DELETE z FROM mv_post_quotes z JOIN mv_posts p ON p.id=z.post_id WHERE z.source_id=? AND p.pk=?',[$r['id'],$quote]);$db->commit();out(['ok'=>1]);}
 if($a==='p_collections'){if(isset($_GET['pk'])){$r=p_available($_GET['pk'],$uid);out(['items'=>q('SELECT c.ck,c.name,c.created,EXISTS(SELECT 1 FROM mv_post_collection_items i WHERE i.collection_id=c.id AND i.post_id=?) AS `member` FROM mv_post_collections c WHERE c.user_id=? ORDER BY c.created DESC,c.id DESC LIMIT 100',[$r['id'],$uid])->fetchAll()]);}out(['items'=>q('SELECT ck,name,created FROM mv_post_collections WHERE user_id=? ORDER BY created DESC,id DESC LIMIT 100',[$uid])->fetchAll()]);}
 if(in_array($a,['p_col_create','p_col_rename','p_col_del'],true)){
   $db->beginTransaction();mv_lock_accounts($uid);
   if($a==='p_col_create'){$name=p_text($in['name']??'',60);if($name==='')err('Enter a collection name');$old=q('SELECT ck,name FROM mv_post_collections WHERE user_id=? AND name=?',[$uid,$name])->fetch();if($old){$db->commit();out($old);}if((int)q('SELECT COUNT(*) FROM mv_post_collections WHERE user_id=?',[$uid])->fetchColumn()>=100)err('Collection limit reached',409);$ck=p_pk();q('INSERT INTO mv_post_collections(ck,user_id,name,created) VALUES(?,?,?,UNIX_TIMESTAMP())',[$ck,$uid,$name]);$db->commit();out(['ck'=>$ck,'name'=>$name]);}
   $c=p_collection($in['collection']??'',$uid);if($a==='p_col_del')q('DELETE FROM mv_post_collections WHERE id=? AND user_id=?',[$c['id'],$uid]);else{$name=p_text($in['name']??'',60);if($name==='')err('Enter a collection name');if(q('SELECT 1 FROM mv_post_collections WHERE user_id=? AND name=? AND id<>?',[$uid,$name,$c['id']])->fetchColumn())err('That collection already exists',409);q('UPDATE mv_post_collections SET name=? WHERE id=? AND user_id=?',[$name,$c['id'],$uid]);}$db->commit();out(['ok'=>1]);
 }
 if($a==='p_reel_search')p_reel_search($uid);
 if($a==='p_search_trending'){rl('searchtrend:'.$uid,12,60);out(['items'=>p_search_trending($uid,p_reels_enabled()&&($_GET['kind']??'')==='reels')]);}
 if($a==='p_search_posts')rl('searchposts:'.$uid,30,60);
 if(in_array($a,['p_feed','p_feed_new','p_user','p_saved','p_manage','p_explore','p_tag','p_close_feed','p_tagged','p_search_posts'],true))p_feed($a,$uid);
 if($a==='p_profile_count'){$name=p_text($_GET['u']??'',20);$u=(int)$uid;rl('postprofilecount:'.$uid,60,60);$count=q('SELECT COUNT(*) FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE '.p_vis($u).' AND '.p_profile_gate($u).' AND (a.username=? OR EXISTS(SELECT 1 FROM mv_post_collabs c JOIN users cu ON cu.id=c.user_id WHERE c.post_id=p.id AND '.p_collab_active().' AND cu.username=?))',[$name,$name,$name])->fetchColumn();out(['count'=>(int)$count]);}
 if($a==='p_get'){$r=p_available($_GET['pk']??'',$uid);$rows=q('SELECT '.p_select().' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.id=? AND '.p_vis($uid),[$r['id']])->fetchAll();if(!$rows)err("This post isn't available",404);out(p_cards($rows,$uid)[0]);}
 if($a==='p_suggest'){
   $s=p_text($_GET['q']??'',60);if($s==='')out(['people'=>[],'tags'=>[]]);$like=str_replace(['!','%','_'],['!!','!%','!_'],$s).'%';
   $people=q("SELECT username,name FROM users a WHERE a.act=1 AND username LIKE ? ESCAPE '!' AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=? AND b.blocked=a.id) OR (b.blocker=a.id AND b.blocked=?)) ORDER BY EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=? AND f.followee_id=a.id AND f.status=1) DESC,username LIMIT 8",[$like,$uid,$uid,$uid])->fetchAll();
   $tags=q("SELECT DISTINCT h.tag FROM mv_post_tags h JOIN mv_posts p ON p.id=h.post_id JOIN users a ON a.id=p.user_id WHERE h.tag LIKE ? ESCAPE '!' AND ".p_discovery_public_where($uid).' ORDER BY h.tag LIMIT 8',[$like])->fetchAll(PDO::FETCH_COLUMN);out(['people'=>$people,'tags'=>$tags]);
 }
 if($a==='p_cf_list'){out(q('SELECT a.username,a.name FROM mv_post_cf c JOIN users a ON a.id=c.peer_id WHERE c.user_id=? AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=c.user_id AND b.blocked=c.peer_id) OR (b.blocker=c.peer_id AND b.blocked=c.user_id)) LIMIT 100',[$uid])->fetchAll());}
 if($a==='p_prefs_get'){$prefs=q('SELECT hidden_words,quiet FROM mv_post_prefs WHERE user_id=?',[$uid])->fetch()?:['hidden_words'=>'','quiet'=>0];$prefs['notif_mask']=p_notif_mask($uid);$prefs['reel_milestones']=p_reel_milestone_enabled($uid);out($prefs);}
 if($a==='p_prefs'){$words=p_text($in['hidden_words']??'',1000);$mask=array_key_exists('notif_mask',$in)?p_enum($in['notif_mask'],31):null;if(array_key_exists('reel_milestones',$in)&&!in_array($in['reel_milestones'],[true,false,0,1],true))err('Invalid milestone preference');$db->beginTransaction();mv_lock_accounts($uid);q('INSERT INTO mv_post_prefs VALUES(?,?,?) ON DUPLICATE KEY UPDATE hidden_words=VALUES(hidden_words),quiet=VALUES(quiet)',[$uid,$words,!empty($in['quiet'])?1:0]);if(array_key_exists('voice_comments',$in))q('INSERT INTO mv_post_voice_policy VALUES(?,?) ON DUPLICATE KEY UPDATE enabled=VALUES(enabled)',[$uid,!empty($in['voice_comments'])?1:0]);if($mask!==null)q('INSERT INTO settings(k,v) VALUES(?,?) ON DUPLICATE KEY UPDATE v=VALUES(v)',[p_notif_pref_key($uid),(string)$mask]);if(array_key_exists('reel_milestones',$in))q('INSERT INTO settings(k,v) VALUES(?,?) ON DUPLICATE KEY UPDATE v=VALUES(v)',[p_reel_milestone_pref_key($uid),!empty($in['reel_milestones'])?'1':'0']);$db->commit();out(['ok'=>1]);}
 if($a==='p_cf'||$a==='p_mute'){
   $peer=q('SELECT id FROM users WHERE username=?',[p_text($in['username']??'',20)])->fetchColumn();if(!$peer||$peer==$uid||is_blocked($uid,$peer))err('Account unavailable',404);
   $table=$a==='p_cf'?'mv_post_cf':'mv_post_mutes';if(!empty($in['on']))q("INSERT IGNORE INTO $table VALUES(?,?)",[$uid,$peer]);else q("DELETE FROM $table WHERE user_id=? AND peer_id=?",[$uid,$peer]);out(['ok'=>1]);
 }
 if($a==='p_up'){
   rl('postup:'.$uid,60,3600);$f=$_FILES['media']??null;$mime=p_upload_file($f,p_limit());$made=[];$kind=0;
   // Serialize quota check per account, including simultaneous tabs.
   $db->beginTransaction();mv_lock_accounts($uid);
   $attempt=isset($_POST['attempt'])?p_key($_POST['attempt']):null;$digest=null;
   if($attempt!==null){$posterDigest='';if($mime==='video/mp4'){$poster=$_FILES['poster']??null;p_upload_file($poster,min(p_limit(),10000000));$posterDigest=hash_file('sha256',$poster['tmp_name']);}$digest=hash('sha256',hash_file('sha256',$f['tmp_name']).':'.$posterDigest);$existing=q('SELECT s.user_id,s.created,r.digest FROM mv_post_stage s LEFT JOIN mv_post_stage_receipts r ON r.token=s.token WHERE s.token=? FOR UPDATE',[$attempt])->fetch();if($existing){if((int)$existing['user_id']!==(int)$uid||!is_string($existing['digest'])||!hash_equals($existing['digest'],$digest))err('Upload attempt unavailable',409);if((int)$existing['created']<=time()-86400)err('Upload attempt expired',409);$db->commit();out(['token'=>$attempt]);}}
   if((int)q('SELECT COALESCE(SUM(bytes),0) FROM mv_post_stage WHERE user_id=? AND created>UNIX_TIMESTAMP()-86400',[$uid])->fetchColumn()+p_pending_bytes($uid)+filesize($f['tmp_name'])>100000000)err('Upload quota reached',429);
   try{
     if($mime==='video/mp4'){$dur=p_mp4_duration($f['tmp_name']);if($dur<=0||$dur>120)err('Use a standard MP4 video up to 2 minutes');$poster=$_FILES['poster']??null; // Validate before generating any files.
       p_upload_file($poster,min(p_limit(),10000000));[$unused,$thumb,$full,$w,$h]=p_image($poster,$made);unlink(p_path($unused));$made=array_values(array_diff($made,[$unused]));$file=bin2hex(random_bytes(16)).'.mp4';$made[]=$file;if(!move_uploaded_file($f['tmp_name'],p_path($file)))throw new RuntimeException('Video store failed');p_reel_faststart_upload($file);$kind=1;
     }else{[$file,$thumb,$full,$w,$h]=p_image($f,$made);}
     $token=$attempt??bin2hex(random_bytes(16));$bytes=0;foreach($made as $n)$bytes+=filesize(p_path($n));if((int)q('SELECT COALESCE(SUM(bytes),0) FROM mv_post_stage WHERE user_id=? AND created>UNIX_TIMESTAMP()-86400',[$uid])->fetchColumn()+p_pending_bytes($uid)+$bytes>100000000){$db->rollBack();foreach($made as $n)if(is_file(p_path($n)))unlink(p_path($n));err('Upload quota reached',429);}q('INSERT INTO mv_post_stage VALUES(?,?,?,?,?,?,?,?,?,UNIX_TIMESTAMP())',[$token,$uid,$kind,$file,$thumb,$full,$w,$h,$bytes]);if($attempt!==null)q('INSERT INTO mv_post_stage_receipts VALUES(?,?)',[$token,$digest]);$db->commit();out(['token'=>$token]);
   }catch(Throwable $e){if($db->inTransaction())$db->rollBack();foreach($made as $n)if(is_file(p_path($n)))unlink(p_path($n));throw $e;}
 }
 if($a==='p_home_restore')p_home_restore($uid);
 if($a==='p_home_suggestions'){
  rl('homesuggest:'.$uid,30,60);
  $rows=q('SELECT a.username,a.name,MAX(p.publish_at) recent FROM (SELECT id FROM mv_posts WHERE publish_at BETWEEN UNIX_TIMESTAMP()-604800 AND UNIX_TIMESTAMP() AND archived=0 AND deleted_at IS NULL ORDER BY publish_at DESC,id DESC LIMIT 300) recent JOIN mv_posts p ON p.id=recent.id JOIN users a ON a.id=p.user_id WHERE a.act=1 AND '.p_discover_where($uid).' GROUP BY a.id,a.username,a.name ORDER BY recent DESC,a.username LIMIT 6')->fetchAll();out(['people'=>$rows]);
 }
 if($a==='p_tag_suggest'){
  rl('tagsuggest:'.$uid,60,60);$term=p_text($_GET['q']??'',20);if(!preg_match('/^[a-z0-9_.]{1,20}$/D',$term))out(['people'=>[]]);
  $prefix=str_replace(['!','%','_'],['!!','!%','!_'],$term).'%';$u=(int)$uid;
  out(['people'=>q("SELECT t.username,t.name FROM users t LEFT JOIN mv_post_tag_policy tp ON tp.user_id=t.id WHERE t.username LIKE ? ESCAPE '!' AND t.act=1 AND (t.id=$u OR (t.priv=0 AND COALESCE(tp.mode,0)<>2)) AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=$u AND b.blocked=t.id) OR (b.blocker=t.id AND b.blocked=$u)) ORDER BY t.username LIMIT 8",[$prefix])->fetchAll()]);
 }
 if($a==='p_tag_policy_get'){out(['mode'=>(int)q('SELECT mode FROM mv_post_tag_policy WHERE user_id=?',[$uid])->fetchColumn()]);}
 if($a==='p_tag_policy_set'){rl('tagpolicy:'.$uid,20,60);$mode=p_enum($in['mode']??-1,2);$db->beginTransaction();mv_lock_accounts($uid);q('INSERT INTO mv_post_tag_policy VALUES(?,?) ON DUPLICATE KEY UPDATE mode=VALUES(mode)',[$uid,$mode]);$db->commit();out(['mode'=>$mode]);}
 if($a==='p_tag_inbox'){rl('taginbox:'.$uid,60,60);out(['items'=>q('SELECT p.pk,m.pos,a.username FROM mv_post_media_tag_details td JOIN mv_post_media m ON m.id=td.media_id JOIN mv_posts p ON p.id=m.post_id JOIN users a ON a.id=p.user_id WHERE td.user_id=? AND td.status=0 AND p.sensitive=0 AND '.p_vis($uid).' ORDER BY td.media_id DESC LIMIT 50',[$uid])->fetchAll()]);}
 if($a==='p_tag_decide'){rl('tagdecide:'.$uid,60,60);$db->beginTransaction();mv_lock_accounts($uid);$r=p_available($in['pk']??'',$uid,true);$pos=p_enum($in['pos']??-1,9);$mid=q('SELECT id FROM mv_post_media WHERE post_id=? AND pos=?',[$r['id'],$pos])->fetchColumn();if(!$mid)err('Tag unavailable',404);if(!empty($in['approve']))q('UPDATE mv_post_media_tag_details SET status=1 WHERE media_id=? AND user_id=? AND status=0',[$mid,$uid]);else q('DELETE FROM mv_post_media_tags WHERE media_id=? AND user_id=?',[$mid,$uid]);$db->commit();out(['ok'=>1]);}
 if($a==='p_media_tag_remove'){$pk=$in['pk']??'';$r=p_available($pk,$uid);$pos=p_enum($in['pos']??-1,9);$name=$in['username']??'';if(!is_string($name)||!preg_match('/^[a-z0-9_.]{3,20}$/D',$name))err('Tag unavailable',404);q('DELETE mt FROM mv_post_media_tags mt JOIN mv_post_media m ON m.id=mt.media_id JOIN mv_posts p ON p.id=m.post_id JOIN users t ON t.id=mt.user_id WHERE p.id=? AND m.pos=? AND t.username=? AND (p.user_id=? OR t.id=?)',[$r['id'],$pos,$name,$uid,$uid]);out(['ok'=>1]);}
 if($a==='p_create'){
   $key=p_key($in['client_key']??'');rl('postcreate:'.$uid,20,3600);$db->beginTransaction();mv_lock_accounts($uid);
   $receipt=p_publish_receipt($uid,$key);if($receipt['committed']){$db->commit();out(['pk'=>$receipt['pk'],'state'=>$receipt['state']]);}if($receipt['state']==='cancelled')err('Publishing attempt cancelled',409);
   if((int)q('SELECT COUNT(*) FROM mv_posts WHERE user_id=? AND created>UNIX_TIMESTAMP()-86400',[$uid])->fetchColumn()+p_recent_purged_publish_count($uid)>=50)err('Daily post limit reached',429);
   $caption=p_text($in['caption']??'',2200);$slides=$in['media']??[];$opts=$in['poll']??[];
   if(!is_array($slides)||count($slides)>10||!is_array($opts)||(count($opts)!==0&&(count($opts)<2||count($opts)>4)))err('Invalid media or poll');
   if(!$slides&&!$opts&&$caption==='')err('Write something or add media');
   if(!$slides&&!$opts&&($in['remix_source']??'')==='')p_caption_spam_guard($uid,$caption);
   if(preg_match_all('/#[\p{L}\p{M}\p{N}_]+/u',$caption)>30||preg_match_all('/@[A-Za-z0-9_]+/u',$caption)>20||preg_match_all('~https?://~i',$caption)>8)err('Too many tags, mentions or links');
   $opts=array_map(fn($v)=>p_text($v,40),$opts);if(in_array('',$opts,true)||count(array_unique($opts))!==count($opts))err('Use distinct non-empty poll choices');
   $aud=p_enum($in['audience']??0,3);$cm=p_enum($in['comments_mode']??0,2);$place=p_text($in['place']??'',60);$vibe=p_text($in['vibe']??'',24);$publish=max(time(),(int)($in['publish_at']??0));if($publish>time()+2592000)err('Schedule within 30 days');
   $expiryDays=p_enum($in['expire_days']??0,7);if(!in_array($expiryDays,[0,1,7],true))err('Invalid expiration');$expires=$expiryDays?$publish+$expiryDays*86400:null;
   $days=(int)($in['poll_days']??1);if(!in_array($days,[1,3,7],true))err('Invalid poll duration');
   $source=null;$sourceKey=$in['remix_source']??'';if($sourceKey!==''){if(!p_reels_enabled())err('Reels are temporarily unavailable',503);if(count($slides)!==1||$opts||$publish>time()+5)err('A response remix requires one video and immediate publishing');$source=p_remix_source($sourceKey,$uid);if(!q('SELECT 1 FROM mv_posts p WHERE p.id=?'.p_reel_filter(),[$source['id']])->fetchColumn())err('Reel unavailable',404);}
   $pk=p_pk();q('INSERT INTO mv_posts(pk,user_id,client_key,caption,audience,comments_mode,hide_likes,`sensitive`,vibe,place,created,publish_at,expires) VALUES(?,?,?,?,?,?,?,?,?,?,UNIX_TIMESTAMP(),?,?)',[$pk,$uid,$key,$caption,$aud,$cm,!empty($in['hide_likes'])?1:0,!empty($in['sensitive'])?1:0,$vibe,$place,$publish,$expires]);$id=$db->lastInsertId();
   foreach(array_values($slides) as $pos=>$sl){if(!is_array($sl))err('Invalid slide');$tok=p_key($sl['token']??'');$alt=p_text($sl['alt']??'',300);$note=p_media_note($sl);$m=q('SELECT kind,file,thumb,fullfile,w,h FROM mv_post_stage WHERE token=? AND user_id=? AND created>UNIX_TIMESTAMP()-86400 FOR UPDATE',[$tok,$uid])->fetch();if(!$m)err('Upload expired or unavailable',409);
     if(defined('MAYURIC_NATIVE_INTERNAL')&&(int)$m['kind']!==0&&!mv_native_gallery_enabled())err('Native video publishing not enabled',403);
     if($source&&(int)$m['kind']!==1)err('A response remix requires a video');q('INSERT INTO mv_post_media(post_id,pos,kind,file,thumb,fullfile,w,h,alt) VALUES(?,?,?,?,?,?,?,?,?)',array_merge([$id,$pos],array_values($m),[$alt]));$mediaId=$db->lastInsertId();p_media_note_save($mediaId,$note,$uid);if($pos===0&&count($slides)===1&&(int)$m['kind']===1){p_reel_publish_limit($uid,$id);if(!p_reel_meta_store($id,$m['file'],(int)$m['w'],(int)$m['h']))throw new RuntimeException('Reel metadata unavailable');}q('DELETE FROM mv_post_stage WHERE token=?',[$tok]);}
   foreach($opts as $pos=>$label)q('INSERT INTO mv_post_options(post_id,pos,label,ends) VALUES(?,?,?,?)',[$id,$pos,$label,$publish+$days*86400]);
   if($source)q('INSERT INTO mv_post_quotes VALUES(?,?,UNIX_TIMESTAMP())',[$id,$source['id']]);p_tags($id,$caption);p_set_music($id,$in);p_set_remix($id,$in);p_audio_store($id,$in,true);p_audio_attach($id,$in,$uid);$targets=p_caption_mentions($id,$pk,$caption,$uid);if($source){$to=(int)$source['user_id'];if($to!=$uid&&q('SELECT 1 FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.id=? AND '.p_vis($to),[$id])->fetchColumn()&&p_notify($to,'pquote',$pk))array_unshift($targets,$to);}q('INSERT INTO mv_post_publish_attempts VALUES(?,?,?,UNIX_TIMESTAMP())',[$uid,$key,$pk]);q('DELETE FROM mv_post_drafts WHERE user_id=? AND client_key=?',[$uid,$key]);$db->commit();p_push_many($targets,['pk'=>$pk,'state'=>$publish>time()?'scheduled':'published']);
 }
 $pk=$post?($in['pk']??''):($_GET['pk']??'');
 if(in_array($a,['p_edit','p_del','p_restore','p_archive','p_pin','p_purge','p_insights'],true)){
   if($a==='p_insights'){$r=p_owner($pk,$uid);out(q('SELECT like_c,cmt_c,save_c,share_c,view_c FROM mv_posts WHERE id=?',[$r['id']])->fetch());}
   [$files,$targets,$reel]=mv_db_transaction(function()use($a,$in,$uid,$pk){mv_lock_accounts($uid);$r=p_owner($pk,$uid,true);$id=$r['id'];$files=[];$targets=[];$reel=(bool)q('SELECT 1 FROM mv_posts p WHERE p.id=?'.p_reel_filter(),[$id])->fetchColumn();
   if(array_key_exists('cover_token',$in)&&$a!=='p_edit')err('Invalid cover operation');
   if($a==='p_edit'){if(array_key_exists('audio_source',$in)||array_key_exists('audio_start_ms',$in)||!empty($in['music'])&&q('SELECT 1 FROM mv_post_audio_uses WHERE post_id=?',[$id])->fetchColumn())err('Published audio attribution cannot be changed');if($r['deleted_at'])err('Restore the post first');$caption=p_text($in['caption']??$r['caption'],2200);if(preg_match_all('/#[\p{L}\p{M}\p{N}_]+/u',$caption)>30||preg_match_all('/@[A-Za-z0-9_]+/u',$caption)>20||preg_match_all('~https?://~i',$caption)>8)err('Too many tags, mentions or links');q('UPDATE mv_posts SET edited_at=IF(BINARY caption<>BINARY ?,UNIX_TIMESTAMP(),edited_at),caption=?,audience=?,comments_mode=?,hide_likes=?,`sensitive`=?,place=?,vibe=? WHERE id=?',[$caption,$caption,p_enum($in['audience']??$r['audience'],3),p_enum($in['comments_mode']??$r['comments_mode'],2),!empty($in['hide_likes']??$r['hide_likes'])?1:0,!empty($in['sensitive']??$r['sensitive'])?1:0,p_text($in['place']??$r['place'],60),p_text($in['vibe']??$r['vibe'],24),$id]);p_tags($id,$caption);p_set_music($id,$in);p_set_remix($id,$in);p_audio_store($id,$in);
     if(array_key_exists('cover_token',$in)){
       if(!$reel||!p_reels_enabled()||$r['archived']||$r['publish_at']>time()||($r['expires']!==null&&$r['expires']<=time()))err('Published Reel unavailable',409);
       if(q('SELECT 1 FROM mv_post_review WHERE target_type=0 AND target_id=? AND state=2',[$id])->fetchColumn())err('Reel under moderation',409);
       $token=p_key($in['cover_token']);$cover=q('SELECT file,thumb,fullfile FROM mv_post_stage WHERE token=? AND user_id=? AND kind=0 AND created>UNIX_TIMESTAMP()-86400 FOR UPDATE',[$token,$uid])->fetch();if(!$cover)err('Cover upload expired or unavailable',409);
       $old=q('SELECT thumb,fullfile FROM mv_post_media WHERE post_id=? AND pos=0 AND kind=1 FOR UPDATE',[$id])->fetch();if(!$old)err('Reel unavailable',409);
       q('UPDATE mv_post_media SET thumb=?,fullfile=? WHERE post_id=? AND pos=0 AND kind=1',[$cover['thumb'],$cover['fullfile'],$id]);q('DELETE FROM mv_post_stage WHERE token=? AND user_id=?',[$token,$uid]);$files=[$old,['file'=>$cover['file']]];q('UPDATE mv_posts SET edited_at=UNIX_TIMESTAMP() WHERE id=?',[$id]);
     }
     if($reel&&($caption!==$r['caption']||array_key_exists('cover_token',$in)))q('UPDATE mv_post_review SET state=0,updated=UNIX_TIMESTAMP() WHERE target_type=0 AND target_id=? AND state=1',[$id]);
     $targets=p_caption_mentions($id,$pk,$caption,$uid);}
   if($a==='p_del')q('UPDATE mv_posts SET deleted_at=COALESCE(deleted_at,UNIX_TIMESTAMP()),pinned_at=NULL WHERE id=?',[$id]);
   if($a==='p_restore'){if($r['deleted_at']&&$r['deleted_at']<time()-2592000)err('Restore window expired',409);if($r['deleted_at']||$r['archived']||($r['expires']!==null&&$r['expires']<=time()))q('UPDATE mv_posts SET deleted_at=NULL,archived=0,expires=NULL,pinned_at=NULL WHERE id=?',[$id]);}
   if($a==='p_archive')q('UPDATE mv_posts SET archived=?,pinned_at=NULL WHERE id=?',[!empty($in['on'])?1:0,$id]);
   if($a==='p_pin'){if($r['deleted_at']||$r['archived']||$r['publish_at']>time()||($r['expires']!==null&&$r['expires']<=time()))err('Post unavailable');if(!empty($in['on'])&&(int)q('SELECT COUNT(*) FROM mv_posts WHERE user_id=? AND pinned_at IS NOT NULL AND deleted_at IS NULL AND archived=0 AND (expires IS NULL OR expires>UNIX_TIMESTAMP()) AND id<>?',[$uid,$id])->fetchColumn()>=3)err('You can pin up to three posts',409);q('UPDATE mv_posts SET pinned_at=? WHERE id=?',[!empty($in['on'])?time():null,$id]);}
   if($a==='p_purge'){if(!$r['deleted_at'])err('Delete the post first');$files=q('SELECT file,thumb,fullfile FROM mv_post_media WHERE post_id=?',[$id])->fetchAll();q('INSERT IGNORE INTO mv_post_publish_attempts(user_id,client_key,pk,created) SELECT user_id,client_key,pk,created FROM mv_posts WHERE id=?',[$id]);p_reel_purge_references([$id]);q('DELETE FROM mv_posts WHERE id=?',[$id]);}
   p_queue_files($files);return [$files,$targets,$reel];});if($files){try{p_gc_files();}catch(Throwable $e){error_log('Mayuric post cleanup pending: '.$e->getMessage());}}if($reel)error_log('Mayuric Reel creator action '.json_encode(['action'=>$a,'actor'=>(int)$uid,'pk'=>$pk,'cover'=>array_key_exists('cover_token',$in)]));p_push_many($targets,['ok'=>1]);
 }
 if($a==='p_likers'){
   rl('postlikers:'.$uid,60,60);$r=p_available($pk,$uid);$u=(int)$uid;
   // Same conservative identity policy as feed previews. No identity enumeration on restricted/sensitive posts or hidden counts.
   $before=filter_var($_GET['before']??0,FILTER_VALIDATE_INT);if($before===false||$before<0)err('Invalid cursor');
   $args=[$r['id']];$cursor='';if($before){$cursor=' AND lr.user_id>?';$args[]=$before;}
   $items=q("SELECT lr.user_id,lu.username,lu.name,lu.avatar,lr.emoji FROM mv_post_reacts lr JOIN users lu ON lu.id=lr.user_id JOIN mv_posts p ON p.id=lr.post_id JOIN users a ON a.id=p.user_id WHERE p.id=? AND p.audience=0 AND a.priv=0 AND p.sensitive=0 AND p.hide_likes=0 AND ".p_vis($u)." AND (lu.priv=0 OR lu.id=$u OR EXISTS(SELECT 1 FROM follows lf WHERE lf.follower_id=$u AND lf.followee_id=lu.id AND lf.status=1)) AND NOT EXISTS(SELECT 1 FROM blocks lb WHERE (lb.blocker=$u AND lb.blocked=lu.id) OR (lb.blocked=$u AND lb.blocker=lu.id) OR (lb.blocker=p.user_id AND lb.blocked=lu.id) OR (lb.blocked=p.user_id AND lb.blocker=lu.id)) AND NOT EXISTS(SELECT 1 FROM mv_post_collabs lc JOIN users cu ON cu.id=lc.user_id WHERE lc.post_id=p.id AND lc.status=1 AND EXISTS(SELECT 1 FROM blocks cb WHERE (cb.blocker=lu.id AND cb.blocked=cu.id) OR (cb.blocked=lu.id AND cb.blocker=cu.id)))".$cursor." ORDER BY lr.user_id LIMIT 31",$args)->fetchAll();
   if(p_wellbeing($uid)['hide_counts'])out(['items'=>[],'before'=>null]);
   $more=count($items)>30;if($more)array_pop($items);$last=end($items);$next=$more?(int)$last['user_id']:null;foreach($items as &$x)unset($x['user_id']);unset($x);out(['items'=>$items,'before'=>$next]);
 }
 if($a==='p_cmt_list'){
   $r=p_available($pk,$uid);$focus=$_GET['focus']??null;
   if($focus!==null){
     $cid=filter_var($focus,FILTER_VALIDATE_INT);if(!$cid||$cid<1)err('Comment unavailable',404);
     $target=q('SELECT c.id,c.parent_id FROM mv_post_comments c WHERE c.id=? AND c.post_id=? AND '.p_comment_visible('c',$uid),[$cid,$r['id']])->fetch();
     if(!$target)err('Comment unavailable',404);$_GET['parent']=$target['parent_id']??0;
   }
   $parent=filter_var($_GET['parent']??0,FILTER_VALIDATE_INT);if($parent===false||$parent<0)err('Comment unavailable',404);if($parent&&!q('SELECT 1 FROM mv_post_comments c WHERE c.id=? AND c.post_id=? AND '.p_comment_visible('c',$uid),[$parent,$r['id']])->fetchColumn())err('Comment unavailable',404);$depth=$parent?p_comment_depth($parent,$r['id'])+1:0;$top=($_GET['sort']??'')==='top';$before=$_GET['before']??'';$u=(int)$uid;$args=[$uid,$r['user_id'],$uid,$r['user_id'],$r['id'],$parent];$order='c.id DESC';$cursor='';
   if($top){$order='c.pinned DESC,c.like_c DESC,c.id DESC';if(is_string($before)&&preg_match('/^([01]):(\d{1,10}):(\d{1,20})$/D',$before,$cm)){$pin=(int)$cm[1];$likes=(int)$cm[2];$ci=$cm[3];$cursor=' AND (c.pinned<? OR (c.pinned=? AND c.like_c<?) OR (c.pinned=? AND c.like_c=? AND c.id<?))';$args=array_merge($args,[$pin,$pin,$likes,$pin,$likes,$ci]);}}
   elseif($before!==''){$cursor=' AND c.id<?';$args[]=max(1,(int)$before);}
   if($focus!==null){$cursor=' AND c.id=?';$args=array_slice($args,0,6);$args[]=$cid;}
   $rows=q('SELECT c.id,c.parent_id,c.body,c.created,c.edited_at,c.pinned,c.hidden,c.like_c,cu.username,cu.name,cu.avatar,(c.user_id=?) mine,(c.user_id=?) creator,EXISTS(SELECT 1 FROM mv_post_comment_likes l WHERE l.comment_id=c.id AND l.user_id=?) liked,EXISTS(SELECT 1 FROM mv_post_comment_likes cl WHERE cl.comment_id=c.id AND cl.user_id=?) creator_liked,(SELECT COUNT(*) FROM mv_post_comments rc WHERE rc.post_id=c.post_id AND rc.parent_id=c.id AND '.p_comment_visible('rc',$u).') reply_count,EXISTS(SELECT 1 FROM mv_post_comments rc JOIN mv_posts rp ON rp.id=rc.post_id WHERE rc.post_id=c.post_id AND rc.parent_id=c.id AND rc.user_id=rp.user_id AND '.p_comment_visible('rc',$u).') creator_replied,EXISTS(SELECT 1 FROM mv_post_voice v WHERE v.comment_id=c.id) voice FROM mv_post_comments c JOIN users cu ON cu.id=c.user_id JOIN mv_posts p ON p.id=c.post_id JOIN users a ON a.id=p.user_id WHERE '.p_vis($u).' AND c.post_id=? AND COALESCE(c.parent_id,0)=? AND '.p_comment_visible('c',$u,true,true).' '. $cursor.' ORDER BY '.$order.' LIMIT 21',$args)->fetchAll();
   if($focus!==null&&!$rows)err('Comment unavailable',404);$more=count($rows)>20;if($more)array_pop($rows);$last=end($rows);$voice=p_voice_allowed($r['user_id']);foreach($rows as &$x){$x['depth']=$depth;$x['voice']=(bool)$x['voice'];$x['voice_available']=$x['voice']&&$voice;}unset($x);out(['parent'=>$parent,'focused'=>$focus!==null,'voice_allowed'=>$voice&&($uid==$r['user_id']||($r['comments_mode']!=2&&($r['comments_mode']!=1||p_follow($uid,$r['user_id'])))),'items'=>$rows,'before'=>$more?($top?$last['pinned'].':'.$last['like_c'].':'.$last['id']:(string)$last['id']):null]);
 }
 if($a==='p_view'){
   rl('postview:'.$uid,30,60);$keys=$in['keys']??[];if(!is_array($keys)||count($keys)>20)err('Invalid view batch');
   $keys=array_values(array_unique(array_filter($keys,fn($k)=>is_string($k)&&preg_match('/^[A-Za-z0-9]{11}$/D',$k))));
   $targets=[];foreach($keys as $k){$target=mv_db_transaction(function()use($k,$uid){$filter=substr(p_reel_filter(),5);$r=q('SELECT p.id,p.pk,p.user_id,p.view_c,('.$filter.') is_reel,(a.act=1 AND a.priv=0 AND p.audience=0 AND p.sensitive=0) public_reel FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.pk=? AND '.p_vis($uid).' FOR UPDATE',[$k])->fetch();return $r?p_count_view($r,$uid):null;});if($target)$targets[]=$target;}p_push_many($targets,['ok'=>1]);
 }
 if($a==='p_story')rl('sp:'.$uid,20,3600);if($a==='p_cmt_add')rl('postcmt:'.$uid,30,60);if($a==='p_report'){rl('postreport:'.$uid,20,3600);rl('postreportday:'.$uid,100,86400);}
 $db->beginTransaction();
 // Serialize comment attempts and collection membership against actor-owned edits/deletion.
 if(in_array($a,['p_cmt_add','p_col_item'],true))mv_lock_accounts($uid);
 $r=p_available($pk,$uid,true);$id=$r['id'];$to=(int)$r['user_id'];$result=['ok'=>1];$notify=false;$targets=[];$reelContext=p_reel_mutation_context($uid,$id,$a,$in);
 switch($a){
 case 'p_react':
   $emoji=p_enum($in['emoji']??0,6);$old=q('SELECT emoji FROM mv_post_reacts WHERE post_id=? AND user_id=?',[$id,$uid])->fetchColumn();
   if($emoji){q('INSERT INTO mv_post_reacts VALUES(?,?,?) ON DUPLICATE KEY UPDATE emoji=VALUES(emoji)',[$id,$uid,$emoji]);if($old===false){q('UPDATE mv_posts SET like_c=like_c+1 WHERE id=?',[$id]);$notify=p_notify($to,'plike',$pk);p_reel_mutation_event($reelContext,$uid,$id,'like');}}
   elseif($old!==false){q('DELETE FROM mv_post_reacts WHERE post_id=? AND user_id=?',[$id,$uid]);q('UPDATE mv_posts SET like_c=GREATEST(CAST(like_c AS SIGNED)-1,0) WHERE id=?',[$id]);p_reel_mutation_event($reelContext,$uid,$id,'unlike');}
   $result=['reaction'=>$emoji,'like_c'=>($r['hide_likes']||p_wellbeing($uid)['hide_counts'])&&$uid!=$to?null:(int)q('SELECT like_c FROM mv_posts WHERE id=?',[$id])->fetchColumn()];break;
 case 'p_save':
   $on=!empty($in['on']);$n=$on?q('INSERT IGNORE INTO mv_post_saves VALUES(?,?,UNIX_TIMESTAMP())',[$uid,$id])->rowCount():q('DELETE FROM mv_post_saves WHERE user_id=? AND post_id=?',[$uid,$id])->rowCount();if($n)q('UPDATE mv_posts SET save_c=GREATEST(CAST(save_c AS SIGNED)+?,0) WHERE id=?',[$on?1:-1,$id]);if($n&&$on)p_reel_mutation_event($reelContext,$uid,$id,'save');$result=['saved'=>$on];break;
 case 'p_col_item':
   $c=p_collection($in['collection']??'',$uid,true);if(!empty($in['on'])){if(q('INSERT IGNORE INTO mv_post_saves VALUES(?,?,UNIX_TIMESTAMP())',[$uid,$id])->rowCount()){q('UPDATE mv_posts SET save_c=save_c+1 WHERE id=?',[$id]);p_reel_mutation_event($reelContext,$uid,$id,'save');}q('INSERT IGNORE INTO mv_post_collection_items VALUES(?,?,?)',[$uid,$c['id'],$id]);}else q('DELETE FROM mv_post_collection_items WHERE user_id=? AND collection_id=? AND post_id=?',[$uid,$c['id'],$id]);$result=['saved'=>(bool)q('SELECT 1 FROM mv_post_saves WHERE user_id=? AND post_id=?',[$uid,$id])->fetchColumn()];break;
 case 'p_hide':if(q('INSERT IGNORE INTO mv_post_hidden VALUES(?,?)',[$uid,$id])->rowCount())p_reel_mutation_event($reelContext,$uid,$id,($in['reel_feedback']??null)==='not_interested'?'not_interested':'hide');break;
 case 'p_story':
   $isReel=($in['reel']??false)===true;if($isReel)p_reel_link_row($pk,$uid);
   $attempt=p_key($in['client_key']??'');if(q('INSERT IGNORE INTO mv_post_shares VALUES(?,?,?)',[$uid,$id,$attempt])->rowCount()){q('INSERT INTO stories(user_id,kind,file,text,bg,music,mt,created,exp) VALUES(?,\'txt\',NULL,?,0,NULL,\'\',UNIX_TIMESTAMP(),UNIX_TIMESTAMP()+86400)',[$uid,'[['.($isReel?'reel':'post').':'.$pk.']]']);q('UPDATE mv_posts SET share_c=share_c+1 WHERE id=?',[$id]);p_reel_mutation_event($reelContext,$uid,$id,'share');}break;
 case 'p_share':
   if(($in['reel']??false)===true)p_reel_link_row($pk,$uid);
   if(q('INSERT IGNORE INTO mv_post_shares VALUES(?,?,?)',[$uid,$id,p_key($in['client_key']??'')])->rowCount()){q('UPDATE mv_posts SET share_c=share_c+1 WHERE id=?',[$id]);p_reel_mutation_event($reelContext,$uid,$id,'share');}break;
 case 'p_poll_vote':
   $pos=p_enum($in['pos']??-1,3);$prior=q('SELECT pos FROM mv_post_votes WHERE post_id=? AND user_id=?',[$id,$uid])->fetchColumn();if($prior!==false){$result=['vote'=>(int)$prior];break;}if(!q('SELECT 1 FROM mv_post_options WHERE post_id=? AND pos=? AND ends>UNIX_TIMESTAMP()',[$id,$pos])->fetchColumn())err('Poll has ended or option unavailable',409);
   if(q('INSERT IGNORE INTO mv_post_votes VALUES(?,?,?)',[$id,$uid,$pos])->rowCount())q('UPDATE mv_post_options SET votes=votes+1 WHERE post_id=? AND pos=?',[$id,$pos]);$result=['vote'=>(int)q('SELECT pos FROM mv_post_votes WHERE post_id=? AND user_id=?',[$id,$uid])->fetchColumn()];break;
 case 'p_cmt_add':
   if($uid!=$to&&($r['comments_mode']==2||($r['comments_mode']==1&&!p_follow($uid,$to))))err('Comments are restricted',403);
   $body=p_text($in['body']??'',1000);if($body==='')err('Write a comment');p_gif($body);$key=p_key($in['client_key']??'');$parent=p_comment_id($in['parent']??0,true);
   p_reply_parent($parent,$id,$uid);
   $words=q('SELECT hidden_words FROM mv_post_prefs WHERE user_id=?',[$to])->fetchColumn();$hidden=0;foreach(explode(',',(string)$words) as $word)if(trim($word)!==''&&mb_stripos($body,trim($word))!==false)$hidden=1;
   $prior=q('SELECT c.post_id,c.parent_id,c.body,EXISTS(SELECT 1 FROM mv_post_voice v WHERE v.comment_id=c.id) voice FROM mv_post_comments c WHERE c.user_id=? AND c.client_key=? FOR UPDATE',[$uid,$key])->fetch();if($prior){if((int)$prior['post_id']!==(int)$id||(int)$prior['parent_id']!==$parent||$prior['body']!==$body||$prior['voice'])err('Comment attempt already used',409);break;}
   p_comment_spam_guard($uid,$id,$body);
   $n=q('INSERT IGNORE INTO mv_post_comments(post_id,user_id,parent_id,client_key,body,created,hidden) VALUES(?,?,?,?,?,UNIX_TIMESTAMP(),?)',[$id,$uid,$parent?:null,$key,$body,$hidden])->rowCount();
   if($n){$cid=$db->lastInsertId();if(!$hidden){q('UPDATE mv_posts SET cmt_c=cmt_c+1 WHERE id=?',[$id]);$targets=p_reply_notifications($id,$pk,$cid,$parent,$to,$uid);p_reel_mutation_event($reelContext,$uid,$id,'comment');}$targets=array_merge($targets,p_comment_mentions($id,$pk,$cid,$body,$hidden,$uid));}break;
 case 'p_cmt_edit':case 'p_cmt_del':case 'p_cmt_like':case 'p_cmt_pin':
   $cid=p_comment_id($in['comment']??0);$c=q('SELECT id,user_id,created,hidden,deleted_at,body,parent_id,edited_at,(created>=UNIX_TIMESTAMP()-900) editable_now FROM mv_post_comments WHERE id=? AND post_id=? FOR UPDATE',[$cid,$id])->fetch();
   if($a==='p_cmt_del'&&$c&&$c['deleted_at']&&($uid==$c['user_id']||$uid==$to)&&!is_blocked($uid,$c['user_id']))break;
    if(!$c||$c['deleted_at']||($a!=='p_cmt_del'&&!q('SELECT 1 FROM mv_post_comments c WHERE c.id=? AND c.post_id=? AND '.p_comment_visible('c',$uid,true,$a==='p_cmt_edit'),[$cid,$id])->fetchColumn())||($c['hidden']&&$uid!=$c['user_id']&&$uid!=$to)||is_blocked($uid,$c['user_id']))err('Comment unavailable',404);
   if($a==='p_cmt_edit'){if(q('SELECT 1 FROM mv_post_voice WHERE comment_id=?',[$cid])->fetchColumn())err('Voice comments cannot be edited',403);if((int)$uid!==(int)$c['user_id'])err('Not allowed',403);$b=p_text($in['body']??'',1000);if($b==='')err('Write a comment');p_gif($b);if(array_key_exists('expected_body',$in)||array_key_exists('expected_edited_at',$in)){if(!is_string($in['expected_body']??null)||!is_int($in['expected_edited_at']??null)||$in['expected_edited_at']<0)err('Invalid edit precondition');if($c['body']===$b)break;if(!(int)$c['editable_now'])err('Edit window ended',403);if($c['body']!==$in['expected_body']||(int)$c['edited_at']!==$in['expected_edited_at'])err('Comment changed. Refresh before editing.',409);}elseif(!(int)$c['editable_now'])err('Edit window ended',403);$hidden=0;$words=q('SELECT hidden_words FROM mv_post_prefs WHERE user_id=?',[$to])->fetchColumn();foreach(explode(',',(string)$words) as $word)if(trim($word)!==''&&mb_stripos($b,trim($word))!==false)$hidden=1;q('UPDATE mv_post_comments SET body=?,hidden=?,pinned=IF(?=1,0,pinned),edited_at=UNIX_TIMESTAMP() WHERE id=?',[$b,$hidden,$hidden,$cid]);p_recount_comments($id);$targets=p_comment_mentions($id,$pk,$cid,$b,$hidden,$uid);}
   if($a==='p_cmt_del'){if($uid!=$c['user_id']&&$uid!=$to)err('Not allowed',403);p_delete_comment_tree($id,$cid);p_recount_comments($id);}
   if($a==='p_cmt_like'){if($c['hidden'])err('Comment unavailable',404);$on=!empty($in['on']);$n=$on?q('INSERT IGNORE INTO mv_post_comment_likes VALUES(?,?)',[$cid,$uid])->rowCount():q('DELETE FROM mv_post_comment_likes WHERE comment_id=? AND user_id=?',[$cid,$uid])->rowCount();if($n)q('UPDATE mv_post_comments SET like_c=GREATEST(CAST(like_c AS SIGNED)+?,0) WHERE id=?',[$on?1:-1,$cid]);}
   if($a==='p_cmt_pin'){if($uid!=$to)err('Not allowed',403);if(!empty($in['on'])&&($c['parent_id']||$c['hidden']))err('Only visible top-level comments can be pinned',409);if(!empty($in['on']))q('UPDATE mv_post_comments SET pinned=0 WHERE post_id=?',[$id]);q('UPDATE mv_post_comments SET pinned=? WHERE id=?',[!empty($in['on'])?1:0,$cid]);}break;
 case 'p_report':
   $reason=p_text($in['reason']??'',24);$cid=p_comment_id($in['comment']??0,true);
   $reelReasons=['hate_speech','dangerous_acts','misinformation','impersonation','copyright','self_harm'];
   $reelReport=($in['reel']??false)===true;
   if($reelReport||in_array($reason,$reelReasons,true)){
    if($cid||!p_reels_enabled()||!q('SELECT 1 FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.id=? AND a.act=1 AND a.priv=0 AND p.audience=0 AND p.sensitive=0 AND '.p_vis($uid).p_reel_filter(),[$id])->fetchColumn())err('Reel unavailable',404);
   }
   if(!in_array($reason,array_merge(['spam','harassment','violence','nudity','other'],$reelReasons),true))err('Choose a report reason');if($cid){$author=q('SELECT c.user_id FROM mv_post_comments c WHERE c.id=? AND c.post_id=? AND '.p_comment_visible('c',$uid),[$cid,$id])->fetchColumn();if(!$author)err('Comment unavailable',404);if((int)$author===$uid)err('Cannot report your own comment');}
   if($uid===$to&&!$cid)err('Cannot report your own post');$fresh=q('INSERT IGNORE INTO mv_post_reports VALUES(?,?,?,?,UNIX_TIMESTAMP())',[$uid,$cid?1:0,$cid?:$id,$reason])->rowCount();p_review_enqueue($cid?1:0,$cid?:$id);if($fresh){q('UPDATE mv_post_review SET state=0,updated=UNIX_TIMESTAMP() WHERE target_type=? AND target_id=? AND state=1',[$cid?1:0,$cid?:$id]);if(function_exists('mv_system_insert'))mv_system_insert($uid,'rep_ack',(string)($cid?:$id));}if(!$cid){if($fresh)p_reel_mutation_event($reelContext,$uid,$id,'report');q('INSERT IGNORE INTO mv_post_hidden VALUES(?,?)',[$uid,$id]);}$result=['ok'=>1,'reported'=>true,'hidden'=>!$cid];break;
 default:err('Unknown posts action',404);
 }
 if($notify)array_unshift($targets,$to);$db->commit();p_push_many($targets,$result);
}

// CLI-only Posts cascade for an already deleted identity. The external legacy
// account lifecycle must freeze creation/deletion and never recycle user IDs.
function p_reel_purge_references($ids){
 if(!$ids)return;
 $ph=implode(',',array_fill(0,count($ids),'?'));
 q("DELETE s FROM mv_post_audio_saves s JOIN mv_posts p ON s.audio_key=CONCAT('original:',p.pk) WHERE p.id IN ($ph)",$ids);
 q("DELETE n FROM notifs n JOIN mv_posts p ON n.data=p.pk WHERE n.type IN ('prview100','prview1000') AND p.id IN ($ph)",$ids);
}
// Operator-only orphan discovery. A missing user is a candidate, not authorization
// to delete an active account. Requires non-recycled IDs and a frozen write window to apply.
// Only structured creator exclusions carry a recoverable user identity. Opaque
// Reel/audio keys without surviving ownership evidence must not be guessed.
function p_deleted_creator_ref($item){
 if(!is_array($item)||($item['scope']??null)!=='creator')return null;
 $value=$item['value']??null;if(!is_string($value)&&!is_int($value))return null;
 $value=(string)$value;if(!preg_match('/^[1-9][0-9]{0,18}$/D',$value)||filter_var($value,FILTER_VALIDATE_INT)===false)return null;
 return (int)$value;
}
function p_deleted_creator_ref_pages(){
 $after='';do{
  $rows=q("SELECT k,v FROM settings WHERE k LIKE 'mra:%' AND k>? ORDER BY k LIMIT 200",[$after])->fetchAll();
  foreach($rows as $row){$after=$row['k'];$prefs=json_decode($row['v'],true);if(!is_array($prefs['excluded']??null))continue;yield $prefs['excluded'];}
 }while(count($rows)===200);
}
function p_deleted_json_creator_candidates($after,$limit){
 $out=[];foreach(p_deleted_creator_ref_pages() as $items){
  $ids=[];foreach($items as $item){$id=p_deleted_creator_ref($item);if($id!==null&&$id>$after)$ids[$id]=true;}
  foreach(array_chunk(array_keys($ids),200) as $chunk){
   $ph=implode(',',array_fill(0,count($chunk),'?'));$live=q("SELECT id FROM users WHERE id IN ($ph)",$chunk)->fetchAll(PDO::FETCH_COLUMN);
   foreach(array_diff($chunk,$live) as $id)$out[(int)$id]=true;
  }
  if(count($out)>$limit){$keys=array_keys($out);sort($keys,SORT_NUMERIC);$out=array_fill_keys(array_slice($keys,0,$limit),true);}
 }
 return array_keys($out);
}
function p_deleted_account_candidates($after=0,$limit=25){
 if(PHP_SAPI!=='cli'||!p_migration_ready()||!is_int($after)||$after<0||!is_int($limit)||$limit<1||$limit>25)throw new RuntimeException('Invalid deleted-account scan');
 $sources=[];
 foreach(['mv_posts','mv_post_comments','mv_post_reacts','mv_post_saves','mv_post_views','mv_post_reel_view_counts','mv_post_shares','mv_post_votes','mv_post_comment_likes','mv_post_stage','mv_post_uploads','mv_post_drafts','mv_post_reel_watches','mv_post_reel_events','mv_post_reel_epochs','mv_post_audio_saves','mv_post_wellbeing','mv_post_discovery','mv_post_tag_policy','mv_post_publish_attempts','mv_post_collections','mv_post_media_tags','mv_post_hidden','mv_post_prefs','mv_post_voice_policy','mv_post_mentions','mv_post_comment_mentions','mv_post_collabs','mv_post_mutes','mv_post_cf'] as $table)$sources[]=[$table,'user_id'];
 $sources[]=['mv_post_mutes','peer_id'];$sources[]=['mv_post_cf','peer_id'];$sources[]=['mv_post_reports','reporter'];
 // Account-target reports/review cases, retained moderator IDs and Posts-only
 // notifications can be the sole remaining identity reference. Never treat
 // post/comment target IDs or legacy notification actors as account IDs.
 $sources[]=['mv_post_reports','target_id','t.target_type=2'];$sources[]=['mv_post_review','target_id','t.target_type=2'];$sources[]=['mv_post_review_log','moderator'];
 $notificationFilter="t.type IN ('plike','pcomment','preply','pmention','pcmention','pquote','pcollab','prview100','prview1000')";
 $sources[]=['notifs','user_id',$notificationFilter];$sources[]=['notifs','actor',$notificationFilter];
 $ids=[];foreach($sources as $source){[$table,$column]=$source;$filter=$source[2]??'1=1';foreach(q("SELECT DISTINCT t.$column AS orphan_id FROM $table t LEFT JOIN users u ON u.id=t.$column WHERE t.$column>? AND u.id IS NULL AND ($filter) ORDER BY t.$column LIMIT $limit",[$after])->fetchAll(PDO::FETCH_COLUMN) as $id){if(filter_var($id,FILTER_VALIDATE_INT)!==false)$ids[(int)$id]=true;}}
 foreach(q("SELECT DISTINCT CAST(SUBSTRING_INDEX(s.k,':',-1) AS UNSIGNED) AS orphan_id FROM settings s LEFT JOIN users u ON u.id=CAST(SUBSTRING_INDEX(s.k,':',-1) AS UNSIGNED) WHERE s.k REGEXP '^(mpn|mprn|mra):[1-9][0-9]{0,18}$' AND CAST(SUBSTRING_INDEX(s.k,':',-1) AS UNSIGNED)>? AND u.id IS NULL ORDER BY orphan_id LIMIT $limit",[$after])->fetchAll(PDO::FETCH_COLUMN) as $id){if(filter_var($id,FILTER_VALIDATE_INT)!==false)$ids[(int)$id]=true;}
 foreach(p_deleted_json_creator_candidates($after,$limit) as $id)$ids[$id]=true;
 $out=array_keys($ids);sort($out,SORT_NUMERIC);return array_slice($out,0,$limit);
}
function p_deleted_account_guard($target){
 if(PHP_SAPI!=='cli'||!is_int($target)||$target<1||!p_migration_ready())throw new RuntimeException('Invalid deleted-account cleanup context');
 if(q('SELECT 1 FROM users WHERE id=?',[$target])->fetchColumn())throw new RuntimeException('Account still exists; no changes made');
}
// Include historical hard-purge receipts before erasing them. A cancelled
// attempt has no key; do not touch a key now owned by another live post.
function p_deleted_account_post_keys($target){
 return q('SELECT pk FROM mv_posts WHERE user_id=? UNION SELECT r.pk FROM mv_post_publish_attempts r WHERE r.user_id=? AND r.pk IS NOT NULL AND NOT EXISTS(SELECT 1 FROM mv_posts p WHERE p.pk=r.pk AND p.user_id<>r.user_id)',[$target,$target])->fetchAll(PDO::FETCH_COLUMN);
}
// Read-only estimate, never disclose content or file paths.
function p_deleted_account_preview($target){
 p_deleted_account_guard($target);$counts=[];
 foreach(['mv_posts','mv_post_comments','mv_post_reacts','mv_post_saves','mv_post_views','mv_post_reel_view_counts','mv_post_shares','mv_post_votes','mv_post_comment_likes','mv_post_stage','mv_post_uploads','mv_post_drafts','mv_post_reel_watches','mv_post_reel_events','mv_post_reel_epochs','mv_post_audio_saves','mv_post_wellbeing','mv_post_discovery','mv_post_tag_policy','mv_post_publish_attempts','mv_post_collections','mv_post_media_tags','mv_post_hidden','mv_post_prefs','mv_post_voice_policy','mv_post_mentions','mv_post_comment_mentions','mv_post_collabs'] as $table)$counts[$table]=(int)q('SELECT COUNT(*) FROM '.$table.' WHERE user_id=?',[$target])->fetchColumn();
 foreach(['mv_post_reel_meta','mv_post_reel_stats','mv_post_audio','mv_post_audio_uses','mv_post_reel_milestones'] as $table)$counts[$table]=(int)q('SELECT COUNT(*) FROM '.$table.' x JOIN mv_posts p ON p.id=x.post_id WHERE p.user_id=?',[$target])->fetchColumn();
 $counts['owned_and_historical_post_keys']=count(p_deleted_account_post_keys($target));
 $counts['creator_json_refs']=0;foreach(p_deleted_creator_ref_pages() as $items)foreach($items as $item)if(p_deleted_creator_ref($item)===$target)$counts['creator_json_refs']++;
 $counts['audio_source_references']=(int)q('SELECT COUNT(*) FROM mv_post_audio_uses x JOIN mv_posts p ON p.id=x.source_id WHERE p.user_id=?',[$target])->fetchColumn();
 $counts['watch_checkpoints']=(int)q('SELECT COUNT(*) FROM mv_post_reel_stat_watches x JOIN mv_post_reel_watches w ON w.session_key=x.session_key WHERE w.user_id=?',[$target])->fetchColumn();
 $counts['own_preferences']=(int)q('SELECT COUNT(*) FROM settings WHERE k IN (?,?,?)',[p_notif_pref_key($target),p_reel_control_key($target),p_reel_milestone_pref_key($target)])->fetchColumn();
 $counts['owned_media']=(int)q('SELECT COUNT(*) FROM mv_post_media m JOIN mv_posts p ON p.id=m.post_id WHERE p.user_id=?',[$target])->fetchColumn();
 $counts['account_reports']=(int)q('SELECT COUNT(*) FROM mv_post_reports WHERE reporter=? OR (target_type=2 AND target_id=?)',[$target,$target])->fetchColumn();
 $counts['account_review_cases']=(int)q('SELECT COUNT(*) FROM mv_post_review WHERE target_type=2 AND target_id=?',[$target])->fetchColumn();
 $counts['moderator_ids_to_anonymize']=(int)q('SELECT COUNT(*) FROM mv_post_review_log WHERE moderator=?',[$target])->fetchColumn();
 $counts['posts_notification_refs']=(int)q("SELECT COUNT(*) FROM notifs WHERE type IN ('plike','pcomment','preply','pmention','pcmention','pquote','pcollab','prview100','prview1000') AND (user_id=? OR actor=?)",[$target,$target])->fetchColumn();
 $counts['descendant_comments']=0;for($depth=1;$depth<=3;$depth++)$counts['descendant_comments']+=(int)q('SELECT COUNT(*) FROM mv_post_comments c0'.p_comment_ancestor_joins($depth)." WHERE c$depth.user_id=?",[$target])->fetchColumn();
 return ['user_id'=>$target,'direct_rows'=>$counts,'estimate'=>true,'descendant_counts_may_overlap'=>true,'moderation_logs_retained'=>true,'legacy_data_not_in_scope'=>true];
}
function p_deleted_account_cleanup($target){
 global $db;
 p_deleted_account_guard($target);
 $files=[];$db->beginTransaction();
 try{
  if(q('SELECT 1 FROM users WHERE id=? FOR UPDATE',[$target])->fetchColumn())throw new RuntimeException('Account exists');
  $files=q('SELECT m.file,m.thumb,m.fullfile FROM mv_post_media m JOIN mv_posts p ON p.id=m.post_id WHERE p.user_id=?',[$target])->fetchAll();
  $files=array_merge($files,q('SELECT file,thumb,fullfile FROM mv_post_stage WHERE user_id=?',[$target])->fetchAll());
  // Retained receipts identify previously purged content too. Clear only
  // exact original-audio and discovery references while the write freeze holds.
  $ownedKeys=p_deleted_account_post_keys($target);
  foreach($ownedKeys as $key){
   q('DELETE FROM mv_post_audio_saves WHERE audio_key=?',['original:'.$key]);
   q("DELETE FROM mv_post_discovery WHERE JSON_SEARCH(IF(JSON_VALID(ranked),ranked,'[]'),'one',?) IS NOT NULL",[$key]);
  }
  // Remove exact excluded creator / Reel / original audio references from other
  // accounts' preferences. Preserve unrelated interests and feedback.
  $ownedSet=array_fill_keys($ownedKeys,true);
  foreach(q("SELECT k,v FROM settings WHERE k LIKE 'mra:%' AND k<>? FOR UPDATE",[p_reel_control_key($target)])->fetchAll() as $row){
   $prefs=json_decode($row['v'],true);if(!is_array($prefs)||!is_array($prefs['excluded']??null))continue;
   $before=count($prefs['excluded']);$prefs['excluded']=array_values(array_filter($prefs['excluded'],function($item)use($target,$ownedSet){
    $scope=$item['scope']??null;$raw=$item['value']??null;$value=is_string($raw)||is_int($raw)?(string)$raw:'';
    return !(p_deleted_creator_ref($item)===$target||($scope==='reel'&&isset($ownedSet[$value]))||($scope==='audio'&&str_starts_with($value,'original:')&&isset($ownedSet[substr($value,9)])));
   }));
   if(count($prefs['excluded'])!==$before)q('UPDATE settings SET v=? WHERE k=?',[json_encode($prefs,JSON_THROW_ON_ERROR),$row['k']]);
  }
  // Record affected surviving post IDs before deleting interactions and comments.
  $affected=q('SELECT DISTINCT post_id FROM (SELECT post_id FROM mv_post_reacts WHERE user_id=? UNION SELECT post_id FROM mv_post_saves WHERE user_id=? UNION SELECT post_id FROM mv_post_views WHERE user_id=? UNION SELECT post_id FROM mv_post_shares WHERE user_id=? UNION SELECT post_id FROM mv_post_votes WHERE user_id=? UNION SELECT post_id FROM mv_post_comments WHERE user_id=? UNION SELECT post_id FROM mv_post_reel_view_counts WHERE user_id=?) x',array_fill(0,7,$target))->fetchAll(PDO::FETCH_COLUMN);
  // Scope moderation and exact-event removal to owned posts and selected subtrees.
  // Audit history remains retained; unrelated orphan cases are not touched.
  foreach(['mv_post_reports','mv_post_review'] as $table){
   q('DELETE r FROM '.$table.' r JOIN mv_posts p ON p.id=r.target_id AND r.target_type=0 WHERE p.user_id=?',[$target]);
   q('DELETE r FROM '.$table.' r JOIN mv_post_comments c ON c.id=r.target_id AND r.target_type=1 JOIN mv_posts p ON p.id=c.post_id WHERE p.user_id=?',[$target]);
  }
  $liked=q('SELECT comment_id FROM mv_post_comment_likes WHERE user_id=?',[$target])->fetchAll(PDO::FETCH_COLUMN);
  for($depth=3;$depth>=0;$depth--){
   $joins=p_comment_ancestor_joins($depth);$where=" WHERE c$depth.user_id=?";
   foreach(['mv_post_reports','mv_post_review'] as $table)q('DELETE r FROM '.$table.' r JOIN mv_post_comments c0 ON c0.id=r.target_id AND r.target_type=1'.$joins.$where,[$target]);
   q("DELETE n FROM notifs n JOIN mv_post_comments c0 ON n.type IN('pcomment','preply','pcmention') JOIN mv_posts p ON p.id=c0.post_id AND n.data=CONCAT(p.pk,'/',c0.id)".$joins.$where,[$target]);
   q('DELETE c0 FROM mv_post_comments c0'.$joins.$where,[$target]);
  }
  q('DELETE FROM mv_post_comment_likes WHERE user_id=?',[$target]);
  foreach(['mv_post_reacts','mv_post_saves','mv_post_views','mv_post_reel_view_counts','mv_post_shares','mv_post_votes','mv_post_hidden','mv_post_mentions','mv_post_comment_mentions','mv_post_collabs','mv_post_collections','mv_post_stage','mv_post_uploads','mv_post_drafts','mv_post_discovery','mv_post_prefs','mv_post_wellbeing','mv_post_voice_policy','mv_post_publish_attempts','mv_post_reel_watches','mv_post_reel_events','mv_post_reel_epochs','mv_post_media_tags','mv_post_tag_policy','mv_post_audio_saves'] as $table)q('DELETE FROM '.$table.' WHERE user_id=?',[$target]);
  foreach(['mv_post_mutes','mv_post_cf'] as $table)q('DELETE FROM '.$table.' WHERE user_id=? OR peer_id=?',[$target,$target]);
  q('DELETE FROM mv_post_reports WHERE reporter=? OR (target_type=2 AND target_id=?)',[$target,$target]);
  q('DELETE FROM mv_post_review WHERE target_type=2 AND target_id=?',[$target]);
  // Preserve the audit decision, but erase a deleted moderator's direct identity.
  q('UPDATE mv_post_review_log SET moderator=0 WHERE moderator=?',[$target]);
  q('DELETE FROM notifs WHERE type IN (\'plike\',\'pcomment\',\'preply\',\'pmention\',\'pcmention\',\'pquote\',\'pcollab\',\'prview100\',\'prview1000\') AND (user_id=? OR actor=?)',[$target,$target]);
  q('DELETE n FROM notifs n JOIN mv_posts p ON p.pk='.p_notif_post_key_sql().' WHERE p.user_id=? AND n.type IN (\'plike\',\'pcomment\',\'preply\',\'pmention\',\'pcmention\',\'pquote\',\'pcollab\',\'prview100\',\'prview1000\')',[$target]);
  q('DELETE FROM settings WHERE k IN (?,?,?)',[p_notif_pref_key($target),p_reel_control_key($target),p_reel_milestone_pref_key($target)]);
  q('DELETE FROM mv_posts WHERE user_id=?',[$target]);
  foreach($affected as $id){
    q('UPDATE mv_posts p SET like_c=(SELECT COUNT(*) FROM mv_post_reacts r WHERE r.post_id=p.id),save_c=(SELECT COUNT(*) FROM mv_post_saves s WHERE s.post_id=p.id),view_c=(SELECT COUNT(*) FROM mv_post_views v WHERE v.post_id=p.id)+(SELECT COALESCE(SUM(extra_count),0) FROM mv_post_reel_view_counts rv WHERE rv.post_id=p.id),share_c=(SELECT COUNT(*) FROM mv_post_shares s WHERE s.post_id=p.id) WHERE p.id=?',[$id]);
    p_recount_comments($id);
    q('UPDATE mv_post_options o SET votes=(SELECT COUNT(*) FROM mv_post_votes v WHERE v.post_id=o.post_id AND v.pos=o.pos) WHERE o.post_id=?',[$id]);
  }
  // Recount only comments liked by this identity, in bounded SQL batches.
  foreach(array_chunk($liked,200) as $ids){$ph=implode(',',array_fill(0,count($ids),'?'));q('UPDATE mv_post_comments c SET like_c=(SELECT COUNT(*) FROM mv_post_comment_likes l WHERE l.comment_id=c.id) WHERE c.id IN ('.$ph.')',$ids);}
  p_queue_files($files);$db->commit();
 }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
 p_gc_files(100);

}
