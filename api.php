<?php
require __DIR__.'/config.php';
ini_set('display_errors',0);
ini_set('session.gc_maxlifetime',2592000);
ini_set('session.use_strict_mode','1');ini_set('session.use_only_cookies','1');ini_set('session.use_trans_sid','0');
define('MAYURIC_AUTH',true);require __DIR__.'/auth_security.php';
// A native request is isolated from the browser cookie/session path.
$mvNativeRequest=isset($_SERVER['HTTP_X_MAYURIC_NATIVE'])||preg_match('/^Bearer(?:\s|$)/i',(string)($_SERVER['HTTP_AUTHORIZATION']??''))===1||(is_string($_GET['a']??null)&&str_starts_with($_GET['a'],'m_'));
if(!$mvNativeRequest){
 session_set_cookie_params(['lifetime'=>2592000,'path'=>'/','httponly'=>true,'samesite'=>'Lax','secure'=>mv_auth_secure()]);
 session_start();
}
header('Content-Type: application/json');header('Cache-Control: private, no-store');header('Cross-Origin-Resource-Policy: same-origin');
function out($d,$c=200){http_response_code($c);echo json_encode($d);exit;}
function err($m,$c=400){global $db;if(isset($db)&&$db->inTransaction())$db->rollBack();out(['error'=>$m],$c);}
if(DB_PASS==="CHANGE_ME")err("Setup pending: open install.php first",500);
set_exception_handler(function($e){global $db;if(isset($db)&&$db->inTransaction())$db->rollBack();if(function_exists('mv_db_contention')&&mv_db_contention($e)){header('Retry-After: 1');err('Database busy. Please try again.',503);}err('Server error, try again',500);});
$db=new PDO('mysql:host='.DB_HOST.';dbname='.DB_NAME.';charset=utf8mb4',DB_USER,DB_PASS,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
const U='id,username,name,bio,avatar';
function mv_message_fields(int $viewer){return "m.id,m.sender_id s,m.photo_album album,IF(m.deleted,'',m.body) body,m.deleted d,m.reply_to rt,IF(r.deleted OR (r.sender_id=$viewer AND r.hid_s=1) OR (r.receiver_id=$viewer AND r.hid_r=1),'',r.body) rb,r.sender_id rs,m.fwd f,UNIX_TIMESTAMP(m.created_at) t FROM messages m LEFT JOIN messages r ON r.id=m.reply_to";}
const EMOJI=['❤️','😂','😮','😢','🔥','👍'];
function mv_legacy_add_column($sql){try{q($sql);}catch(PDOException $e){if((int)($e->errorInfo[1]??0)!==1060)throw $e;}}
function mig(){ // additive legacy migration; commit markers only after success
 static $d;if($d)return;
 $ready=fn()=>(int)q("SELECT COUNT(*) FROM settings WHERE k IN('v3','v4','v5','v6','v7','v8','v9','v10','v11','v12','v13','v14','v15','v16','v17') AND v='1'")->fetchColumn()===15;
 try{if($ready()){$d=true;return;}}catch(PDOException $e){if($e->getCode()!=='42S02')throw $e;q('CREATE TABLE IF NOT EXISTS settings(k VARCHAR(20) PRIMARY KEY,v TEXT NOT NULL) ENGINE=InnoDB');}
 $lock='mv_legacy_migrate_'.substr(hash('sha256',(string)q('SELECT DATABASE()')->fetchColumn()),0,32);
 if((int)q('SELECT GET_LOCK(?,10)',[$lock])->fetchColumn()!==1)throw new RuntimeException('Legacy migration busy');
 try{
 if($ready()){$d=true;return;}
 foreach(['reply_to BIGINT UNSIGNED NULL','deleted TINYINT(1) NOT NULL DEFAULT 0','hid_s TINYINT(1) NOT NULL DEFAULT 0','hid_r TINYINT(1) NOT NULL DEFAULT 0','fwd TINYINT(1) NOT NULL DEFAULT 0','upd INT UNSIGNED NOT NULL DEFAULT 0'] as $c){mv_legacy_add_column("ALTER TABLE messages ADD COLUMN $c");}
 q('CREATE TABLE IF NOT EXISTS reactions(msg_id BIGINT UNSIGNED NOT NULL,user_id INT UNSIGNED NOT NULL,emoji VARCHAR(12) NOT NULL,PRIMARY KEY(msg_id,user_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
 q('CREATE TABLE IF NOT EXISTS calls(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,caller INT UNSIGNED NOT NULL,callee INT UNSIGNED NOT NULL,state VARCHAR(10) NOT NULL DEFAULT "ring",offer MEDIUMTEXT,answer MEDIUMTEXT,hold_c TINYINT NOT NULL DEFAULT 0,hold_e TINYINT NOT NULL DEFAULT 0,t0 INT UNSIGNED NOT NULL,t2 INT UNSIGNED NOT NULL DEFAULT 0,t1 INT UNSIGNED NOT NULL DEFAULT 0,hb INT UNSIGNED NOT NULL DEFAULT 0,KEY(callee,state),KEY(caller,state)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
 q('CREATE TABLE IF NOT EXISTS call_ice(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,call_id INT UNSIGNED NOT NULL,from_u INT UNSIGNED NOT NULL,cand TEXT NOT NULL,KEY(call_id,id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
 foreach(['ALTER TABLE users ADD COLUMN priv TINYINT(1) NOT NULL DEFAULT 0','ALTER TABLE follows ADD COLUMN status TINYINT(1) NOT NULL DEFAULT 1'] as $c){mv_legacy_add_column($c);}
 q('CREATE TABLE IF NOT EXISTS notifs(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,user_id INT UNSIGNED NOT NULL,type VARCHAR(12) NOT NULL,actor INT UNSIGNED NOT NULL DEFAULT 0,data VARCHAR(40) NOT NULL DEFAULT "",created INT UNSIGNED NOT NULL,read_at INT UNSIGNED NULL,KEY(user_id,created)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
 q('CREATE TABLE IF NOT EXISTS blocks(blocker INT UNSIGNED NOT NULL,blocked INT UNSIGNED NOT NULL,PRIMARY KEY(blocker,blocked),KEY(blocked)) ENGINE=InnoDB');
 q('CREATE TABLE IF NOT EXISTS chat_req(sender INT UNSIGNED NOT NULL,target INT UNSIGNED NOT NULL,state TINYINT NOT NULL DEFAULT 0,created INT UNSIGNED NOT NULL,PRIMARY KEY(sender,target),KEY(target,state)) ENGINE=InnoDB');
 q('CREATE TABLE IF NOT EXISTS threads(tk CHAR(16) PRIMARY KEY,a INT UNSIGNED NOT NULL,b INT UNSIGNED NOT NULL,UNIQUE KEY pair(a,b)) ENGINE=InnoDB');mv_legacy_add_column('ALTER TABLE users ADD COLUMN act TINYINT(1) NOT NULL DEFAULT 1');
 q('CREATE TABLE IF NOT EXISTS stories(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,user_id INT UNSIGNED NOT NULL,kind VARCHAR(4) NOT NULL,file VARCHAR(48) NULL,text VARCHAR(300) NOT NULL DEFAULT "",bg TINYINT NOT NULL DEFAULT 0,music VARCHAR(70) NULL,mt VARCHAR(64) NOT NULL DEFAULT "",created INT UNSIGNED NOT NULL,exp INT UNSIGNED NOT NULL,KEY(user_id,exp),KEY(exp)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
 q('CREATE TABLE IF NOT EXISTS story_views(story_id INT UNSIGNED NOT NULL,user_id INT UNSIGNED NOT NULL,owner INT UNSIGNED NOT NULL,t INT UNSIGNED NOT NULL,liked TINYINT NOT NULL DEFAULT 0,PRIMARY KEY(story_id,user_id),KEY(user_id,owner)) ENGINE=InnoDB');
 q('CREATE TABLE IF NOT EXISTS story_mentions(story_id INT UNSIGNED NOT NULL,user_id INT UNSIGNED NOT NULL,PRIMARY KEY(story_id,user_id),KEY(user_id)) ENGINE=InnoDB');
 q('CREATE TABLE IF NOT EXISTS cgroups(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,gk CHAR(16) NOT NULL UNIQUE,name VARCHAR(40) NOT NULL,img VARCHAR(40) NULL,owner INT UNSIGNED NOT NULL,code CHAR(12) NOT NULL UNIQUE,created INT UNSIGNED NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
 q('CREATE TABLE IF NOT EXISTS gmembers(group_id INT UNSIGNED NOT NULL,user_id INT UNSIGNED NOT NULL,role TINYINT NOT NULL DEFAULT 0,joined INT UNSIGNED NOT NULL,last_read BIGINT UNSIGNED NOT NULL DEFAULT 0,read_t INT UNSIGNED NOT NULL DEFAULT 0,PRIMARY KEY(group_id,user_id),KEY(user_id)) ENGINE=InnoDB');
 q('CREATE TABLE IF NOT EXISTS ginvites(group_id INT UNSIGNED NOT NULL,user_id INT UNSIGNED NOT NULL,invited_by INT UNSIGNED NOT NULL,created INT UNSIGNED NOT NULL,PRIMARY KEY(group_id,user_id),KEY(user_id)) ENGINE=InnoDB');
 q('CREATE TABLE IF NOT EXISTS gmsgs(id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,group_id INT UNSIGNED NOT NULL,sender_id INT UNSIGNED NOT NULL,body VARCHAR(2000) NOT NULL,reply_to BIGINT UNSIGNED NULL,sys TINYINT NOT NULL DEFAULT 0,deleted TINYINT NOT NULL DEFAULT 0,created INT UNSIGNED NOT NULL,KEY(group_id,id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
 q('CREATE TABLE IF NOT EXISTS gcalls(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,group_id INT UNSIGNED NOT NULL,started_by INT UNSIGNED NOT NULL,video TINYINT NOT NULL DEFAULT 0,t0 INT UNSIGNED NOT NULL,active TINYINT NOT NULL DEFAULT 1,KEY(group_id,active)) ENGINE=InnoDB');
 q('CREATE TABLE IF NOT EXISTS gcall_p(call_id INT UNSIGNED NOT NULL,user_id INT UNSIGNED NOT NULL,joined INT UNSIGNED NOT NULL,left_t INT UNSIGNED NOT NULL DEFAULT 0,hb INT UNSIGNED NOT NULL,PRIMARY KEY(call_id,user_id)) ENGINE=InnoDB');
 q('CREATE TABLE IF NOT EXISTS gsig(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,call_id INT UNSIGNED NOT NULL,from_u INT UNSIGNED NOT NULL,to_u INT UNSIGNED NOT NULL,kind VARCHAR(6) NOT NULL,data MEDIUMTEXT NOT NULL,KEY(call_id,to_u,id)) ENGINE=InnoDB');
 mv_legacy_add_column('ALTER TABLE stories ADD COLUMN audience TINYINT UNSIGNED NOT NULL DEFAULT 0');
 q('CREATE TABLE IF NOT EXISTS story_close_friends(user_id INT UNSIGNED NOT NULL,peer_id INT UNSIGNED NOT NULL,PRIMARY KEY(user_id,peer_id),KEY(peer_id)) ENGINE=InnoDB');
 q('CREATE TABLE IF NOT EXISTS story_close_recipients(story_id INT UNSIGNED NOT NULL,user_id INT UNSIGNED NOT NULL,PRIMARY KEY(story_id,user_id),KEY(user_id)) ENGINE=InnoDB');
 q('CREATE TABLE IF NOT EXISTS mv_story_archive(story_id BIGINT UNSIGNED PRIMARY KEY,user_id BIGINT UNSIGNED NOT NULL,retain_until BIGINT UNSIGNED NOT NULL,KEY owner_retention(user_id,retain_until),KEY archive_expiry(retain_until)) ENGINE=InnoDB');
 q('CREATE TABLE IF NOT EXISTS mv_story_gc(name VARCHAR(48) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,next_try BIGINT UNSIGNED NOT NULL,KEY gc_due(next_try,name)) ENGINE=InnoDB');
 q('CREATE TABLE IF NOT EXISTS mv_story_highlights(id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,user_id BIGINT UNSIGNED NOT NULL,title VARCHAR(40) NOT NULL,cover BIGINT UNSIGNED NOT NULL,version CHAR(32) CHARACTER SET ascii NOT NULL,KEY owner_id(user_id,id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
 q('CREATE TABLE IF NOT EXISTS mv_story_highlight_items(highlight_id BIGINT UNSIGNED NOT NULL,story_id BIGINT UNSIGNED NOT NULL,pos TINYINT UNSIGNED NOT NULL,PRIMARY KEY(highlight_id,story_id),UNIQUE KEY item_order(highlight_id,pos),KEY story_id(story_id),FOREIGN KEY(highlight_id) REFERENCES mv_story_highlights(id) ON DELETE CASCADE) ENGINE=InnoDB');
 mv_legacy_add_column('ALTER TABLE mv_story_highlights ADD COLUMN sort_pos TINYINT UNSIGNED NOT NULL DEFAULT 0');
 q('CREATE TABLE IF NOT EXISTS mv_story_highlight_covers(highlight_id BIGINT UNSIGNED PRIMARY KEY,jpeg MEDIUMBLOB NOT NULL,FOREIGN KEY(highlight_id) REFERENCES mv_story_highlights(id) ON DELETE CASCADE) ENGINE=InnoDB');
 q(STORY_LAYOUT);
 q('CREATE TABLE IF NOT EXISTS mv_story_publish_receipts(user_id BIGINT UNSIGNED NOT NULL,attempt VARCHAR(43) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,story_id BIGINT UNSIGNED NOT NULL,archive_status VARCHAR(8) CHARACTER SET ascii NOT NULL,created BIGINT UNSIGNED NOT NULL,PRIMARY KEY(user_id,attempt),KEY expiry(created)) ENGINE=InnoDB');
 q('CREATE TABLE IF NOT EXISTS mv_story_uploads(id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,user_id BIGINT UNSIGNED NOT NULL,attempt VARCHAR(43) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,slot VARCHAR(5) CHARACTER SET ascii NOT NULL,kind VARCHAR(4) CHARACTER SET ascii NOT NULL,total INT UNSIGNED NOT NULL,digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,received INT UNSIGNED NOT NULL DEFAULT 0,expires BIGINT UNSIGNED NOT NULL,UNIQUE KEY owner_attempt(user_id,attempt,slot),KEY expires_idx(expires,id)) ENGINE=InnoDB');
 q('CREATE TABLE IF NOT EXISTS mv_story_upload_chunks(upload_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,part INT UNSIGNED NOT NULL,digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,bytes MEDIUMBLOB NOT NULL,PRIMARY KEY(upload_id,part),FOREIGN KEY(upload_id) REFERENCES mv_story_uploads(id) ON DELETE CASCADE) ENGINE=InnoDB');
 q("INSERT IGNORE INTO settings(k,v) VALUES('mv_story_up_lock','1')");
 mv_legacy_add_column('ALTER TABLE messages ADD COLUMN client_key CHAR(43) CHARACTER SET ascii COLLATE ascii_bin NULL');
 mv_legacy_add_column('ALTER TABLE messages ADD COLUMN client_digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL');
 try{q('ALTER TABLE messages ADD UNIQUE KEY mv_direct_attempt(sender_id,client_key)');}catch(PDOException $e){if((int)($e->errorInfo[1]??0)!==1061)throw $e;}
 foreach(['messages','gmsgs'] as $table)mv_legacy_add_column("ALTER TABLE $table ADD COLUMN photo_album CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL");
 q("INSERT INTO settings(k,v) VALUES('v3','1'),('v4','1'),('v5','1'),('v6','1'),('v7','1'),('v8','1'),('v9','1'),('v10','1'),('v11','1'),('v12','1'),('v13','1'),('v14','1'),('v15','1'),('v16','1'),('v17','1') ON DUPLICATE KEY UPDATE v='1'");
 $d=true;
 }finally{q('SELECT RELEASE_LOCK(?)',[$lock]);}
}
const STORY_LAYOUT='CREATE TABLE IF NOT EXISTS story_layout(story_id INT UNSIGNED PRIMARY KEY,layout TEXT NOT NULL) ENGINE=InnoDB';
function story_layout_clean($v){$v=is_array($v)?$v:[];$r=[];foreach(['tx'=>[0,100,50],'ty'=>[0,100,50],'mx'=>[0,100,50],'my'=>[0,100,76],'ms'=>[0.5,3,1],'sx'=>[0,100,50],'sy'=>[0,100,65],'ss'=>[0.5,3,1],'z'=>[0.4,4,1],'px'=>[-90,90,0],'py'=>[-90,90,0],'hide'=>[0,1,0],'tc'=>[0,1,0],'mute'=>[0,1,0],'fit'=>[0,1,0],'font'=>[0,3,0],'size'=>[12,96,28],'audio_start'=>[0,86400,0],'tr'=>[-180,180,0],'mr'=>[-180,180,0],'sr'=>[-180,180,0],'pr'=>[-180,180,0]] as $k=>$b){$x=$v[$k]??$b[2];$r[$k]=is_numeric($x)?round(max($b[0],min($b[1],(float)$x)),3):$b[2];}$r['mentions']=[];foreach(array_slice(is_array($v['mentions']??null)?$v['mentions']:[],0,5,true) as $un=>$m){if(!is_string($un)||!preg_match('/^[a-z0-9_.]{3,20}$/D',$un)||!is_array($m))continue;$item=[];foreach(['x'=>[0,100,50],'y'=>[0,100,76],'s'=>[0.5,3,1],'r'=>[-180,180,0]] as $k=>$b){$x=$m[$k]??$b[2];$item[$k]=is_numeric($x)?round(max($b[0],min($b[1],(float)$x)),3):$b[2];}$r['mentions'][$un]=$item;}$r['color']=is_string($v['color']??null)&&preg_match('/^#[0-9a-fA-F]{6}$/D',$v['color'])?$v['color']:'#000000';return $r;}
function rx_for($ids){if(!$ids)return [];$l=implode(',',array_map('intval',$ids));$o=[];foreach(q("SELECT msg_id,user_id u,emoji e FROM reactions WHERE msg_id IN($l)")->fetchAll() as $r)$o[$r['msg_id']][]=['u'=>(int)$r['u'],'e'=>$r['e']];return $o;}
function rtv($w,$id){global $uid;$id=(int)$id;if(!$id)return null;return q('SELECT 1 FROM messages WHERE id=? AND ((sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?))',[$id,$uid,$w,$w,$uid])->fetch()?$id:null;}
function call_close($c,$st){ // ends a call once and leaves a line in the chat
 $t=time();
 if(!q('UPDATE calls SET state=?,t1=? WHERE id=? AND state IN("ring","live")',[$st,$t,$c['id']])->rowCount())return;
 $v=strpos((string)$c['offer'],'m=video')!==false?':v':'';
 $b=$st==='ended'?'[[call:ok:'.($c['t2']?max(0,$t-(int)$c['t2']):0).$v.']]':($st==='declined'?'[[call:declined'.$v.']]':'[[call:missed'.$v.']]');
 q('INSERT INTO messages(sender_id,receiver_id,body) VALUES(?,?,?)',[$c['caller'],$c['callee'],$b]);}
function call_sweep(){
 foreach(q('SELECT * FROM calls WHERE (state="ring" AND t0<UNIX_TIMESTAMP()-45) OR (state="live" AND hb<UNIX_TIMESTAMP()-30) LIMIT 20')->fetchAll() as $c)call_close($c,$c['state']==='live'?'ended':'missed');}
function live_call_allowed($peer){global $uid;return !is_blocked($uid,(int)$peer)&&(!chat_locked($uid,(int)$peer)||chat_granted());}
function cur_call(){
 global $uid;if(mt_rand(1,8)===1)call_sweep();
 try{return q('SELECT c.id,c.caller fr,u.name,u.username,u.avatar,c.offer FROM calls c JOIN users u ON u.id=c.caller WHERE c.callee=? AND c.state="ring" AND c.t0>UNIX_TIMESTAMP()-45 AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=c.caller AND b.blocked=c.callee) OR (b.blocker=c.callee AND b.blocked=c.caller)) ORDER BY c.id DESC LIMIT 1',[$uid])->fetch()?:null;}catch(Throwable $e){return null;}}
// Two independent directions: 0=none, 1=pending, 2=accepted.
function mv_follow_state($viewer,$other){
 $out=q('SELECT status FROM follows WHERE follower_id=? AND followee_id=?',[$viewer,$other])->fetchColumn();
 $in=q('SELECT status FROM follows WHERE follower_id=? AND followee_id=?',[$other,$viewer])->fetchColumn();
 return ['rel'=>$out===false?0:(int)$out+1,'incoming_rel'=>$in===false?0:(int)$in+1];
}
function connected($a,$b){return (bool)q('SELECT 1 FROM follows WHERE status=1 AND ((follower_id=? AND followee_id=?) OR (follower_id=? AND followee_id=?)) LIMIT 1',[$a,$b,$b,$a])->fetch();}
function is_blocked($a,$b){return (bool)q('SELECT 1 FROM blocks WHERE (blocker=? AND blocked=?) OR (blocker=? AND blocked=?) LIMIT 1',[$a,$b,$b,$a])->fetch();}
function notify($to,$type,$actor=0,$data=''){
 if($to==$actor)return;
 q('DELETE FROM notifs WHERE user_id=? AND type=? AND actor=? AND data=?',[$to,$type,$actor,$data]);
 q('INSERT INTO notifs(user_id,type,actor,data,created) VALUES(?,?,?,?,UNIX_TIMESTAMP())',[$to,$type,$actor,$data]);}
function milestone($u){$n=(int)q('SELECT COUNT(*) FROM follows WHERE followee_id=? AND status=1',[$u])->fetchColumn();if(in_array($n,[1,10,25,50,100,250,500,1000,5000,10000],true))notify($u,'milestone',0,(string)$n);}
function legacy_notif_where($uid){$u=(int)$uid;return ' AND (n.actor=0 OR NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=n.actor AND b.blocked='.$u.') OR (b.blocked=n.actor AND b.blocker='.$u.'))) AND (n.type<>\'smention\' OR EXISTS(SELECT 1 FROM stories s JOIN story_mentions sm ON sm.story_id=s.id AND sm.user_id='.$u.' WHERE s.id=CAST(n.data AS UNSIGNED) AND s.user_id=n.actor AND '.mv_story_visible($u).')) AND (n.type<>\'ginv\' OR EXISTS(SELECT 1 FROM ginvites gi JOIN cgroups g ON g.id=gi.group_id WHERE gi.group_id=CAST(n.data AS UNSIGNED) AND gi.user_id='.$u.'))';}
function nunread(){global $uid;return (int)q('SELECT COUNT(*) FROM notifs n WHERE n.user_id=? AND n.read_at IS NULL AND NOT (n.type IN("mreq","maccept") AND EXISTS(SELECT 1 FROM mv_chat_prefs cp WHERE cp.user_id=n.user_id AND cp.peer_id=n.actor AND cp.archived=1))'.legacy_notif_where($uid).(function_exists('p_notif_where')?p_notif_where($uid):''),[$uid])->fetchColumn();}
function mreq_count(){global $uid;return (int)q('SELECT COUNT(*) FROM chat_req r WHERE r.target=? AND r.state=0 AND NOT EXISTS(SELECT 1 FROM mv_chat_prefs cp WHERE cp.user_id=r.target AND cp.peer_id=r.sender AND cp.archived=1)',[$uid])->fetchColumn();}
function msg_gate($w){ // ok | first | wait | declined | accept | blocked | blocked_me
 global $uid;
 if(is_blocked($uid,$w))return q('SELECT 1 FROM blocks WHERE blocker=? AND blocked=?',[$uid,$w])->fetch()?'blocked':'blocked_me';
 $in=q('SELECT state FROM chat_req WHERE sender=? AND target=?',[$w,$uid])->fetchColumn();
 if($in!==false&&(int)$in===0&&!connected($uid,$w))return 'accept';
 if(!(int)q('SELECT priv FROM users WHERE id=?',[$w])->fetchColumn()||connected($uid,$w))return 'ok';
 $o=q('SELECT state FROM chat_req WHERE sender=? AND target=?',[$uid,$w])->fetchColumn();
 if($o===false)return 'first';
 return (int)$o===1?'ok':((int)$o===0?'wait':'declined');}
function may_send($w,&$why){
 global $uid;chat_require($w);$g=msg_gate($w);
 if($g==='ok')return true;
 if($g==='first'){q('INSERT IGNORE INTO chat_req(sender,target,state,created) VALUES(?,?,0,UNIX_TIMESTAMP())',[$uid,$w]);notify($w,'mreq',$uid);return true;}
 $why=['blocked'=>"You can't message this account",'blocked_me'=>"You can't message this account",'wait'=>'Request sent. You can message again once they accept.','declined'=>"This account hasn't accepted your request",'accept'=>'Accept their request first'][$g];return false;}
function thread_tk($x,$y){ // random, unguessable chat id for a pair of people
 $a=min($x,$y);$b=max($x,$y);
 $t=q('SELECT tk FROM threads WHERE a=? AND b=?',[$a,$b])->fetchColumn();
 if($t)return $t;
 q('INSERT IGNORE INTO threads(tk,a,b) VALUES(?,?,?)',[bin2hex(random_bytes(8)),$a,$b]);
 return q('SELECT tk FROM threads WHERE a=? AND b=?',[$a,$b])->fetchColumn();}
function thread_peer($tk){ // chat token -> the other person, only if I am part of that chat
 global $uid;if(!preg_match('/^[a-f0-9]{16}$/',$tk))return 0;
 $r=q('SELECT a,b FROM threads WHERE tk=?',[$tk])->fetch();
 if(!$r||((int)$r['a']!==$uid&&(int)$r['b']!==$uid))return 0;
 return (int)$r['a']===$uid?(int)$r['b']:(int)$r['a'];}
define('MAYURIC_RATE_LIMIT',true);require __DIR__.'/rate_limit.php';
function presence($w){ // activity status, only visible when both people keep it switched on
 global $uid;
 $r=q('SELECT u.act,(SELECT act FROM users WHERE id=?) me_act,TIMESTAMPDIFF(SECOND,u.last_seen,NOW()) ago FROM users u WHERE u.id=?',[$uid,$w])->fetch();
 if(!$r||!(int)$r['act']||!(int)$r['me_act']||$r['ago']===null)return ['online'=>false,'ago'=>null];
 $a=max(0,(int)$r['ago']);return ['online'=>$a<40,'ago'=>$a];}
function gid_of($gk){global $uid;if(!preg_match('/^[a-f0-9]{16}$/',$gk))return 0;return (int)q('SELECT g.id FROM cgroups g JOIN gmembers m ON m.group_id=g.id AND m.user_id=? WHERE g.gk=?',[$uid,$gk])->fetchColumn();}
function gadmin($gid){global $uid;return (int)q('SELECT role FROM gmembers WHERE group_id=? AND user_id=?',[$gid,$uid])->fetchColumn()===1;}
function gsys($gid,$body){global $uid;q('INSERT INTO gmsgs(group_id,sender_id,body,sys,created) VALUES(?,?,?,1,UNIX_TIMESTAMP())',[$gid,$uid,$body]);}
function ginvite($gid,$m){ // only people connected to me (accepted follow either way) can be invited
 global $uid;if($m===$uid||!connected($uid,$m)||is_blocked($uid,$m))return false;
 if(q('SELECT 1 FROM gmembers WHERE group_id=? AND user_id=?',[$gid,$m])->fetch())return false;
 q('INSERT IGNORE INTO ginvites(group_id,user_id,invited_by,created) VALUES(?,?,?,UNIX_TIMESTAMP())',[$gid,$m,$uid]);notify($m,'ginv',$uid,(string)$gid);return true;}
function gunread(){global $uid;return (int)q('SELECT COUNT(*) FROM gmsgs x JOIN gmembers m ON m.group_id=x.group_id AND m.user_id=? WHERE x.id>m.last_read AND x.sender_id<>? AND x.sys=0 AND x.deleted=0',[$uid,$uid])->fetchColumn();}
function gpush($gid,$skip){$ids=q('SELECT user_id FROM gmembers WHERE group_id=? AND user_id<>? AND user_id NOT IN(SELECT id FROM users WHERE last_seen>NOW()-INTERVAL 12 SECOND)',[$gid,$skip])->fetchAll(PDO::FETCH_COLUMN);foreach(array_slice($ids,0,15) as $w){try{push_to((int)$w);}catch(Throwable $e){}}}
function gc_end($c){if(q('UPDATE gcalls SET active=0 WHERE id=? AND active=1',[$c['id']])->rowCount()&&time()-(int)$c['t0']>5)q('INSERT INTO gmsgs(group_id,sender_id,body,sys,created) VALUES(?,?,?,1,UNIX_TIMESTAMP())',[$c['group_id'],$c['started_by'],'[[gcall:'.($c['video']?'v':'a').':'.(time()-(int)$c['t0']).']]']);}
function gc_sweep(){foreach(q('SELECT * FROM gcalls c WHERE c.active=1 AND NOT EXISTS(SELECT 1 FROM gcall_p p JOIN gmembers m ON m.group_id=c.group_id AND m.user_id=p.user_id WHERE p.call_id=c.id AND p.left_t=0 AND p.hb>UNIX_TIMESTAMP()-20) LIMIT 20')->fetchAll() as $c)gc_end($c);}
function gactive($gid){$c=q('SELECT c.id,c.video,(SELECT COUNT(*) FROM gcall_p p JOIN gmembers m ON m.group_id=c.group_id AND m.user_id=p.user_id WHERE p.call_id=c.id AND p.left_t=0 AND p.hb>UNIX_TIMESTAMP()-20) n FROM gcalls c WHERE c.group_id=? AND c.active=1 LIMIT 1',[$gid])->fetch();return($c&&(int)$c['n']>0)?$c:null;}
function gcall_incoming(){global $uid;if(mt_rand(1,8)===1)gc_sweep();try{return q('SELECT c.id,c.video,g.gk,g.name,g.img,u.name starter FROM gcalls c JOIN cgroups g ON g.id=c.group_id JOIN gmembers m ON m.group_id=g.id AND m.user_id=? JOIN users u ON u.id=c.started_by WHERE c.active=1 AND c.t0>UNIX_TIMESTAMP()-45 AND c.started_by<>? AND NOT EXISTS(SELECT 1 FROM gcall_p p WHERE p.call_id=c.id AND p.user_id=? AND p.left_t=0) ORDER BY c.id DESC LIMIT 1',[$uid,$uid,$uid])->fetch()?:null;}catch(Throwable $e){return null;}}
function b64u($x){return rtrim(strtr(base64_encode($x),'+/','-_'),'=');}
function lz($ddl,$f){try{return $f();}catch(Throwable $e){q($ddl);return $f();}}
const SUBS='CREATE TABLE IF NOT EXISTS push_subs(h CHAR(64) PRIMARY KEY,user_id INT UNSIGNED NOT NULL,endpoint TEXT NOT NULL,KEY(user_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4';
function finish($d){ignore_user_abort(true);$j=json_encode($d);header('Content-Length: '.strlen($j));header('Connection: close');echo $j;while(ob_get_level())ob_end_flush();flush();if(function_exists('fastcgi_finish_request'))fastcgi_finish_request();elseif(function_exists('litespeed_finish_request'))litespeed_finish_request();}
function done($w,$d){ // reply fast, then wake the receiver's phone if the app is not open
 global $uid;if(chat_archived($w,$uid))out($d);if(!chat_locked($w,$uid)&&q('SELECT 1 FROM users WHERE id=? AND last_seen>NOW()-INTERVAL 12 SECOND',[$w])->fetch())out($d);
 finish($d);set_time_limit(20);try{push_to($w);}catch(Throwable $e){}exit;}
function vapid(){ // VAPID keys: created once, kept in DB
 $g=fn()=>q("SELECT v FROM settings WHERE k='vapid'")->fetchColumn();
 $v=lz('CREATE TABLE IF NOT EXISTS settings(k VARCHAR(20) PRIMARY KEY,v TEXT NOT NULL) ENGINE=InnoDB',$g);
 if(!$v){
  $k=openssl_pkey_new(['private_key_type'=>OPENSSL_KEYTYPE_EC,'curve_name'=>'prime256v1']);
  openssl_pkey_export($k,$pem);$d=openssl_pkey_get_details($k)['ec'];
  $pub="\x04".str_pad($d['x'],32,"\0",STR_PAD_LEFT).str_pad($d['y'],32,"\0",STR_PAD_LEFT);
  q("INSERT IGNORE INTO settings VALUES('vapid',?)",[json_encode(['priv'=>$pem,'pub'=>b64u($pub)])]);$v=$g();
 }
 return json_decode($v,true);
}
function mv_notif_reel_keys($keys,$uid){
 if(!$keys||!p_reels_enabled())return [];
 $keys=array_values(array_unique(array_filter($keys,fn($pk)=>is_string($pk)&&preg_match('/^[A-Za-z0-9]{11}$/D',$pk))));if(!$keys)return [];
 $ph=implode(',',array_fill(0,count($keys),'?'));
 return array_fill_keys(q('SELECT p.pk FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.pk IN ('.$ph.') AND '.p_discovery_public_where($uid).p_reel_filter(),$keys)->fetchAll(PDO::FETCH_COLUMN),true);
}
function mv_push_post_thumb($pk,$uid){if(!function_exists('p_enabled')||!p_enabled()||!is_string($pk)||!preg_match('/^[A-Za-z0-9]{11}$/D',$pk))return null;$row=q('SELECT MIN(m.pos) pos FROM mv_posts p JOIN users a ON a.id=p.user_id JOIN mv_post_media m ON m.post_id=p.id WHERE p.pk=? AND a.priv=0 AND p.audience=0 AND p.sensitive=0 AND '.p_vis($uid),[$pk])->fetch();return isset($row['pos'])?'api.php?a=p_media&pk='.$pk.'&pos='.(int)$row['pos'].'&v=thumb':null;}
function push_to($to){ // wake-up push (no payload): service worker fetches the message itself
 try{$subs=q('SELECT h,endpoint FROM push_subs WHERE user_id=?',[$to])->fetchAll();}catch(Throwable $e){return ['no table'];}
 if(!$subs)return ['no subscription'];
 $v=vapid();$mh=curl_multi_init();$hs=[];
 foreach($subs as $s){
  $u=parse_url($s['endpoint']);$aud=$u['scheme'].'://'.$u['host'];
  $h=b64u('{"typ":"JWT","alg":"ES256"}').'.'.b64u(json_encode(['aud'=>$aud,'exp'=>time()+43200,'sub'=>'https://'.$_SERVER['HTTP_HOST']]));
  openssl_sign($h,$sig,$v['priv'],OPENSSL_ALGO_SHA256);
  $rl=ord($sig[3]);$r=substr($sig,4,$rl);$o=4+$rl;$sv=substr($sig,$o+2,ord($sig[$o+1]));
  $jwt=$h.'.'.b64u(str_pad(ltrim($r,"\0"),32,"\0",STR_PAD_LEFT).str_pad(ltrim($sv,"\0"),32,"\0",STR_PAD_LEFT));
  $c=curl_init($s['endpoint']);
  curl_setopt_array($c,[CURLOPT_POST=>1,CURLOPT_POSTFIELDS=>'',CURLOPT_RETURNTRANSFER=>1,CURLOPT_TIMEOUT=>8,CURLOPT_HTTPHEADER=>['Authorization: vapid t='.$jwt.', k='.$v['pub'],'TTL: 86400','Urgency: high']]);
  curl_multi_add_handle($mh,$c);$hs[]=[$c,$s['h']];
 }
 do{curl_multi_exec($mh,$run);curl_multi_select($mh,1);}while($run);
 $codes=[];
 foreach($hs as [$c,$id]){$code=curl_getinfo($c,CURLINFO_HTTP_CODE);$codes[]=$code?:curl_error($c);if($code==404||$code==410)q('DELETE FROM push_subs WHERE h=?',[$id]);curl_multi_remove_handle($mh,$c);}
 return $codes;
}
$a=$_GET['a']??'';if(!is_string($a))err('Invalid action');$post=$_SERVER['REQUEST_METHOD']==='POST';
mv_auth_guard($a,$_SERVER['REQUEST_METHOD']??'',$_SERVER['HTTP_X_REQ']??'',$_SERVER['HTTP_SEC_FETCH_SITE']??'');
if($mvNativeRequest){
 define('MAYURIC_NATIVE_INTERNAL',true);require __DIR__.'/native_auth.php';
 mv_native_guard($a,$_SERVER,$post);
 $in=$post?(in_array($a,['p_up','p_chunk_put','p_chunk_finish'],true)?$_POST:mv_native_body()):[];
 $uid=mv_native_dispatch($a,$in,$_SERVER);
 if($a==='p_create'){if(isset($in['tokens'])){$in['media']=array_map(fn($token)=>['token'=>$token,'alt'=>''],mv_native_multi_tokens($in['tokens']));unset($in['tokens']);}else{$in['media']=$in['token']!==''?[['token'=>$in['token'],'alt'=>'']]:[];unset($in['token']);}}
}else{
// The chunk transport has one fixed upper bound; do not buffer an arbitrary JSON body.
if($post&&$a==='s_upload_chunk'){
 $cap=720896;$raw=file_get_contents('php://input',false,null,0,$cap+1);
 if($raw===false)err('Could not read upload chunk',400);
 if(strlen($raw)>$cap)err('Upload chunk request too large',413);
 $in=json_decode($raw,true);unset($raw);if(!is_array($in)||json_last_error()!==JSON_ERROR_NONE)err('Invalid upload chunk JSON',400);
}elseif($post&&in_array($a,['auth_otp_send','auth_otp_verify','auth_widget_login'],true)){
 $raw=file_get_contents('php://input',false,null,0,16385);
 if($raw===false||strlen($raw)>16384)err('Verification request too large',413);
 $in=json_decode($raw,true);unset($raw);if(!is_array($in))err('Invalid request body');
}elseif($post&&$a==='s_post')$in=[];
else $in=$post?(json_decode(file_get_contents('php://input'),true)?:[]):[];
if(!is_array($in))err('Invalid request body');
$uid=0;$auth=mv_auth_resolve($_SESSION,$_COOKIE['gs_rt']??null);
if($auth){
 $uid=$auth['uid'];mv_auth_track_session($uid,$auth['hash']);if($auth['regenerate']){if(!session_regenerate_id(true))err('Session renewal failed',503);$_SESSION=['uid'=>$uid,'device_hash'=>$auth['hash']];}
}else{
 // Keep an active anonymous PHP session for login; never promote an unbound UID.
 $_SESSION=[];if(isset($_COOKIE['gs_rt']))mv_auth_cookie('gs_rt','',1);
}
}
// Optional consistency assertion for updated browser clients; auth still comes from the session.
// Posts clients also call legacy chat/share actions; reject stale assertions before dispatch.
foreach(['HTTP_X_MAYURIC_ACCOUNT','HTTP_X_POSTS_ACCOUNT'] as $accountHeader)if(isset($_SERVER[$accountHeader])&&$uid&&$_SERVER[$accountHeader]!==(string)$uid)err('Account changed. Refresh and try again.',409);
function start($id,$verifiedPass=null){
 global $db,$uid;mv_auth_tokens_init();$db->beginTransaction();
 try{
  $pass=q('SELECT pass FROM users WHERE id=? FOR UPDATE',[$id])->fetchColumn();
  if(!is_string($pass)||($verifiedPass!==null&&!hash_equals($pass,$verifiedPass)))err('Please try logging in again',409);
  $known=mv_auth_known_device($id,mv_auth_device());mv_auth_revoke_device($uid,$_SESSION['device_hash']??null,$_COOKIE['gs_rt']??null);
  $token=mv_auth_issue($id);mv_audit_append('user',$id,'login_success',$id,['channel'=>'browser']);$db->commit();mv_auth_bind($id,$token);mv_auth_cookie('mv_chat_grant','',1,true);if(!$known)mv_auth_security_notice($id,'login_new');
 }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
}
function unread(){global $uid;return (int)q('SELECT COUNT(*) FROM messages m WHERE m.receiver_id=? AND m.hid_r=0 AND m.deleted=0 AND m.read_at IS NULL AND m.sender_id NOT IN(SELECT sender FROM chat_req WHERE target=? AND state IN(0,2)) AND NOT EXISTS(SELECT 1 FROM mv_chat_prefs cp WHERE cp.user_id=m.receiver_id AND cp.peer_id=m.sender_id AND cp.archived=1)',[$uid,$uid])->fetchColumn()+gunread();}
function seen($w){global $uid;return (int)q('SELECT COALESCE(MAX(id),0) FROM messages WHERE sender_id=? AND receiver_id=? AND read_at IS NOT NULL',[$uid,$w])->fetchColumn();}
function seen_t($w){global $uid;return (int)q('SELECT COALESCE(UNIX_TIMESTAMP(MAX(read_at)),0) FROM messages WHERE sender_id=? AND receiver_id=? AND read_at IS NOT NULL',[$uid,$w])->fetchColumn();}
function deliv($w){global $uid;return (int)lz('ALTER TABLE messages ADD COLUMN delivered_at DATETIME NULL',fn()=>q('SELECT COALESCE(MAX(id),0) FROM messages WHERE sender_id=? AND receiver_id=? AND (delivered_at IS NOT NULL OR read_at IS NOT NULL)',[$uid,$w])->fetchColumn());}
function touch_seen(){global $uid;q('UPDATE users SET last_seen=NOW() WHERE id=? AND (last_seen IS NULL OR last_seen<NOW()-INTERVAL 5 SECOND)',[$uid]);}
// All authenticated transports share one status gate before feature dispatch.
if(in_array($a,['admin_config_list','admin_config_save'],true)){
 if($mvNativeRequest)err('Not found',404);mv_config_require_admin($uid);
 if($a==='admin_config_list'){if($post)err('GET required',405);rl('cfgread:'.$uid,30,60);out(mv_config_list($uid));}
 if(!$post)err('POST required',405);rl('cfgwrite:'.$uid,10,600);out(mv_config_update($uid,$_SESSION['device_hash']??null,$in));
}
if(in_array($a,['recovery_create','recovery_status','recovery_redeem','recovery_cancel','recovery_pending','admin_recovery_queue','admin_recovery_decide'],true)){
 if($mvNativeRequest)err('Not found',404);
 if($a==='admin_recovery_queue'||$a==='admin_recovery_decide'){
  mv_recovery_require_reviewer($uid);
  if($a==='admin_recovery_queue'){if($post)err('GET required',405);rl('recqueue:'.$uid,30,60);out(mv_recovery_queue($uid));}
  if(!$post)err('POST required',405);rl('recdecide:'.$uid,10,600);out(mv_recovery_decide($uid,$_SESSION['device_hash']??null,$in));
 }
 if($a==='recovery_pending'){if(!$uid)err('Please log in',401);if($post)err('GET required',405);rl('recpending:'.$uid,30,60);out(mv_recovery_pending($uid));}
 if(!$post)err('POST required',405);
 if($a==='recovery_cancel'){if(!$uid)err('Please log in',401);rl('reccancel:'.$uid,10,600);out(mv_recovery_cancel($uid,$_SESSION['device_hash']??null,$in));}
 if($uid)err('Log out before starting account recovery.',409);
 if($a==='recovery_create')out(mv_recovery_create($in));
 if($a==='recovery_status')out(mv_recovery_status($in));
 out(mv_recovery_redeem($in));
}
if($uid&&!in_array($a,['login','signup','logout','auth_config','auth_user_check'],true)){
 // Recovery for an existing account remains available even in a restricted session.
 $recovery=in_array($a,['auth_otp_challenge','auth_otp_send','auth_otp_verify'],true)&&($in['purpose']??null)==='reset'||$a==='auth_password_reset';
 if(!$recovery)$mvStatus=mv_account_guard($uid,$a);
 if($a==='account_status'){if($post)err('GET required',405);out($mvStatus);}
 if($a==='system_notifs'){if($post)err('GET required',405);rl('systemnotifs:'.$uid,30,60);out(mv_system_page($uid,$_GET['before']??null));}
 if($a==='system_notif_read'){if(!$post)err('POST required',405);rl('systemack:'.$uid,60,60);out(mv_system_ack($uid,$in));}
 if($a==='me'&&isset($mvStatus)&&mv_account_full_block($mvStatus['status'])){
  $m=q('SELECT id,username,name FROM users WHERE id=?',[$uid])->fetch();$m['account_status']=$mvStatus;out(['me'=>$m,'last_id'=>0,'unread'=>0,'nu'=>0,'mr'=>0]);
 }
}
if($a==='signup'){
 rl('su:'.($_SERVER['REMOTE_ADDR']??''),10,3600);out(mv_auth_signup_verified($in));
}
if($a==='auth_config'){if($post)err('GET required',405);$policy=mv_auth_policy();if(!$mvNativeRequest&&$policy['phone_enabled']&&($widget=mv_auth_widget_web_config())!==null)$policy['msg91_widget']=$widget;out($policy);}
if(in_array($a,['auth_otp_challenge','auth_otp_send','auth_otp_verify','auth_password_reset','auth_phone_attach','auth_widget_login'],true)){
 if(!$post)err('POST required',405);mv_auth_phone_require();if(($in['purpose']??null)==='recovery'&&$uid)err('Log out before starting account recovery.',409);
 if($a==='auth_otp_challenge'){if(($in['purpose']??null)==='attach'&&!$uid)err('Please log in',401);if(($in['purpose']??null)==='login'&&$uid)err('Log out before continuing.',409);out(mv_auth_otp_challenge($in['purpose']??null,$uid,!$mvNativeRequest));}
 if($a==='auth_otp_send')out(mv_auth_otp_send($in,$uid,null,!$mvNativeRequest));
 if($a==='auth_otp_verify')out(mv_auth_otp_verify($in,$uid,null,!$mvNativeRequest));
 if($a==='auth_widget_login'){if($mvNativeRequest)err('Not found',404);out(mv_auth_widget_login($in,$uid));}
 if($a==='auth_password_reset')out(mv_auth_reset_verified($in));
 out(mv_auth_attach_verified($in,$uid));
}
if($a==='login'){
 $un=is_string($in['username']??null)?strtolower(trim($in['username'])):'';$pw=mv_auth_password($in['password']??null);
 $ip=$_SERVER['REMOTE_ADDR']??'';$device=mv_auth_device();
 rl('lg:'.$ip,mv_config('login_ip'),600);rl('lu:'.substr($un,0,80),mv_config('login_name'),600);rl('lgdevice:'.$device,mv_config('login_device'),600);rl('lgglobal',mv_config('login_global'),60);
 $bucket=mv_auth_login_bucket($device,$un);mv_auth_login_escalation($bucket,$in);$r=mv_auth_login_row($un);
 mv_auth_verify_login($r,$pw,$bucket);start($r['id'],$r['pass']);mv_auth_login_success($bucket);out(['ok'=>1]);
}
if($a==='auth_user_check'){
 if($post)err('GET required',405);
 $ip=$_SERVER['REMOTE_ADDR']??'';rl('authun:'.$ip,120,60);rl('authun-session:'.hash('sha256',$ip.'|'.session_id()),10,1);
 $un=$_GET['u']??null;out(mv_auth_username_check($un));
}
if($a==='logout'){
 if($uid||mv_auth_token_hash($_COOKIE['gs_rt']??null)){mv_auth_tokens_init();mv_auth_revoke_device($uid,$_SESSION['device_hash']??null,$_COOKIE['gs_rt']??null);}
 if(isset($_COOKIE['mv_chat_grant'])&&is_string($_COOKIE['mv_chat_grant'])){try{q('DELETE FROM mv_chat_grants WHERE token_hash=? AND user_id=?',[hash('sha256',$_COOKIE['mv_chat_grant']),$uid]);}catch(Throwable $e){}}
 if($uid&&is_string($in['endpoint']??null)){try{q('DELETE FROM push_subs WHERE h=? AND user_id=?',[hash('sha256',$in['endpoint']),$uid]);}catch(Throwable $e){error_log('Mayuric push logout cleanup failed');}}
 mv_auth_clear_session();out(['ok'=>1]);
}
if(!$uid&&$a==='profile_preview'){
 if($post||$mvNativeRequest)err('Not found',404);
 rl('profile-preview:'.($_SERVER['REMOTE_ADDR']??''),60,60);
 $name=$_GET['u']??'';
 if(!is_string($name)||!preg_match('/^[a-z0-9_.]{3,20}$/D',$name))err('Profile unavailable',404);
 mv_security_schema();
 // Public card only. Do not expose contact data, online state, posts or private bio.
 $u=q("SELECT username,name,avatar,priv,IF(priv=0,bio,'') bio FROM users WHERE username=? AND status='active'",[$name])->fetch();
 if(!$u)err('Profile unavailable',404);
 out($u);
}
if(!$uid){if($a==='me')out(['me'=>null]);err('Please log in',401);}
if(in_array($a,['auth_sessions','auth_session_revoke','auth_sessions_revoke_all'],true)){
 if($mvNativeRequest)err('Use the website account security screen.',403);
 $current=$_SESSION['device_hash']??null;if(mv_auth_token_user($current)!==(int)$uid)err('Please log in',401);
 if($a==='auth_sessions'){if($post)err('GET required',405);rl('session-list:'.$uid,30,60);out(mv_auth_session_list($uid,$current));}
 if(!$post)err('POST required',405);rl('session-revoke:'.$uid,10,600);
 if($a==='auth_session_revoke')out(mv_auth_session_revoke($uid,$current,$in['id']??null));
 mv_auth_session_revoke_all($uid,$current,$in['password']??null);
 try{q('DELETE FROM mv_chat_grants WHERE user_id=?',[$uid]);}catch(Throwable $e){}
 mv_auth_clear_session();out(['ok'=>1]);
}
if($a!=='password'&&session_status()===PHP_SESSION_ACTIVE)session_write_close();mig();define('MAYURIC_CHAT_PRIVACY',true);require __DIR__.'/chat_privacy.php';chat_prefs_init();
$autoCleared=in_array($a,['inbox','messages','sync','notif','chat_pref'],true)?chat_expire_mine($uid):[];
// Posts module: isolated feature gate, no schema changes on ordinary chat requests.
define('MAYURIC_POSTS',true);require __DIR__.'/posts.php';
define('MAYURIC_MEDIA',true);require __DIR__.'/legacy_media.php';
define('MAYURIC_CHAT_SCHEDULE',true);require __DIR__.'/chat_schedule.php';
if(in_array($a,['schedule_list','schedule_create','schedule_edit','schedule_cancel'],true))mv_sched_action($a,$in,$post,$uid);
if(in_array($a,['chat_privacy','chat_secret_set','chat_unlock','chat_relock','chat_pref'],true))chat_privacy_action($a,$in,$post);
if(strpos($a,'p_')===0){header('Cross-Origin-Resource-Policy: same-origin');try{p_request_guard($_SERVER['REQUEST_METHOD']??'',$_SERVER['HTTP_X_REQ']??'',$_SERVER['HTTP_SEC_FETCH_SITE']??'');p_account_guard($_SERVER['HTTP_X_POSTS_ACCOUNT']??null,$uid,$post||$a==='p_reel_data_export');if(defined('POST_MANUAL_MIGRATION')&&POST_MANUAL_MIGRATION===true&&!p_migration_ready()){if($a==='p_config'&&!$post)out(['enabled'=>false]);err('Posts are temporarily unavailable',503);}posts_init();posts_action($a,$in,$post);}catch(Throwable $e){if($db->inTransaction())$db->rollBack();$rid=bin2hex(random_bytes(6));error_log('Mayuric posts '.$rid.': '.$e->getMessage());if(mv_db_contention($e)){header('Retry-After: 1');err('Database busy. Please try again.',503);}err('Posts temporarily unavailable (ref '.$rid.')',500);}}
switch($a){
case 'me':
 $m=q('SELECT '.U.',priv,act,(story_posted=0 AND created_at>NOW()-INTERVAL 7 DAY AND NOT EXISTS(SELECT 1 FROM stories WHERE user_id=users.id)) story_tip FROM users WHERE id=?',[$uid])->fetch();
 if(!$m)out(['me'=>null]);
 $m['account_status']=$mvStatus??mv_account_status($uid);$m['config_admin']=mv_config_admin($uid)&&$m['account_status']['status']==='active';$m['recovery_reviewer']=mv_recovery_reviewer($uid)&&$m['account_status']['status']==='active';$m['phone_available']=mv_auth_phone_enabled();$m['phone_verified']=false;if(mv_auth_phone_crypto_ready()){mv_auth_phone_schema();$m['phone_verified']=(bool)q('SELECT 1 FROM mv_auth_phone_accounts WHERE user_id=?',[$uid])->fetchColumn();}
 touch_seen();
 out(['me'=>$m,'last_id'=>(int)q('SELECT COALESCE(MAX(id),0) FROM messages WHERE receiver_id=?',[$uid])->fetchColumn(),'unread'=>unread(),'nu'=>nunread(),'mr'=>mreq_count()]);
case 'profile':
 $name=is_string($_GET['u']??null)?strtolower($_GET['u']):'';$u=q('SELECT '.U.',priv,UNIX_TIMESTAMP(created_at) joined FROM users WHERE username=?',[$name])->fetch();
 if(!$u&&preg_match('/^[a-z0-9_.]{3,20}$/D',$name)){$alias=mv_auth_name_history($name);if($alias)$u=q('SELECT '.U.',priv,UNIX_TIMESTAMP(created_at) joined FROM users WHERE id=?',[$alias['owner_id']])->fetch();}
 if(!$u)err('User not found',404);
 $tid=(int)$u['id'];
 if(q('SELECT 1 FROM blocks WHERE blocker=? AND blocked=?',[$tid,$uid])->fetch())err('User not found',404);
 $u['blocked']=(int)(bool)q('SELECT 1 FROM blocks WHERE blocker=? AND blocked=?',[$uid,$tid])->fetch();
 $u=array_merge($u,mv_follow_state($uid,$tid));
 $u['followers']=(int)q('SELECT COUNT(*) FROM follows WHERE followee_id=? AND status=1',[$tid])->fetchColumn();
 $u['following']=(int)q('SELECT COUNT(*) FROM follows WHERE follower_id=? AND status=1',[$tid])->fetchColumn();
 $u['req_in']=(int)($u['incoming_rel']===1);
 $u['priv']=(int)$u['priv'];$pr=presence($tid);$u['online']=$pr['online'];$u['ago']=$pr['ago'];
 $u['can_view']=(int)($tid===$uid||!$u['priv']||$u['rel']===2);
 $u['gate']=$tid===$uid?'ok':msg_gate($tid);
 $u['story']=(int)(bool)q('SELECT 1 FROM stories s WHERE s.user_id=? AND '.mv_story_visible($uid).' LIMIT 1',[$tid])->fetch();
 out($u);
case 'username_check':
 if($post)err('GET required',405);rl('usernamecheck:'.$uid,90,60);
 $un=$_GET['username']??null;$current=q('SELECT username FROM users WHERE id=?',[$uid])->fetchColumn();
 if($current===$un)out(['status'=>'unchanged']);
 if(($reason=mv_auth_username_rule($un))!==null)out(['status'=>'invalid','reason'=>$reason]);
 $result=mv_auth_username_check($un,true,$uid);
 $remaining=mv_auth_name_cooldown($uid);if($result['available']&&$remaining)out(['status'=>'cooldown','reason'=>'You can change your username again in '.max(1,(int)ceil($remaining/86400)).' days.','suggestions'=>[]]);
 out(['status'=>$result['available']?'available':'taken','reason'=>$result['reason']??null,'suggestions'=>$result['suggestions']]);
case 'username_save':
 if(!$post)err('POST required',405);rl('usernamesave:'.$uid,5,1800);
 out(mv_auth_rename($uid,$in['username']??null));
case 'search':
 rl('q:'.$uid,40,10);
 $s=p_search_term($_GET['q']??'');
 out(p_ranked_accounts($uid,$s));
case 'follow':
 if(!$post)err('POST required',405);rl('f:'.$uid,30,60);$t=(int)($in['id']??0);
 if($t===$uid||$t<1)err("You can't do that",403);
 $desired=array_key_exists('on',$in)?(bool)$in['on']:null;
 $result=mv_db_transaction(function()use($uid,$t,$desired,$in){
  mv_lock_accounts($uid,$t);if(is_blocked($uid,$t))err("You can't do that",403);
  $old=q('SELECT status FROM follows WHERE follower_id=? AND followee_id=? FOR UPDATE',[$uid,$t])->fetchColumn();
  $on=$desired??($old===false);
  if(!$on){q('DELETE FROM follows WHERE follower_id=? AND followee_id=?',[$uid,$t]);q('DELETE FROM notifs WHERE user_id=? AND actor=? AND type IN("follow","freq")',[$t,$uid]);return ['rel'=>0,'push'=>false];}
  if($old!==false)return ['rel'=>(int)$old+1,'push'=>false];
  $pv=(int)q('SELECT priv FROM users WHERE id=?',[$t])->fetchColumn();
  q('INSERT INTO follows(follower_id,followee_id,status) VALUES(?,?,?)',[$uid,$t,$pv?0:1]);
  notify($t,$pv?'freq':'follow',$uid);if(!$pv){milestone($t);p_reel_follow_event($uid,$t,$in);}
  return ['rel'=>$pv?1:2,'push'=>true];
 });
 $state=mv_follow_state($uid,$t);if($result['push']){finish($state);set_time_limit(20);try{push_to($t);}catch(Throwable $e){}exit;}out($state);
case 'freq_ok':
 if(!$post)err('POST required',405);$peerId=(int)($in['id']??0);
 $accepted=mv_db_transaction(function()use($uid,$peerId){
  mv_lock_accounts($uid,$peerId);if(is_blocked($uid,$peerId))return false;
  if(!q('UPDATE follows SET status=1 WHERE follower_id=? AND followee_id=? AND status=0',[$peerId,$uid])->rowCount())return false;
  q('UPDATE notifs SET type="follow" WHERE user_id=? AND actor=? AND type="freq"',[$uid,$peerId]);notify($peerId,'faccept',$uid);milestone($uid);return true;
 });
 $state=mv_follow_state($uid,$peerId);$state['ok']=1;if($accepted){finish($state);set_time_limit(20);try{push_to($peerId);}catch(Throwable $e){}exit;}out($state);
case 'freq_no':
 if(!$post)err('POST required',405);$peerId=(int)($in['id']??0);
 mv_db_transaction(function()use($uid,$peerId){mv_lock_accounts($uid,$peerId);q('DELETE FROM follows WHERE follower_id=? AND followee_id=? AND status=0',[$peerId,$uid]);q('DELETE FROM notifs WHERE user_id=? AND actor=? AND type="freq"',[$uid,$peerId]);});out(array_merge(['ok'=>1],mv_follow_state($uid,$peerId)));
case 'set_priv':
 if(!$post)err('POST required',405);$p=(int)!empty($in['priv']);
 mv_db_transaction(function()use($uid,$p){mv_lock_accounts($uid);q('UPDATE users SET priv=? WHERE id=?',[$p,$uid]);if(!$p){q('UPDATE follows SET status=1 WHERE followee_id=? AND status=0',[$uid]);q('UPDATE notifs SET type="follow" WHERE user_id=? AND type="freq"',[$uid]);milestone($uid);}});out(['ok'=>1,'priv'=>$p]);
case 'conn':
 $u=q('SELECT id,priv FROM users WHERE username=?',[strtolower($_GET['u']??'')])->fetch();
 if(!$u||is_blocked($uid,(int)$u['id']))err('User not found',404);
 $tid=(int)$u['id'];$st=q('SELECT status FROM follows WHERE follower_id=? AND followee_id=?',[$uid,$tid])->fetchColumn();
 if(!($tid===$uid||!(int)$u['priv']||($st!==false&&(int)$st===1)))err('This account is private',403);
 $fo=(($_GET['t']??'')==='following');
 out(q('SELECT x.id,x.username,x.name,x.avatar,COALESCE((SELECT status+1 FROM follows WHERE follower_id=? AND followee_id=x.id),0) rel,COALESCE((SELECT status+1 FROM follows WHERE follower_id=x.id AND followee_id=?),0) incoming_rel FROM follows f JOIN users x ON x.id='.($fo?'f.followee_id':'f.follower_id').' WHERE '.($fo?'f.follower_id':'f.followee_id').'=? AND f.status=1 AND x.id NOT IN(SELECT blocked FROM blocks WHERE blocker=?) AND x.id NOT IN(SELECT blocker FROM blocks WHERE blocked=?) ORDER BY x.username',[$uid,$uid,$tid,$uid,$uid])->fetchAll());
case 'block':
 if(!$post)err('POST required',405);$b=(int)($in['id']??0);if($b===$uid||$b<1)err('Invalid user');
 mv_db_transaction(function()use($uid,$b){mv_lock_accounts($uid,$b);
 q('INSERT IGNORE INTO blocks VALUES(?,?)',[$uid,$b]);
 q('DELETE FROM follows WHERE (follower_id=? AND followee_id=?) OR (follower_id=? AND followee_id=?)',[$uid,$b,$b,$uid]);
 q('UPDATE calls SET state="ended",t1=UNIX_TIMESTAMP() WHERE state IN("ring","live") AND ((caller=? AND callee=?) OR (caller=? AND callee=?))',[$uid,$b,$b,$uid]);
 q('DELETE FROM notifs WHERE (user_id=? AND actor=?) OR (user_id=? AND actor=?)',[$uid,$b,$b,$uid]);});out(['ok'=>1]);
case 'unblock':
 if(!$post)err('POST required',405);$b=(int)($in['id']??0);
 mv_db_transaction(function()use($uid,$b){mv_lock_accounts($uid,$b);q('DELETE FROM blocks WHERE blocker=? AND blocked=?',[$uid,$b]);});out(['ok'=>1]);
case 'blocked':
 out(q('SELECT x.id,x.username,x.name,x.avatar FROM blocks b JOIN users x ON x.id=b.blocked WHERE b.blocker=? ORDER BY x.username',[$uid])->fetchAll());
case 'notifs':
 if(!q('SELECT 1 FROM notifs WHERE user_id=? AND type="welcome"',[$uid])->fetch())q('INSERT INTO notifs(user_id,type,created) SELECT id,"welcome",UNIX_TIMESTAMP(created_at) FROM users WHERE id=?',[$uid]);
 $gate=legacy_notif_where($uid).p_notif_where($uid);
 // Collapse authorized reaction actors BEFORE the 80-item list limit.
 // Keep read and unread groups separate. Notification ids are monotonic
 // insertion identifiers; the newest eligible id represents each group.
 $groups='SELECT recent.id,1 actors FROM (SELECT n.id FROM notifs n WHERE n.user_id=? AND n.type<>"plike"'.$gate.' ORDER BY n.created DESC,n.id DESC LIMIT 80) recent
 UNION ALL SELECT MAX(n.id) id,COUNT(DISTINCT n.actor) actors FROM notifs n WHERE n.user_id=? AND n.type="plike"'.$gate.' GROUP BY n.data,(n.read_at IS NOT NULL)';
 $rows=q('SELECT n.id,n.type,n.actor,n.data,n.created t,n.read_at r,u.username,u.name,u.avatar,COALESCE((SELECT status+1 FROM follows WHERE follower_id=? AND followee_id=n.actor),0) rel,COALESCE((SELECT status+1 FROM follows WHERE follower_id=n.actor AND followee_id=?),0) incoming_rel,gg.name gname,gg.img gimg,GREATEST(g.actors-1,0) mpOthers FROM ('.$groups.') g JOIN notifs n ON n.id=g.id LEFT JOIN users u ON u.id=n.actor LEFT JOIN cgroups gg ON n.type="ginv" AND gg.id=CAST(n.data AS UNSIGNED) WHERE n.user_id=? ORDER BY n.created DESC,n.id DESC LIMIT 80',[$uid,$uid,$uid,$uid,$uid])->fetchAll();
 if(p_enabled()){
   // Exact comment events carry post/id; legacy rows have only the post key.
   // Normalize the wire contract after the visibility gate has checked the event.
   foreach($rows as &$n)if(in_array($n['type'],['pcomment','preply','pcmention'],true))$n['data']=explode('/',$n['data'],2)[0];unset($n);
   $postKeys=[];foreach($rows as $n)if(in_array($n['type'],['plike','pcomment','preply','pmention','pcmention','pquote','pcollab','prview100','prview1000'],true))$postKeys[$n['data']]=true;
   if($postKeys){$keys=array_keys($postKeys);$ph=implode(',',array_fill(0,count($keys),'?'));$thumbs=[];foreach(q('SELECT p.pk,MIN(m.pos) pos FROM mv_posts p JOIN users a ON a.id=p.user_id JOIN mv_post_media m ON m.post_id=p.id WHERE p.pk IN ('.$ph.') AND p.sensitive=0 AND '.p_vis($uid).' GROUP BY p.pk',$keys)->fetchAll() as $item)$thumbs[$item['pk']]=(int)$item['pos'];foreach($rows as &$n)if(isset($thumbs[$n['data']])&&in_array($n['type'],['plike','pcomment','preply','pmention','pcmention','pquote','pcollab','prview100','prview1000'],true))$n['post_thumb_pos']=$thumbs[$n['data']];unset($n);}
   $reelKeys=mv_notif_reel_keys(array_keys($postKeys),$uid);foreach($rows as &$n)if(isset($reelKeys[$n['data']])&&in_array($n['type'],['plike','pcomment','preply','pmention','pcmention','pquote','pcollab','prview100','prview1000'],true))$n['post_reel']=true;unset($n);
   $commentRows=[];foreach($rows as $n)if(in_array($n['type'],['pcomment','preply','pcmention'],true))$commentRows[]=$n['id'];
   if($commentRows){
     $ph=implode(',',array_fill(0,count($commentRows),'?'));$links=[];
     $sql='SELECT n.id,MAX(c.id) comment_id FROM notifs n JOIN mv_posts p ON p.pk='.p_notif_post_key_sql().' JOIN users a ON a.id=p.user_id JOIN mv_post_comments c ON c.post_id=p.id AND c.user_id=n.actor WHERE n.user_id=? AND n.id IN ('.$ph.') AND '.p_vis($uid).' AND '.p_comment_visible('c',$uid).' AND '.p_notif_comment_match('c').' AND ((n.type="pcomment" AND c.parent_id IS NULL) OR (n.type="preply" AND c.parent_id IS NOT NULL) OR (n.type="pcmention" AND EXISTS(SELECT 1 FROM mv_post_comment_mentions cm WHERE cm.comment_id=c.id AND cm.user_id=?))) GROUP BY n.id';
     foreach(q($sql,array_merge([$uid],$commentRows,[$uid]))->fetchAll() as $link)$links[$link['id']]=(string)$link['comment_id'];
     foreach($rows as &$n)if(isset($links[$n['id']]))$n['comment_id']=$links[$n['id']];unset($n);
   }
 }
 foreach($rows as &$n){$system=mv_system_notification($n);if($system!==null){$n['system']=$system;$n['data']='';}}unset($n);
 out($rows);
case 'notif_read':
 if(array_key_exists('id',$in)||array_key_exists('through',$in)){
  if(array_key_exists('id',$in)&&array_key_exists('through',$in))err('Invalid notification acknowledgement');
  $single=array_key_exists('id',$in);$raw=$in[$single?'id':'through'];
  if((!is_int($raw)&&!is_string($raw))||!preg_match('/^[1-9][0-9]{0,18}$/D',(string)$raw)||filter_var($raw,FILTER_VALIDATE_INT)===false)err('Invalid notification identifier');
  $protect=$single?'':' AND NOT (actor=0 AND type IN('.mv_system_types_sql(true).'))';
  q('UPDATE notifs SET read_at=UNIX_TIMESTAMP() WHERE user_id=? AND id'.($single?'=':'<=').'? AND read_at IS NULL'.$protect,[$uid,(int)$raw]);
 }else q('UPDATE notifs SET read_at=UNIX_TIMESTAMP() WHERE user_id=? AND read_at IS NULL AND NOT (actor=0 AND type IN('.mv_system_types_sql(true).'))',[$uid]);
 out(['ok'=>1,'nu'=>nunread()]);
case 'reqs':
 $rq=q('SELECT x.id,x.username,x.name,x.avatar,(SELECT body FROM messages WHERE sender_id=r.sender AND receiver_id=? AND deleted=0 ORDER BY id DESC LIMIT 1) body,r.created t FROM chat_req r JOIN users x ON x.id=r.sender WHERE r.target=? AND r.state=0 AND x.id NOT IN(SELECT blocked FROM blocks WHERE blocker=?) AND NOT EXISTS(SELECT 1 FROM mv_chat_prefs cp WHERE cp.user_id=r.target AND cp.peer_id=r.sender AND cp.locked=1) ORDER BY r.created DESC',[$uid,$uid,$uid])->fetchAll();foreach($rq as &$r1)$r1['tk']=thread_tk($uid,(int)$r1['id']);unset($r1);out($rq);
case 'chat_accept':
 $a=(int)($in['id']??0);
 if(q('UPDATE chat_req SET state=1 WHERE sender=? AND target=? AND state=0',[$a,$uid])->rowCount()){q('DELETE FROM notifs WHERE user_id=? AND actor=? AND type="mreq"',[$uid,$a]);notify($a,'maccept',$uid);finish(['ok'=>1]);set_time_limit(20);try{chat_push($a,$uid);}catch(Throwable $e){}exit;}
 out(['ok'=>1]);
case 'chat_decline':
 $a=(int)($in['id']??0);q('UPDATE chat_req SET state=2 WHERE sender=? AND target=? AND state=0',[$a,$uid]);q('DELETE FROM notifs WHERE user_id=? AND actor=? AND type="mreq"',[$uid,$a]);out(['ok'=>1]);
case 'set_act':
 q('UPDATE users SET act=? WHERE id=?',[(int)!empty($in['act']),$uid]);out(['ok'=>1]);
case 'gif_config':
 $local=[];$f=__DIR__.'/gifs/catalog.json';if(is_file($f))$local=(array)json_decode((string)file_get_contents($f),true);
 $local=array_values(array_filter($local,fn($x)=>isset($x['id'])&&preg_match('/^[a-z0-9_-]{1,64}$/D',$x['id'])&&is_file(__DIR__.'/gifs/'.$x['id'].'.gif')));
 out(['local'=>$local,'key'=>defined('GIPHY_PUBLIC_KEY')?GIPHY_PUBLIC_KEY:'']);
case 'tracks':
 $lib=[];$f=__DIR__.'/music/tracks.json';if(is_file($f))$lib=(array)json_decode((string)file_get_contents($f),true);
 $lib=array_values(array_filter($lib,fn($x)=>is_array($x)&&isset($x['id'],$x['title'])&&preg_match('/^l:[A-Za-z0-9_.-]{1,60}$/D',$x['id'])&&is_file(__DIR__.'/music/'.substr($x['id'],2))));
 out(['lib'=>$lib,'trending'=>mv_story_trending_music($uid)]);
case 's_highlight_list':
 if($post)err('GET required',405);rl('storyhlread:'.$uid,60,60);out(['enabled'=>mv_story_highlights_enabled(),'items'=>mv_story_highlights_list($uid,p_comment_id($_GET['owner']??null))]);
case 's_highlight_save':
 if(!$post)err('POST required',405);rl('storyhlwrite:'.$uid,30,60);out(mv_story_highlight_save($uid,$in));
case 's_highlight_delete':
 if(!$post)err('POST required',405);rl('storyhlwrite:'.$uid,30,60);mv_story_highlight_delete($uid,p_comment_id($in['id']??null),$in['version']??null);out(['ok'=>1]);
case 's_highlight_reorder':
 if(!$post)err('POST required',405);rl('storyhlwrite:'.$uid,30,60);out(mv_story_highlight_reorder($uid,$in));
case 's_highlight_cover':
 if($post)err('GET required',405);p_media_account($uid);rl('storymedia:'.$uid,360,60);$jpeg=mv_story_highlight_cover($uid,p_comment_id($_GET['id']??null));if($jpeg===null)err('Not found',404);header('Content-Type: image/jpeg');header('Content-Length: '.strlen($jpeg));header('X-Content-Type-Options: nosniff');echo $jpeg;exit;
case 's_highlight_item':
 if($post)err('GET required',405);rl('storyhlitem:'.$uid,120,60);$hid=p_comment_id($_GET['id']??null);$sid=p_comment_id($_GET['story']??null);
 $item=mv_story_highlight_item($uid,$hid,$sid);if(!$item)err('Not found',404);
 // Restore only currently permitted, recorded mention identities, never raw layout names.
 $item['ment']=mv_story_highlight_mentions($uid,$hid,$sid);
 $item['layout']=null;try{$layout=q('SELECT layout FROM story_layout WHERE story_id=?',[$sid])->fetchColumn();if($layout){$clean=story_layout_clean(json_decode($layout,true));$clean['mentions']=(object)array_intersect_key($clean['mentions'],array_fill_keys($item['ment'],true));$item['layout']=$clean;}}catch(PDOException $e){if($e->getCode()!=='42S02')throw $e;}
 $item['audio']=null;$music=(string)$item['music'];
 if(strpos($music,'u:')===0&&mv_story_highlight_audio($uid,$hid,$sid))$item['audio']='upload';
 elseif(preg_match('/^l:[A-Za-z0-9_.-]{1,60}$/D',$music)){$catalog=__DIR__.'/music/tracks.json';$name=substr($music,2);if(is_file($catalog)&&is_file(__DIR__.'/music/'.$name)&&!is_link(__DIR__.'/music/'.$name)){foreach((array)json_decode((string)file_get_contents($catalog),true) as $track){if(is_array($track)&&($track['id']??null)===$music){$item['audio']='local';$item['track']=$name;break;}}}}
 if(!$item['audio'])$item['mt']='';unset($item['file'],$item['music']);out($item);
case 's_highlight_audio':
 if($post)err('GET required',405);p_media_account($uid);rl('storymedia:'.$uid,360,60);mv_story_highlight_audio_stream($uid,p_comment_id($_GET['id']??null),p_comment_id($_GET['story']??null));
case 's_highlight_media':
 if($post)err('GET required',405);p_media_account($uid);rl('storymedia:'.$uid,360,60);mv_story_highlight_stream($uid,p_comment_id($_GET['id']??null),p_comment_id($_GET['story']??null));
case 's_archive_config':
 if($post)err('GET required',405);out(['enabled'=>mv_story_archive_enabled(),'auto'=>mv_story_archive_auto($uid)]);
case 's_archive_pref':
 if(!$post)err('POST required',405);rl('storyarchivepref:'.$uid,20,60);out(['auto'=>mv_story_archive_set_auto($uid,$in['on']??null)]);
case 's_archive_media':
 if($post)err('GET required',405);if(isset($_GET['account'])&&$_GET['account']!==(string)$uid)err('Not found',404);rl('storymedia:'.$uid,360,60);mv_story_archive_stream($_GET['f']??null,$uid);
case 's_archive_list':
 if($post)err('GET required',405);if(!mv_story_archive_enabled())err('Archive unavailable',503);rl('storyarchive:'.$uid,30,60);
 out(['auto'=>mv_story_archive_auto($uid),'items'=>q('SELECT s.id,s.kind,s.file,s.text,s.bg,s.created,s.exp,s.audience,r.retain_until FROM mv_story_archive r JOIN stories s ON s.id=r.story_id AND s.user_id=r.user_id WHERE r.user_id=? AND r.retain_until>UNIX_TIMESTAMP() ORDER BY s.created DESC,s.id DESC LIMIT 100',[$uid])->fetchAll()]);
case 's_archive_set':
 if(!$post)err('POST required',405);if(!mv_story_archive_enabled())err('Archive unavailable',503);rl('storyarchiveset:'.$uid,30,60);
 $sid=p_comment_id($in['id']??0);if(!is_bool($in['on']??null))err('Invalid archive choice');$on=$in['on'];
 mv_db_transaction(function()use($uid,$sid,$on){
  mv_lock_accounts($uid);$s=q('SELECT id,exp FROM stories WHERE id=? AND user_id=? FOR UPDATE',[$sid,$uid])->fetch();if(!$s)err('Story unavailable',404);
  if(!$on){mv_story_highlight_detach_locked($sid);q('DELETE FROM mv_story_archive WHERE story_id=? AND user_id=?',[$sid,$uid]);return;}
  $result=mv_story_archive_add_locked($uid,$sid);
  if($result==='expired')err('Save before the story expires',409);
  if($result==='full')err('Archive limit reached',409);
 });out(['ok'=>1]);
case 's_media':
 if($post)err('GET required',405);p_media_account($uid);rl('storymedia:'.$uid,360,60);mv_story_stream($_GET['f']??null,$uid);
case 's_cf_list':
 if($post)err('GET required',405);rl('storycfread:'.$uid,60,60);$friends=mv_story_cf_list($uid);out(['version'=>1,'items'=>$friends,'audience_token'=>mv_story_cf_token($uid,$friends)]);
case 's_cf_set':
 if(!$post)err('POST required',405);rl('storycf:'.$uid,60,60);$un=$in['username']??null;if(!is_bool($in['on']??null))err('Invalid Close Friends state');if(!is_string($un)||!preg_match('/^[a-z0-9_.]{3,20}$/D',$un))err('Invalid username');$peer=q('SELECT id FROM users WHERE username=?',[$un])->fetchColumn();if(!$peer||(int)$peer===$uid||is_blocked($uid,(int)$peer))err('Account unavailable',404);mv_db_transaction(function()use($uid,$peer,$in){mv_lock_accounts($uid,(int)$peer);if(is_blocked($uid,(int)$peer))err('Account unavailable',404);if($in['on']){if((int)q('SELECT COUNT(*) FROM story_close_friends WHERE user_id=?',[$uid])->fetchColumn()>=100&&!q('SELECT 1 FROM story_close_friends WHERE user_id=? AND peer_id=?',[$uid,$peer])->fetchColumn())err('Close Friends limit reached');q('INSERT IGNORE INTO story_close_friends VALUES(?,?)',[$uid,$peer]);}else{q('DELETE FROM story_close_friends WHERE user_id=? AND peer_id=?',[$uid,$peer]);q('DELETE sr FROM story_close_recipients sr JOIN stories s ON s.id=sr.story_id WHERE s.user_id=? AND sr.user_id=?',[$uid,$peer]);}});out(['version'=>1,'items'=>mv_story_cf_list($uid)]);
case 's_upload_config':
 if($post)err('GET required',405);out(['enabled'=>mv_story_upload_enabled(),'version'=>1,'chunk_bytes'=>524288,'publication_ready'=>mv_story_upload_enabled()]);
case 's_upload_init':
 if(!$post)err('POST required',405);mv_story_upload_guard();rl('storyupinit:'.$uid,12,60);out(mv_story_upload_init($uid,$in));
case 's_upload_chunk':
 if(!$post)err('POST required',405);mv_story_upload_guard();rl('storyupchunk:'.$uid,180,60);out(mv_story_upload_chunk($uid,$in));
case 's_upload_status':
 if($post)err('GET required',405);mv_story_upload_guard();rl('storyupstatus:'.$uid,60,60);out(mv_story_upload_status($uid,$_GET['id']??null));
case 's_upload_cancel':
 if(!$post)err('POST required',405);mv_story_upload_guard();rl('storyupcancel:'.$uid,20,60);mv_story_upload_cancel($uid,$in['id']??null);out(['ok'=>1]);
case 's_upload_cancel_attempt':
 if(!$post)err('POST required',405);rl('storyupcancel:'.$uid,20,60);out(mv_story_upload_cancel_attempt($uid,$in['attempt']??null));
case 's_publish_status':
 if($post)err('GET required',405);rl('storypublishstatus:'.$uid,60,60);$attempt=mv_story_publish_attempt($_GET['attempt']??null);out(['version'=>1,'receipt'=>mv_story_publish_receipt($uid,$attempt)]);
case 's_post':
 if(!$post)err('POST required',405);$postLimit=p_size(ini_get('post_max_size'));if($postLimit>0&&is_numeric($_SERVER['CONTENT_LENGTH']??null)&&(float)$_SERVER['CONTENT_LENGTH']>$postLimit)err('Story upload exceeds hosting request limit',413);$attempt=null;if(array_key_exists('attempt',$_POST)){$attempt=mv_story_publish_attempt($_POST['attempt']);rl('storypublishstatus:'.$uid,60,60);$receipt=mv_story_publish_receipt($uid,$attempt);if($receipt)out($receipt);mv_story_publish_new_attempt($attempt);}rl('sp:'.$uid,20,3600);$audience=$_POST['audience']??'legacy';if(!in_array($audience,['legacy','public','close'],true))err('Invalid story audience');$aud=$audience==='close'?1:($audience==='public'?2:0);$cfToken=$_POST['cf_token']??null;if($aud===1&&$attempt!==null&&(!is_string($cfToken)||!preg_match('/^[a-f0-9]{64}$/D',$cfToken)))err('Review your Close Friends before publishing',409);
 $kind=$_POST['kind']??'txt';if(!in_array($kind,['img','vid','txt'],true))err('Invalid Story type');
 foreach(['text','bg','music','mt'] as $field)if(isset($_POST[$field])&&!is_string($_POST[$field]))err('Invalid Story field');
 $text=mb_substr(trim((string)($_POST['text']??'')),0,300);$bg=min(11,max(0,(int)($_POST['bg']??0)));
 $dir=__DIR__.'/uploads/stories';
 if(!is_dir($dir)){@mkdir($dir,0755,true);file_put_contents($dir.'/.htaccess',"Options -Indexes\n<FilesMatch \"\\.(php|phtml|phar)$\">\nRequire all denied\n</FilesMatch>\n");}
 $file=null;$an=null;$stored=false;$commitUncertain=false;$f=$_FILES['file']??null;$mediaStage=null;$audioStage=null;
 if(isset($_POST['media_upload'])||isset($_POST['audio_upload'])){mv_story_upload_guard();if($attempt===null)err('Story attempt required',400);}
 if(isset($_POST['media_upload'])){if($kind==='txt'||($f&&($f['error']??UPLOAD_ERR_NO_FILE)!==UPLOAD_ERR_NO_FILE))err('Conflicting media input',400);$mediaStage=mv_story_upload_assemble($uid,$_POST['media_upload'],$attempt,'media',$kind);}
 if(isset($_POST['audio_upload'])){if(isset($_FILES['audio'])&&($_FILES['audio']['error']??UPLOAD_ERR_NO_FILE)!==UPLOAD_ERR_NO_FILE)err('Conflicting audio input',400);$audioStage=mv_story_upload_assemble($uid,$_POST['audio_upload'],$attempt,'audio','aud');}
 // Remove files left by failed validation or failed story INSERT, not committed stories.
 register_shutdown_function(function()use(&$file,&$an,&$stored,&$commitUncertain){if(!$stored&&!$commitUncertain){if($file)mv_story_unlink($file);if($an)mv_story_unlink($an);}});
 if($kind==='img'){
  [$path,$mime]=mv_story_input_path($f,$mediaStage,10000000);$im=mv_decode_image_path($path,$mime);
  $iw=imagesx($im);$ih=imagesy($im);$k=min(1,1920/max($iw,$ih));$nw=max(1,(int)round($iw*$k));$nh=max(1,(int)round($ih*$k));
  $o=imagecreatetruecolor($nw,$nh);if(!$o||!imagecopyresampled($o,$im,0,0,0,0,$nw,$nh,$iw,$ih))err('Could not resize image',500);imagedestroy($im);
  $file=bin2hex(random_bytes(16)).'.jpg';if(!imagejpeg($o,$dir.'/'.$file,84))err('Could not save image',500);imagedestroy($o);
 }elseif($kind==='vid'){
  [$path,$mime]=mv_story_input_path($f,$mediaStage,45000000);
  $ext=$mediaStage!==null?mv_story_upload_extension($mime,false):strtolower(pathinfo($f['name'],PATHINFO_EXTENSION));if(!in_array($ext,['mp4','mov','webm','m4v'],true))err('Use an MP4, MOV or WebM video');
  if(!in_array($mime,mv_story_mime($ext,false),true))err('Video format does not match file');mv_story_validate_container($path,$ext,false);
  $file=bin2hex(random_bytes(16)).'.'.$ext;if(!mv_story_input_save($f,$mediaStage,$dir.'/'.$file))err('Could not save video',500);
 }elseif($text==='')err('Write something or add a photo');
 $music=(string)($_POST['music']??'');$mt=mb_substr(trim((string)($_POST['mt']??'')),0,60);$a=$_FILES['audio']??null;
 if($audioStage!==null||($a&&($a['error']??UPLOAD_ERR_NO_FILE)!==UPLOAD_ERR_NO_FILE)){
  [$path,$mime]=mv_story_input_path($a,$audioStage,6000000);
  $ext=$audioStage!==null?mv_story_upload_extension($mime,true):strtolower(pathinfo($a['name'],PATHINFO_EXTENSION));if(!in_array($mime,mv_story_mime($ext,true),true))err('Unsupported audio format');mv_story_validate_container($path,$ext,true);
  $an='a'.bin2hex(random_bytes(12)).'.'.$ext;if(!mv_story_input_save($a,$audioStage,$dir.'/'.$an))err('Could not save audio',500);$music='u:'.$an;
 }elseif(!preg_match('/^(v|l):[A-Za-z0-9_.\-]{1,60}$/',$music))$music=null;
 $layout=null;if(isset($_POST['layout'])){if(!is_string($_POST['layout'])||strlen($_POST['layout'])>16000)err('Invalid story layout');$layout=json_encode(story_layout_clean(json_decode($_POST['layout'],true)),JSON_THROW_ON_ERROR);}
 $mentions=[];if(isset($_POST['ment'])){if(!is_string($_POST['ment'])||strlen($_POST['ment'])>2048)err('Invalid mentions');$raw=json_decode($_POST['ment'],true);if(is_array($raw))foreach(array_slice($raw,0,5) as $un)if(is_string($un)&&preg_match('/^[a-z0-9_.]{3,20}$/D',strtolower($un)))$mentions[]=strtolower($un);$mentions=array_unique($mentions);}
 // Do not unlink a possibly committed upload on an ambiguous DB connection failure.
 try{$result=mv_db_transaction(function()use($uid,$kind,$file,$text,$bg,$music,$mt,$aud,$db,$attempt,$layout,$mentions,$mediaStage,$audioStage,$cfToken,&$commitUncertain){
  $commitUncertain=false;
  mv_lock_accounts($uid);
  if($attempt!==null){$receipt=mv_story_publish_receipt($uid,$attempt,true);if($receipt)return ['receipt'=>$receipt,'new'=>false,'push'=>[]];mv_story_publish_new_attempt($attempt);}
  foreach([$mediaStage,$audioStage] as $stage)if($stage!==null){mv_story_upload_guard();mv_story_upload_recheck_locked($uid,$attempt,$stage);}
  $friends=$aud===1?mv_story_cf_list($uid):[];if($aud===1){if(!$friends)err('Add at least one Close Friend');if($attempt!==null||$cfToken!==null)mv_story_cf_confirm($uid,$friends,$cfToken);}
  q('INSERT INTO stories(user_id,kind,file,text,bg,music,mt,created,exp,audience) VALUES(?,?,?,?,?,?,?,UNIX_TIMESTAMP(),UNIX_TIMESTAMP()+86400,?)',[$uid,$kind,$file,$text,$bg,$music,$mt,$aud]);
  $sid=(int)$db->lastInsertId();foreach($friends as $friend)q('INSERT INTO story_close_recipients VALUES(?,?)',[$sid,$friend['id']]);
  q('UPDATE users SET story_posted=1 WHERE id=? AND story_posted=0',[$uid]);
  $archiveStatus=mv_story_archive_on_publish_locked($uid,$sid);
  if($layout!==null)q('INSERT INTO story_layout(story_id,layout) VALUES(?,?)',[$sid,$layout]);
  $go=[];foreach($mentions as $un){
   $m=q('SELECT id FROM users WHERE username=?',[$un])->fetch();if(!$m||(int)$m['id']===$uid||is_blocked($uid,(int)$m['id']))continue;
   if($aud!==0&&!q('SELECT 1 FROM stories s WHERE s.id=? AND '.mv_story_visible((int)$m['id']),[$sid])->fetchColumn())continue;
   q('INSERT IGNORE INTO story_mentions VALUES(?,?)',[$sid,(int)$m['id']]);notify((int)$m['id'],'smention',$uid,(string)$sid);
   if(!q('SELECT 1 FROM users WHERE id=? AND last_seen>NOW()-INTERVAL 12 SECOND',[(int)$m['id']])->fetch())$go[]=(int)$m['id'];
  }
  $receipt=['id'=>$sid,'archive'=>$archiveStatus];if($attempt!==null){mv_story_publish_record_locked($uid,$attempt,$sid,$archiveStatus);$receipt['id']=(string)$sid;$receipt['attempt']=$attempt;q('DELETE FROM mv_story_uploads WHERE user_id=? AND attempt=?',[$uid,$attempt]);}
  $commitUncertain=true;return ['receipt'=>$receipt,'new'=>true,'push'=>$go];
 });}catch(Throwable $e){if(!($e instanceof PDOException)||mv_db_contention($e))$commitUncertain=false;throw $e;}
 $commitUncertain=false;$stored=$result['new'];foreach([$mediaStage,$audioStage] as $stage)if($stage!==null&&is_resource($stage['handle']))fclose($stage['handle']);finish($result['receipt']);set_time_limit(25);foreach($result['push'] as $w){try{push_to($w);}catch(Throwable $e){}}exit;
case 's_tray':
 if(mt_rand(1,12)===1){
  mv_story_cleanup_batch(50);}
 $rows=q('SELECT u.id,u.username,u.name,u.avatar,COUNT(*) n,MAX(s.created) latest,SUM(NOT EXISTS(SELECT 1 FROM story_views v WHERE v.story_id=s.id AND v.user_id=:a)) unseen FROM stories s JOIN users u ON u.id=s.user_id WHERE '.mv_story_visible($uid).' AND (s.user_id=:b OR s.audience=1 OR EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=:c AND f.followee_id=s.user_id AND f.status=1) OR EXISTS(SELECT 1 FROM story_mentions sm WHERE sm.story_id=s.id AND sm.user_id=:d)) GROUP BY u.id,u.username,u.name,u.avatar',['a'=>$uid,'b'=>$uid,'c'=>$uid,'d'=>$uid])->fetchAll();
 $aff=[];
 foreach(q('SELECT IF(sender_id=?,receiver_id,sender_id) p,COUNT(*) c FROM messages WHERE (sender_id=? OR receiver_id=?) AND created_at>NOW()-INTERVAL 30 DAY GROUP BY p',[$uid,$uid,$uid])->fetchAll() as $r)$aff[(int)$r['p']]=(int)$r['c'];
 foreach(q('SELECT owner p,COUNT(*) c FROM story_views WHERE user_id=? GROUP BY owner',[$uid])->fetchAll() as $r)$aff[(int)$r['p']]=($aff[(int)$r['p']]??0)+2*(int)$r['c'];
 $now=time();
 foreach($rows as &$r){
  $r['id']=(int)$r['id'];$r['unseen']=(int)$r['unseen'];$r['n']=(int)$r['n'];$r['latest']=(int)$r['latest'];
  $age=$now-$r['latest'];$r['score']=($aff[$r['id']]??0)+($age<3600?60:($age<21600?25:($age<43200?8:0)));
  $l=q('SELECT s.kind lk,s.file lf,s.text lt,s.bg lb FROM stories s WHERE s.user_id=? AND '.mv_story_visible($uid).' ORDER BY s.created DESC LIMIT 1',[$r['id']])->fetch();
  if($l)$r+=$l;}unset($r);
 usort($rows,function($x,$y)use($uid){
  $a=($x['id']===$uid?0:1)<=>($y['id']===$uid?0:1);if($a)return $a;
  $a=($y['unseen']>0)<=>($x['unseen']>0);if($a)return $a;
  $a=$y['score']<=>$x['score'];if($a)return $a;
  return $y['latest']<=>$x['latest'];});
 out($rows);
case 's_user':
 $u=q('SELECT id,username,name,avatar FROM users WHERE username=?',[strtolower($_GET['u']??'')])->fetch();
 if(!$u||is_blocked($uid,(int)$u['id']))err('User not found',404);
 $tid=(int)$u['id'];
 $rows=q('SELECT s.id,s.kind,s.file,s.text,s.bg,s.music,s.mt,s.created,s.exp,s.audience,EXISTS(SELECT 1 FROM story_views v WHERE v.story_id=s.id AND v.user_id=?) seen,COALESCE((SELECT liked FROM story_views v WHERE v.story_id=s.id AND v.user_id=?),0) liked FROM stories s WHERE s.user_id=? AND '.mv_story_visible($uid).' ORDER BY s.created',[$uid,$uid,$tid])->fetchAll();
 foreach($rows as &$r){
  $r['id']=(int)$r['id'];$r['seen']=(int)$r['seen'];$r['liked']=(int)$r['liked'];
  try{$lay=lz(STORY_LAYOUT,fn()=>q('SELECT layout FROM story_layout WHERE story_id=?',[$r['id']])->fetchColumn());if($lay)$r['layout']=story_layout_clean(json_decode($lay,true));}catch(Throwable $e){}
  $r['ment']=mv_story_mention_names($uid,$r['id']);if(isset($r['layout']['mentions']))$r['layout']['mentions']=(object)array_intersect_key($r['layout']['mentions'],array_fill_keys($r['ment'],true));
  if($tid===$uid){$r['views']=(int)q('SELECT COUNT(*) FROM story_views WHERE story_id=?',[$r['id']])->fetchColumn();$r['likes']=(int)q('SELECT COUNT(*) FROM story_views WHERE story_id=? AND liked=1',[$r['id']])->fetchColumn();}}unset($r);
 out(['user'=>$u,'stories'=>$rows]);
case 's_active_state':
 if($post)err('GET required',405);rl('storyactive:'.$uid,120,60);$state=mv_story_active_state($uid,p_comment_id($_GET['id']??null));if(!$state)err('Story unavailable',404);out($state);
case 's_view':
 if(!$post)err('POST required',405);rl('storyview:'.$uid,180,60);out(mv_story_view_write($uid,p_comment_id($in['id']??null)));
case 's_like':
 if(!$post)err('POST required',405);rl('storylike:'.$uid,60,60);$toggle=!array_key_exists('on',$in);$desired=$toggle?null:$in['on'];if(!$toggle&&!is_bool($desired))err('Invalid like state',400);
 out(mv_story_view_write($uid,p_comment_id($in['id']??null),$desired,$toggle));
case 's_viewers':
 if($post)err('GET required',405);rl('storyviewers:'.$uid,60,60);$sid=p_comment_id($_GET['id']??null);
 if(!q('SELECT 1 FROM stories WHERE id=? AND user_id=?',[$sid,$uid])->fetch())err('Not found',404);
 out(q('SELECT x.id,x.username,x.name,x.avatar,v.t,v.liked FROM story_views v JOIN users x ON x.id=v.user_id WHERE v.story_id=? ORDER BY v.liked DESC,v.t DESC LIMIT 200',[$sid])->fetchAll());
case 's_del':
 if(!$post)err('POST required',405);$sid=p_comment_id($in['id']??0);mv_story_delete_locked($sid,$uid);out(['ok'=>1]);
case 'g_elig':
 rl('ge:'.$uid,60,60);
 $gid=0;$gk=(string)($_GET['gk']??'');if($gk!==''){$gid=gid_of($gk);if(!$gid)err('Group not found',404);}
 $s=trim((string)($_GET['q']??''));$e=addcslashes($s,'%_\\');
 $pr=['a'=>$uid,'b'=>$uid,'c'=>$uid,'d'=>$uid,'e'=>$uid];if($s!==''){$pr['q1']="%$e%";$pr['q2']="%$e%";}
 $rows=q('SELECT x.id,x.username,x.name,x.avatar,(x.id IN(SELECT followee_id FROM follows WHERE follower_id=:a AND status=1) OR x.id IN(SELECT follower_id FROM follows WHERE followee_id=:b AND status=1)) ok FROM users x WHERE x.id<>:c AND x.id NOT IN(SELECT blocked FROM blocks WHERE blocker=:d) AND x.id NOT IN(SELECT blocker FROM blocks WHERE blocked=:e) '.($s!==''?'AND (x.username LIKE :q1 OR x.name LIKE :q2) ':'HAVING ok=1 ').'ORDER BY ok DESC,x.name LIMIT 30',$pr)->fetchAll();
 foreach($rows as &$r1){$r1['id']=(int)$r1['id'];$r1['ok']=(int)$r1['ok'];$r1['member']=$gid?(int)(bool)q('SELECT 1 FROM gmembers WHERE group_id=? AND user_id=?',[$gid,$r1['id']])->fetch():0;$r1['pending']=$gid?(int)(bool)q('SELECT 1 FROM ginvites WHERE group_id=? AND user_id=?',[$gid,$r1['id']])->fetch():0;}unset($r1);
 out($rows);
case 'g_create':
 if(!$post)err('POST required',405);
 rl('gc:'.$uid,10,3600);
 $name=mb_substr(trim((string)($_POST['name']??'')),0,40);if($name==='')err('Give your group a name');
 $img=null;$f=$_FILES['img']??null;
 if($f&&!$f['error']){
  $im=mv_decode_image($f,6000000);
  $w0=imagesx($im);$h0=imagesy($im);$s0=min($w0,$h0);$o=imagecreatetruecolor(320,320);
  imagecopyresampled($o,$im,0,0,($w0-$s0)>>1,($h0-$s0)>>1,320,320,$s0,$s0);
  $img='g'.bin2hex(random_bytes(8)).'.jpg';imagejpeg($o,__DIR__.'/uploads/'.$img,85);}
 $gk=bin2hex(random_bytes(8));
 q('INSERT INTO cgroups(gk,name,img,owner,code,created) VALUES(?,?,?,?,?,UNIX_TIMESTAMP())',[$gk,$name,$img,$uid,bin2hex(random_bytes(6))]);
 $gid=(int)$db->lastInsertId();
 q('INSERT INTO gmembers(group_id,user_id,role,joined) VALUES(?,?,1,UNIX_TIMESTAMP())',[$gid,$uid]);
 gsys($gid,'created the group');
 $go=[];foreach(array_slice(array_unique(array_map('intval',(array)json_decode((string)($_POST['members']??'[]'),true))),0,30) as $m)if(ginvite($gid,$m))$go[]=$m;
 finish(['gk'=>$gk,'invited'=>count($go)]);set_time_limit(25);foreach($go as $w){try{push_to($w);}catch(Throwable $e){}}exit;
case 'g_open':
 $gid=gid_of((string)($_GET['gk']??''));if(!$gid)err('Group not found',404);
 $bf=(int)($_GET['before']??0);$info=!empty($_GET['info']);
 $rows=[];$more=false;
 if(!$info){
  $rows=q('SELECT m.id,m.sender_id s,m.photo_album album,u.name sn,m.body,m.reply_to rt,r.body rb,r.sender_id rs,m.sys,m.deleted d,m.created t FROM gmsgs m LEFT JOIN users u ON u.id=m.sender_id LEFT JOIN gmsgs r ON r.id=m.reply_to WHERE m.group_id=?'.($bf?' AND m.id<'.$bf:'').' ORDER BY m.id DESC LIMIT 41',[$gid])->fetchAll();
  $more=count($rows)>40;$rows=array_reverse(array_slice($rows,0,40));
  foreach($rows as &$r1){if($r1['d'])$r1['body']='';$r1['s']=(int)$r1['s'];}unset($r1);
  if($bf)out(['msgs'=>$rows,'more'=>$more]);}
 $g=q('SELECT gk,name,img,code FROM cgroups WHERE id=?',[$gid])->fetch();
 $mem=q('SELECT u.id,u.username,u.name,u.avatar,m.role,m.last_read,m.read_t FROM gmembers m JOIN users u ON u.id=m.user_id WHERE m.group_id=? ORDER BY m.role DESC,u.name LIMIT 200',[$gid])->fetchAll();
 $pend=q('SELECT u.id,u.username,u.name,u.avatar FROM ginvites i JOIN users u ON u.id=i.user_id WHERE i.group_id=?',[$gid])->fetchAll();
 if(!$info){$last=(int)q('SELECT COALESCE(MAX(id),0) FROM gmsgs WHERE group_id=?',[$gid])->fetchColumn();q('UPDATE gmembers SET last_read=GREATEST(last_read,?),read_t=UNIX_TIMESTAMP() WHERE group_id=? AND user_id=?',[$last,$gid,$uid]);}
 out(['g'=>$g,'role'=>(int)q('SELECT role FROM gmembers WHERE group_id=? AND user_id=?',[$gid,$uid])->fetchColumn(),'members'=>$mem,'pending'=>$pend,'msgs'=>$rows,'more'=>$more,'gcall'=>gactive($gid),'unread'=>unread()]);
case 'g_sync':
 $gid=gid_of((string)($_GET['gk']??''));if(!$gid)err('Group not found',404);
 $since=(int)($_GET['since']??0);$lo=(int)($_GET['lo']??0);
 $rows=q('SELECT m.id,m.sender_id s,m.photo_album album,u.name sn,m.body,m.reply_to rt,r.body rb,r.sender_id rs,m.sys,m.deleted d,m.created t FROM gmsgs m LEFT JOIN users u ON u.id=m.sender_id LEFT JOIN gmsgs r ON r.id=m.reply_to WHERE m.group_id=? AND m.id>? ORDER BY m.id LIMIT 100',[$gid,$since])->fetchAll();
 foreach($rows as &$r1){if($r1['d'])$r1['body']='';$r1['s']=(int)$r1['s'];}unset($r1);
 if(empty($_GET['bg'])){$mx=(int)q('SELECT COALESCE(MAX(id),0) FROM gmsgs WHERE group_id=?',[$gid])->fetchColumn();q('UPDATE gmembers SET last_read=GREATEST(last_read,?),read_t=UNIX_TIMESTAMP() WHERE group_id=? AND user_id=?',[$mx,$gid,$uid]);}
 out(['msgs'=>$rows,'reads'=>q('SELECT user_id id,last_read,read_t FROM gmembers WHERE group_id=?',[$gid])->fetchAll(),'del'=>q('SELECT id FROM gmsgs WHERE group_id=? AND deleted=1 AND id>=?',[$gid,$lo])->fetchAll(PDO::FETCH_COLUMN),'gcall'=>gactive($gid),'unread'=>unread()]);
case 'g_send':
 if(!$post)err('POST required',405);
 rl('gs:'.$uid,40,10);
 $gid=gid_of((string)($in['gk']??''));if(!$gid)err('Group not found',404);
 $b=trim((string)($in['body']??''));if($b===''||mb_strlen($b)>2000)err('Message must be 1-2000 characters');
 if(strpos($b,'[[post:')===0){if(!p_enabled()||!preg_match('/^\[\[post:([A-Za-z0-9]{11})\]\]$/D',$b,$postMatch))err('Post unavailable',404);p_available($postMatch[1],$uid);}
  if(strpos($b,'[[reel:')===0){if(!preg_match('/^\[\[reel:([A-Za-z0-9]{11})\]\]$/D',$b,$reelMatch))err('Reel unavailable',404);p_reel_link_row($reelMatch[1],$uid);}
 mv_media_reference_guard($b);
 if(strpos($b,'[[gif:')===0){if(!preg_match('/^\\[\\[gif:(local|giphy):([A-Za-z0-9_-]{1,64})\\]\\]$/D',$b,$gm))err('Invalid GIF');if($gm[1]==='local'&&!is_file(__DIR__.'/gifs/'.$gm[2].'.gif'))err('GIF not available');if($gm[1]==='giphy'&&!defined('GIPHY_PUBLIC_KEY'))err('Online GIFs are not configured');}
 $rt=(int)($in['reply_to']??0);if($rt&&!q('SELECT 1 FROM gmsgs WHERE id=? AND group_id=?',[$rt,$gid])->fetch())$rt=0;
 q('INSERT INTO gmsgs(group_id,sender_id,body,reply_to,created) VALUES(?,?,?,?,UNIX_TIMESTAMP())',[$gid,$uid,$b,$rt?:null]);
 $id=(int)$db->lastInsertId();
 q('UPDATE gmembers SET last_read=GREATEST(last_read,?),read_t=UNIX_TIMESTAMP() WHERE group_id=? AND user_id=?',[$id,$gid,$uid]);
 finish(['id'=>$id]);set_time_limit(25);gpush($gid,$uid);exit;
case 'g_upload':
 if(!$post)err('POST required',405);
 rl('gu:'.$uid,20,60);
 $gid=gid_of((string)($_POST['gk']??''));if(!$gid)err('Group not found',404);
 $f=$_FILES['photo']??null;
 $album=$_POST['album']??null;
 if($album!==null&&(!is_string($album)||!preg_match('/^[a-f0-9]{32}$/D',$album)))err('Invalid photo group');
 $im=mv_decode_image($f,8000000);
 $iw=imagesx($im);$ih=imagesy($im);$k=min(1,1280/max($iw,$ih));$nw=max(1,(int)round($iw*$k));$nh=max(1,(int)round($ih*$k));
 $o=imagecreatetruecolor($nw,$nh);imagefill($o,0,0,imagecolorallocate($o,255,255,255));imagecopyresampled($o,$im,0,0,0,0,$nw,$nh,$iw,$ih);
 @mkdir(__DIR__.'/uploads/chat',0755,true);
 $n=bin2hex(random_bytes(10)).'.jpg';if(!imagejpeg($o,__DIR__.'/uploads/chat/'.$n,82))err('Could not save photo',500);
 $body="[[img:$n:{$nw}x{$nh}]]";
 $stored=false;register_shutdown_function(function()use($n,&$stored){if(!$stored)@unlink(__DIR__.'/uploads/chat/'.$n);});
 $db->beginTransaction();try{if(!q('SELECT 1 FROM gmembers WHERE group_id=? AND user_id=? FOR UPDATE',[$gid,$uid])->fetchColumn()){$db->rollBack();err('Group not found',404);}
 q('INSERT INTO gmsgs(group_id,sender_id,body,created,photo_album) VALUES(?,?,?,UNIX_TIMESTAMP(),?)',[$gid,$uid,$body,$album]);$id=(int)$db->lastInsertId();$db->commit();$stored=true;}catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
 q('UPDATE gmembers SET last_read=GREATEST(last_read,?),read_t=UNIX_TIMESTAMP() WHERE group_id=? AND user_id=?',[$id,$gid,$uid]);
 finish(['id'=>$id,'body'=>$body]);set_time_limit(25);gpush($gid,$uid);exit;
case 'g_unsend':
 $gid=gid_of((string)($in['gk']??''));if(!$gid)err('Group not found',404);
 $m=q('SELECT sender_id FROM gmsgs WHERE id=? AND group_id=? AND sys=0',[(int)($in['id']??0),$gid])->fetch();
 if($m&&((int)$m['sender_id']===$uid||gadmin($gid)))q('UPDATE gmsgs SET deleted=1 WHERE id=?',[(int)$in['id']]);
 out(['ok'=>1]);
case 'g_invite':
 $gid=gid_of((string)($in['gk']??''));if(!$gid)err('Group not found',404);
 $go=[];foreach(array_slice(array_unique(array_map('intval',(array)($in['ids']??[]))),0,30) as $m)if(ginvite($gid,$m))$go[]=$m;
 finish(['sent'=>count($go)]);set_time_limit(25);foreach($go as $w){try{push_to($w);}catch(Throwable $e){}}exit;
case 'g_accept':
 $gid=(int)($in['id']??0);
 if(!q('SELECT 1 FROM ginvites WHERE group_id=? AND user_id=?',[$gid,$uid])->fetch())err('This invite is no longer available');
 q('DELETE FROM ginvites WHERE group_id=? AND user_id=?',[$gid,$uid]);
 $mx=(int)q('SELECT COALESCE(MAX(id),0) FROM gmsgs WHERE group_id=?',[$gid])->fetchColumn();
 q('INSERT IGNORE INTO gmembers(group_id,user_id,role,joined,last_read) VALUES(?,?,0,UNIX_TIMESTAMP(),?)',[$gid,$uid,$mx]);
 gsys($gid,'joined the group');q('DELETE FROM notifs WHERE user_id=? AND type="ginv" AND data=?',[$uid,(string)$gid]);
 out(['gk'=>q('SELECT gk FROM cgroups WHERE id=?',[$gid])->fetchColumn()]);
case 'g_decline':
 $gid=(int)($in['id']??0);q('DELETE FROM ginvites WHERE group_id=? AND user_id=?',[$gid,$uid]);q('DELETE FROM notifs WHERE user_id=? AND type="ginv" AND data=?',[$uid,(string)$gid]);out(['ok'=>1]);
case 'g_preview':
 $g=q('SELECT id,gk,name,img FROM cgroups WHERE code=?',[(string)($_GET['code']??'')])->fetch();if(!$g)err('This invite link is not valid',404);
 $gid=(int)$g['id'];
 $mem=q('SELECT 1 FROM gmembers WHERE group_id=? AND user_id=?',[$gid,$uid])->fetch();
 $ok=$mem||q('SELECT 1 FROM ginvites WHERE group_id=? AND user_id=?',[$gid,$uid])->fetch()||q('SELECT 1 FROM gmembers m WHERE m.group_id=? AND m.role=1 AND m.user_id IN(SELECT followee_id FROM follows WHERE follower_id=? AND status=1 UNION SELECT follower_id FROM follows WHERE followee_id=? AND status=1)',[$gid,$uid,$uid])->fetch();
 out(['name'=>$g['name'],'img'=>$g['img'],'n'=>(int)q('SELECT COUNT(*) FROM gmembers WHERE group_id=?',[$gid])->fetchColumn(),'ok'=>(int)(bool)$ok,'gk'=>$mem?$g['gk']:null]);
case 'g_join':
 rl('gj:'.$uid,20,3600);
 $g=q('SELECT id,gk FROM cgroups WHERE code=?',[(string)($in['code']??'')])->fetch();if(!$g)err('This invite link is not valid',404);
 $gid=(int)$g['id'];
 if(q('SELECT 1 FROM gmembers WHERE group_id=? AND user_id=?',[$gid,$uid])->fetch())out(['gk'=>$g['gk']]);
 $ok=q('SELECT 1 FROM ginvites WHERE group_id=? AND user_id=?',[$gid,$uid])->fetch()||q('SELECT 1 FROM gmembers m WHERE m.group_id=? AND m.role=1 AND m.user_id IN(SELECT followee_id FROM follows WHERE follower_id=? AND status=1 UNION SELECT follower_id FROM follows WHERE followee_id=? AND status=1)',[$gid,$uid,$uid])->fetch();
 if(!$ok)err('You can only join if you are connected with a group admin',403);
 q('DELETE FROM ginvites WHERE group_id=? AND user_id=?',[$gid,$uid]);
 $mx=(int)q('SELECT COALESCE(MAX(id),0) FROM gmsgs WHERE group_id=?',[$gid])->fetchColumn();
 q('INSERT IGNORE INTO gmembers(group_id,user_id,role,joined,last_read) VALUES(?,?,0,UNIX_TIMESTAMP(),?)',[$gid,$uid,$mx]);
 gsys($gid,'joined using the invite link');q('DELETE FROM notifs WHERE user_id=? AND type="ginv" AND data=?',[$uid,(string)$gid]);
 out(['gk'=>$g['gk']]);
case 'g_leave':
 $gid=gid_of((string)($in['gk']??''));if(!$gid)err('Group not found',404);
 gsys($gid,'left');q('DELETE FROM gmembers WHERE group_id=? AND user_id=?',[$gid,$uid]);q('UPDATE gcall_p p JOIN gcalls c ON c.id=p.call_id SET p.left_t=UNIX_TIMESTAMP() WHERE c.group_id=? AND p.user_id=? AND p.left_t=0',[$gid,$uid]);
 if(!q('SELECT 1 FROM gmembers WHERE group_id=? AND role=1',[$gid])->fetch())q('UPDATE gmembers SET role=1 WHERE group_id=? ORDER BY joined LIMIT 1',[$gid]);
 if(!q('SELECT 1 FROM gmembers WHERE group_id=?',[$gid])->fetch()){q('DELETE FROM gmsgs WHERE group_id=?',[$gid]);q('DELETE FROM ginvites WHERE group_id=?',[$gid]);q('DELETE FROM cgroups WHERE id=?',[$gid]);}
 out(['ok'=>1]);
case 'g_edit':
 if(!$post)err('POST required',405);
 $gid=gid_of((string)($_POST['gk']??''));if(!$gid)err('Group not found',404);if(!gadmin($gid))err('Only admins can change this',403);
 $name=mb_substr(trim((string)($_POST['name']??'')),0,40);if($name!==''){q('UPDATE cgroups SET name=? WHERE id=?',[$name,$gid]);gsys($gid,'renamed the group to "'.$name.'"');}
 $f=$_FILES['img']??null;
 if($f&&($f['error']??UPLOAD_ERR_NO_FILE)!==UPLOAD_ERR_NO_FILE){$im=mv_decode_image($f,6000000);
  if($im){$w0=imagesx($im);$h0=imagesy($im);$s0=min($w0,$h0);$o=imagecreatetruecolor(320,320);imagecopyresampled($o,$im,0,0,($w0-$s0)>>1,($h0-$s0)>>1,320,320,$s0,$s0);$img='g'.bin2hex(random_bytes(8)).'.jpg';imagejpeg($o,__DIR__.'/uploads/'.$img,85);q('UPDATE cgroups SET img=? WHERE id=?',[$img,$gid]);}}
 out(['ok'=>1]);
case 'g_role':
 $gid=gid_of((string)($in['gk']??''));if(!$gid||!gadmin($gid))err('Only admins can do this',403);
 q('UPDATE gmembers SET role=? WHERE group_id=? AND user_id=?',[!empty($in['admin'])?1:0,$gid,(int)($in['id']??0)]);out(['ok'=>1]);
case 'g_kick':
 $gid=gid_of((string)($in['gk']??''));if(!$gid||!gadmin($gid))err('Only admins can do this',403);
 $t=(int)($in['id']??0);if($t===$uid||$t===(int)q('SELECT owner FROM cgroups WHERE id=?',[$gid])->fetchColumn())err("You can't remove this member",403);
 q('DELETE FROM gmembers WHERE group_id=? AND user_id=?',[$gid,$t]);q('UPDATE gcall_p p JOIN gcalls c ON c.id=p.call_id SET p.left_t=UNIX_TIMESTAMP() WHERE c.group_id=? AND p.user_id=? AND p.left_t=0',[$gid,$t]);gsys($gid,'removed '.q('SELECT name FROM users WHERE id=?',[$t])->fetchColumn());out(['ok'=>1]);
case 'gc_start':
 rl('gcs:'.$uid,20,600);gc_sweep();
 $gid=gid_of((string)($in['gk']??''));if(!$gid)err('Group not found',404);
 $c=q('SELECT * FROM gcalls WHERE group_id=? AND active=1',[$gid])->fetch();$new=!$c;
 if($new){q('INSERT INTO gcalls(group_id,started_by,video,t0) VALUES(?,?,?,UNIX_TIMESTAMP())',[$gid,$uid,!empty($in['video'])?1:0]);$cid=(int)$db->lastInsertId();$vid=!empty($in['video'])?1:0;}
 else{$cid=(int)$c['id'];$vid=(int)$c['video'];}
 $live=q('SELECT p.user_id FROM gcall_p p JOIN gcalls c ON c.id=p.call_id JOIN gmembers m ON m.group_id=c.group_id AND m.user_id=p.user_id WHERE p.call_id=? AND p.left_t=0 AND p.hb>UNIX_TIMESTAMP()-20',[$cid])->fetchAll(PDO::FETCH_COLUMN);
 if(count($live)>=($vid?4:8)&&!in_array((string)$uid,array_map('strval',$live),true))err('This call is full');
 q('INSERT INTO gcall_p(call_id,user_id,joined,hb) VALUES(?,?,UNIX_TIMESTAMP(),UNIX_TIMESTAMP()) ON DUPLICATE KEY UPDATE left_t=0,hb=UNIX_TIMESTAMP(),joined=UNIX_TIMESTAMP()',[$cid,$uid]);
 $peers=array_values(array_map('intval',array_diff(array_map('intval',$live),[$uid])));
 if($new){finish(['id'=>$cid,'video'=>$vid,'peers'=>$peers]);set_time_limit(25);gpush($gid,$uid);exit;}
 out(['id'=>$cid,'video'=>$vid,'peers'=>$peers]);
case 'gc_poll':
 $cid=(int)($_GET['id']??0);$c=q('SELECT * FROM gcalls WHERE id=?',[$cid])->fetch();
 if(!$c||!$c['active']||!q('SELECT 1 FROM gmembers m JOIN gcall_p p ON p.user_id=m.user_id AND p.call_id=? AND p.left_t=0 WHERE m.group_id=? AND m.user_id=?',[$cid,$c['group_id'],$uid])->fetch())out(['ended'=>1]);
 q('UPDATE gcall_p SET hb=UNIX_TIMESTAMP() WHERE call_id=? AND user_id=? AND left_t=0',[$cid,$uid]);
 out(['ended'=>(int)!$c['active'],'peers'=>q('SELECT u.id,u.username,u.name,u.avatar FROM gcall_p p JOIN gcalls c ON c.id=p.call_id JOIN gmembers m ON m.group_id=c.group_id AND m.user_id=p.user_id JOIN users u ON u.id=p.user_id WHERE p.call_id=? AND p.left_t=0 AND p.hb>UNIX_TIMESTAMP()-20 AND p.user_id<>?',[$cid,$uid])->fetchAll(),'sigs'=>q('SELECT s.id,s.from_u,s.kind,s.data FROM gsig s JOIN gcalls c ON c.id=s.call_id JOIN gmembers m ON m.group_id=c.group_id AND m.user_id=s.from_u WHERE s.call_id=? AND s.to_u=? AND s.id>? ORDER BY s.id LIMIT 60',[$cid,$uid,(int)($_GET['since']??0)])->fetchAll()]);
case 'gc_sig':
 $cid=(int)($in['id']??0);$to=(int)($in['to']??0);$k=(string)($in['kind']??'');$d=(string)($in['data']??'');
 if(!in_array($k,['offer','answer','ice'],true)||strlen($d)>30000)err('Bad signal');
 if((int)q('SELECT COUNT(*) FROM gcall_p p JOIN gcalls c ON c.id=p.call_id AND c.active=1 JOIN gmembers m ON m.group_id=c.group_id AND m.user_id=p.user_id WHERE p.call_id=? AND p.user_id IN(?,?) AND p.left_t=0',[$cid,$uid,$to])->fetchColumn()!==2)err('Not in this call');
 q('INSERT INTO gsig(call_id,from_u,to_u,kind,data) VALUES(?,?,?,?,?)',[$cid,$uid,$to,$k,$d]);out(['ok'=>1]);
case 'gc_leave':
 $cid=(int)($in['id']??0);q('UPDATE gcall_p SET left_t=UNIX_TIMESTAMP() WHERE call_id=? AND user_id=?',[$cid,$uid]);gc_sweep();
 if(mt_rand(1,10)===1)q('DELETE FROM gsig WHERE call_id<?',[$cid-50]);out(['ok'=>1]);
case 'thread':
 $u=q('SELECT id FROM users WHERE username=?',[strtolower($_GET['u']??'')])->fetch();
 if(!$u||(int)$u['id']===$uid||q('SELECT 1 FROM blocks WHERE blocker=? AND blocked=?',[(int)$u['id'],$uid])->fetch())err('User not found',404);
 out(['tk'=>thread_tk($uid,(int)$u['id'])]);
case 'gate':
 $w=thread_peer((string)($_GET['t']??''));if(!$w)err('Chat not found',404);
 out(['can'=>msg_gate($w)]);
case 'inbox':
 $mode=(string)($_GET['mode']??'normal');if(!in_array($mode,['normal','archived','locked'],true))$mode='normal';if($mode==='locked'&&!chat_granted())err('Chat is locked',403);
 $filter=$mode==='locked'?'COALESCE(cp.locked,0)=1':($mode==='archived'?'COALESCE(cp.locked,0)=0 AND COALESCE(cp.archived,0)=1':'COALESCE(cp.locked,0)=0 AND COALESCE(cp.archived,0)=0');
 $rows=q('SELECT m.id mid,th.tk,u.id,u.username,u.name,u.avatar,IF(m.deleted,"",m.body) body,m.deleted d,m.sender_id,UNIX_TIMESTAMP(m.created_at) t,(SELECT COUNT(*) FROM messages x WHERE x.sender_id=u.id AND x.receiver_id=:a AND x.read_at IS NULL AND x.hid_r=0 AND x.deleted=0) unread,EXISTS(SELECT 1 FROM blocks WHERE blocker=:i AND blocked=u.id) blk,(m.read_at IS NOT NULL) rd,UNIX_TIMESTAMP(m.read_at) rts,u.act uact,TIMESTAMPDIFF(SECOND,u.last_seen,NOW()) ago,(SELECT act FROM users WHERE id=:l) myact FROM messages m JOIN users u ON u.id=IF(m.sender_id=:b,m.receiver_id,m.sender_id) LEFT JOIN mv_chat_prefs cp ON cp.user_id=:p AND cp.peer_id=u.id LEFT JOIN threads th ON th.a=LEAST(u.id,:j) AND th.b=GREATEST(u.id,:k) WHERE m.id IN(SELECT MAX(id) FROM messages WHERE (sender_id=:c AND hid_s=0) OR (receiver_id=:d AND hid_r=0) GROUP BY IF(sender_id=:e,receiver_id,sender_id)) AND '.$filter.' AND u.id NOT IN(SELECT sender FROM chat_req WHERE target=:f AND state IN(0,2)) ORDER BY m.id DESC LIMIT 100',['a'=>$uid,'b'=>$uid,'c'=>$uid,'d'=>$uid,'e'=>$uid,'f'=>$uid,'i'=>$uid,'j'=>$uid,'k'=>$uid,'l'=>$uid,'p'=>$uid])->fetchAll();
 foreach($rows as &$r1){if(!$r1['tk'])$r1['tk']=thread_tk($uid,(int)$r1['id']);$ok=(int)$r1['uact']&&(int)$r1['myact']&&$r1['ago']!==null;$r1['online']=$ok&&(int)$r1['ago']<40;$r1['ago']=$ok?max(0,(int)$r1['ago']):null;unset($r1['uact'],$r1['myact']);}unset($r1);
 if($mode!=='normal')out($rows);
 $gr=q('SELECT g.id gid,g.gk tk,g.name,g.img avatar,(SELECT COUNT(*) FROM gmsgs x WHERE x.group_id=g.id AND x.id>m.last_read AND x.sender_id<>:a AND x.sys=0 AND x.deleted=0) unread,l.body,l.sender_id lsid,l.sys,l.deleted d,COALESCE(l.created,g.created) t,s.name sname FROM cgroups g JOIN gmembers m ON m.group_id=g.id AND m.user_id=:b LEFT JOIN gmsgs l ON l.id=(SELECT MAX(id) FROM gmsgs WHERE group_id=g.id) LEFT JOIN users s ON s.id=l.sender_id',['a'=>$uid,'b'=>$uid])->fetchAll();
 foreach($gr as &$g1){$b=(string)$g1['body'];
  if($g1['d'])$p='Message unsent';elseif(preg_match('/^\[\[img:/',$b))$p='📷 Photo';elseif(preg_match('/^\[\[post:[A-Za-z0-9]{11}\]\]$/D',$b))$p='Shared post';elseif(preg_match('/^\[\[reel:[A-Za-z0-9]{11}\]\]$/D',$b))$p='Shared reel';elseif(preg_match('/^\[\[gcall:(v|a)/',$b,$mm))$p=($mm[1]==='v'?'📹':'📞').' Group call';else $p=$b;
  $who=((int)$g1['lsid']===$uid)?'You':(string)$g1['sname'];
  $g1['body']=$g1['body']===null?'Group created':($g1['sys']?$who.' '.$p:$who.': '.$p);
  $g1['id']=-(int)$g1['gid'];$g1['g']=1;$g1['username']='';$g1['sender_id']=0;$g1['d']=0;$g1['rd']=0;$g1['t']=(int)$g1['t'];$g1['unread']=(int)$g1['unread'];unset($g1['gid'],$g1['lsid'],$g1['sys'],$g1['sname']);}unset($g1);
 $rows=array_merge($rows,$gr);usort($rows,fn($x,$y)=>(int)$y['t']<=>(int)$x['t']);
 out($rows);
case 'messages': // chat is addressed by a random token, never by a user number
 $w=thread_peer((string)($_GET['t']??''));
 if(!$w)err('Chat not found',404);chat_require($w);
 $bf=(int)($_GET['before']??0);
 $p=q('SELECT id,name,username,avatar,(last_seen>NOW()-INTERVAL 40 SECOND) online FROM users WHERE id=?',[$w])->fetch();
 if(!$p)err('Chat not found',404);
 $pr=presence($w);$p['online']=$pr['online'];$p['ago']=$pr['ago'];$p['locked']=(int)chat_locked($uid,$w);
 $options=q('SELECT muted,auto_clear,clear_from FROM mv_chat_prefs WHERE user_id=? AND peer_id=?',[$uid,$w])->fetch();
 $p['muted']=(int)($options['muted']??0);$p['auto_clear']=(int)($options['auto_clear']??0);$p['clear_from']=(int)($options['clear_from']??0);
 if(!$bf&&!q('SELECT 1 FROM chat_req WHERE sender=? AND target=? AND state=0',[$w,$uid])->fetch())q('UPDATE messages SET read_at=NOW() WHERE sender_id=? AND receiver_id=? AND read_at IS NULL',[$w,$uid]);
 $r=q('SELECT '.mv_message_fields($uid).' WHERE ((m.sender_id=? AND m.receiver_id=?) OR (m.sender_id=? AND m.receiver_id=?)) AND NOT (m.sender_id=? AND m.hid_s=1) AND NOT (m.receiver_id=? AND m.hid_r=1)'.($bf?' AND m.id<'.$bf:'').' ORDER BY m.id DESC LIMIT 41',[$uid,$w,$w,$uid,$uid,$uid])->fetchAll();
 $more=count($r)>40;$r=array_reverse(array_slice($r,0,40));
 $x=rx_for(array_column($r,'id'));foreach($r as &$q1)$q1['rx']=$x[$q1['id']]??[];unset($q1);
 if($bf)out(['msgs'=>$r,'more'=>$more]);
 out(['peer'=>$p,'msgs'=>$r,'more'=>$more,'seen'=>seen($w),'seen_t'=>seen_t($w),'now'=>time(),'can'=>msg_gate($w),'unread'=>unread(),'scheduler'=>mv_sched_enabled()&&!chat_locked($uid,$w)]);
case 'send':
 if(!$post)err('POST required',405);
 rl('s:'.$uid,40,10);
 $w=p_comment_id($in['to']??null);$raw=$in['body']??null;
 if(!is_string($raw))err('Invalid message');$b=trim($raw);
 if($b===''||mb_strlen($b)>2000)err('Message must be 1-2000 characters');mv_media_reference_guard($b);
 if($w===$uid)err('Invalid user');
 $reply=p_comment_id($in['reply_to']??0,true);$attempt=array_key_exists('attempt',$in)?mv_direct_attempt($in['attempt']):null;
 $result=mv_direct_text_write($uid,$w,$b,$reply,$attempt,function()use($w,$b,$reply,$uid){
  if(strpos($b,'[[post:')===0){if(!p_enabled()||!preg_match('/^\[\[post:([A-Za-z0-9]{11})\]\]$/D',$b,$postMatch))err('Post unavailable',404);p_available($postMatch[1],$uid);}
  if(strpos($b,'[[reel:')===0){if(!preg_match('/^\[\[reel:([A-Za-z0-9]{11})\]\]$/D',$b,$reelMatch))err('Reel unavailable',404);p_reel_link_row($reelMatch[1],$uid);}
  if(!may_send($w,$why))err($why,403);
  return rtv($w,$reply);
 });
 $id=$result['id'];if(!$result['new'])out(['id'=>$id]);
 try{q('DELETE FROM typing WHERE user_id=?',[$uid]);}catch(Throwable $e){}
 if(msg_gate($w)==='wait'){finish(['id'=>$id]);set_time_limit(20);try{chat_push($w,$uid);}catch(Throwable $e){}exit;}
 done($w,['id'=>$id]);
case 'sync':
 $s=(int)($_GET['since']??0);$o=(int)($_GET['open']??0);$expired=(!empty($_GET['private'])||($o&&chat_locked($uid,$o)))&&!chat_granted();if($expired)$o=0;
 if(empty($_GET['bg']))touch_seen();
 if($o&&empty($_GET['bg'])&&!q('SELECT 1 FROM chat_req WHERE sender=? AND target=? AND state=0',[$o,$uid])->fetch())q('UPDATE messages SET read_at=NOW() WHERE sender_id=? AND receiver_id=? AND read_at IS NULL',[$o,$uid]);
 $r=['msgs'=>q('SELECT '.mv_message_fields($uid).' WHERE m.receiver_id=? AND m.id>? AND m.hid_r=0 AND (NOT EXISTS(SELECT 1 FROM mv_chat_prefs cp WHERE cp.user_id=m.receiver_id AND cp.peer_id=m.sender_id AND cp.locked=1) OR m.sender_id=?) ORDER BY m.id LIMIT 100',[$uid,$s,$o])->fetchAll(),'unread'=>unread()];
 try{$r['typers']=q('SELECT user_id FROM typing t WHERE to_id=? AND t.t>UNIX_TIMESTAMP()-6 AND NOT EXISTS(SELECT 1 FROM mv_chat_prefs cp WHERE cp.user_id=t.to_id AND cp.peer_id=t.user_id AND cp.locked=1) LIMIT 100',[$uid])->fetchAll(PDO::FETCH_COLUMN);}catch(Throwable $e){$r['typers']=[];}
 // Only fresh, unread messages from visible, accepted, non-archived conversations
 // may appear in the foreground banner. Keep locked chat content out of the payload.
 $r['banners']=[];
 if(empty($_GET['bg'])&&$r['msgs']){
  $ids=array_map('intval',array_column($r['msgs'],'id'));$idList=implode(',',$ids);
  $r['banners']=q('SELECT m.id mid,m.sender_id id,u.username,u.name,u.avatar,m.body FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.id IN('.$idList.') AND m.receiver_id=? AND m.sender_id<>? AND m.deleted=0 AND m.hid_r=0 AND m.read_at IS NULL AND m.created_at>=NOW()-INTERVAL 45 SECOND AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=m.sender_id AND b.blocked=m.receiver_id) OR (b.blocked=m.sender_id AND b.blocker=m.receiver_id)) AND NOT EXISTS(SELECT 1 FROM chat_req c WHERE c.sender=m.sender_id AND c.target=m.receiver_id AND c.state IN(0,2)) AND NOT EXISTS(SELECT 1 FROM mv_chat_prefs c WHERE c.user_id=m.receiver_id AND c.peer_id=m.sender_id AND (c.locked=1 OR c.archived=1 OR c.muted=1)) ORDER BY m.id DESC LIMIT 5',[$uid,$o])->fetchAll();
 }
 $r['receipts']=q('SELECT receiver_id peer,MAX(id) seen_id,UNIX_TIMESTAMP(MAX(read_at)) seen_t FROM messages WHERE sender_id=? AND read_at>NOW()-INTERVAL 2 MINUTE AND NOT EXISTS(SELECT 1 FROM mv_chat_prefs cp WHERE cp.user_id=messages.sender_id AND cp.peer_id=messages.receiver_id AND cp.locked=1) GROUP BY receiver_id LIMIT 100',[$uid])->fetchAll();$r['locked_expired']=(int)$expired;$r['call']=cur_call();if($r['call']&&chat_locked($uid,(int)$r['call']['fr'])&&!chat_granted())$r['call']=null;$r['gcall']=gcall_incoming();$r['nu']=nunread();$r['mr']=mreq_count();
 if($r['msgs'])lz('ALTER TABLE messages ADD COLUMN delivered_at DATETIME NULL',fn()=>q('UPDATE messages SET delivered_at=NOW() WHERE receiver_id=? AND delivered_at IS NULL',[$uid]));
 if($autoCleared)$r['auto_cleared']=true;
 if($o){if(mv_sched_ready()&&!chat_locked($uid,$o)){$r['scheduled_sent']=q('SELECT '.mv_message_fields($uid).' JOIN mv_chat_schedule z ON z.message_id=m.id WHERE z.sender_id=? AND z.peer_id=? AND z.state="sent" AND z.updated>UNIX_TIMESTAMP()-86400 AND m.hid_s=0 AND m.id>? ORDER BY m.id DESC LIMIT 50',[$uid,$o,max(0,(int)($_GET['lo']??0)-1)])->fetchAll();} $r['seen']=seen($o);$r['seen_t']=seen_t($o);
  $ch=q('SELECT id,deleted d FROM messages WHERE ((sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?)) AND id>=? AND upd>0 AND upd>=? LIMIT 100',[$uid,$o,$o,$uid,(int)($_GET['lo']??0),(int)($_GET['u']??0)])->fetchAll();
  $x=rx_for(array_column($ch,'id'));foreach($ch as &$c1)$c1['rx']=$x[$c1['id']]??[];unset($c1);$r['chg']=$ch;$r['now']=time();$pr=presence($o);$r['online']=$pr['online'];$r['ago']=$pr['ago'];try{$r['typing']=(bool)q('SELECT 1 FROM typing WHERE user_id=? AND to_id=? AND t>UNIX_TIMESTAMP()-6',[$o,$uid])->fetch();}catch(Throwable $e){$r['typing']=false;}}
 out($r);
case 'typing':
 $w=(int)($in['to']??0);if(chat_locked($uid,$w)&&!chat_granted())out(['ok'=>1]);
 if(isset($in['active'])&&!$in['active']){try{q('DELETE FROM typing WHERE user_id=? AND to_id=?',[$uid,$w]);}catch(Throwable $e){}out(['ok'=>1]);}
 if($w===$uid||$w<=0||!q('SELECT 1 FROM users WHERE id=?',[$w])->fetch()||msg_gate($w)!=='ok')out(['ok'=>1]);
 rl('ty:'.$uid,20,10);
 try{q('REPLACE INTO typing VALUES(?,?,UNIX_TIMESTAMP())',[$uid,$w]);}
 catch(Throwable $e){q('CREATE TABLE IF NOT EXISTS typing(user_id INT UNSIGNED PRIMARY KEY,to_id INT UNSIGNED NOT NULL,t INT UNSIGNED NOT NULL) ENGINE=InnoDB');q('REPLACE INTO typing VALUES(?,?,UNIX_TIMESTAMP())',[$uid,$w]);}
 out(['ok'=>1]);
case 'vapid':out(['key'=>vapid()['pub']]);
case 'push_sub':
 $e=(string)($in['endpoint']??'');
 if(!preg_match('#^https://([a-z0-9-]+\.)*(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)/#',$e)||strlen($e)>1000)err('Unsupported push service');
 lz(SUBS,fn()=>q('REPLACE INTO push_subs VALUES(?,?,?)',[hash('sha256',$e),$uid,$e]));out(['ok'=>1]);
case 'push_unsub':
 try{q('DELETE FROM push_subs WHERE h=? AND user_id=?',[hash('sha256',(string)($in['endpoint']??'')),$uid]);}catch(Throwable $e){}
 out(['ok'=>1]);
case 'push_test':out(['result'=>push_to($uid)]);
case 'notif':
 try{q('UPDATE messages SET delivered_at=NOW() WHERE receiver_id=? AND delivered_at IS NULL',[$uid]);}catch(Throwable $e){}
 $cl=q('SELECT c.caller id,u.name,u.username,c.offer FROM calls c JOIN users u ON u.id=c.caller WHERE c.callee=? AND c.state="ring" AND c.t0>UNIX_TIMESTAMP()-45 AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=c.caller AND b.blocked=c.callee) OR (b.blocker=c.callee AND b.blocked=c.caller)) AND NOT EXISTS(SELECT 1 FROM mv_chat_prefs cp WHERE cp.user_id=c.callee AND cp.peer_id=c.caller AND cp.archived=1) ORDER BY c.id DESC LIMIT 1',[$uid])->fetch();
 if($cl&&chat_locked($uid,(int)$cl['id']))out(['n'=>1,'name'=>'Mayuric','body'=>'Incoming call','private'=>1,'h'=>'#/home']);
 if($cl)out(['n'=>1,'id'=>$cl['id'],'name'=>$cl['name'],'body'=>(strpos((string)$cl['offer'],'m=video')!==false?'Incoming video call':'Incoming voice call'),'call'=>1,'h'=>'#/dm/'.$cl['username']]);
 $r=q('SELECT m.id mid,UNIX_TIMESTAMP(m.created_at) t,m.sender_id id,u.name,u.username,u.avatar,m.body,(SELECT COUNT(*) FROM messages z WHERE z.receiver_id=? AND z.read_at IS NULL AND z.hid_r=0 AND z.deleted=0 AND NOT EXISTS(SELECT 1 FROM mv_chat_prefs ap WHERE ap.user_id=z.receiver_id AND ap.peer_id=z.sender_id AND ap.archived=1)) n FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.receiver_id=? AND m.read_at IS NULL AND m.hid_r=0 AND m.deleted=0 AND m.sender_id NOT IN(SELECT sender FROM chat_req WHERE target=m.receiver_id AND state IN(0,2)) AND NOT EXISTS(SELECT 1 FROM mv_chat_prefs cp WHERE cp.user_id=m.receiver_id AND cp.peer_id=m.sender_id AND (cp.archived=1 OR cp.muted=1)) ORDER BY m.id DESC LIMIT 1',[$uid,$uid])->fetch();

 // Prioritize critical notices independently of social quiet/mute preferences.
 $critical=q('SELECT type,actor FROM notifs WHERE user_id=? AND actor=0 AND read_at IS NULL AND type IN('.mv_system_types_sql(true).') AND created>=UNIX_TIMESTAMP()-86400 ORDER BY created DESC,id DESC LIMIT 1',[$uid])->fetch();
 if(!$r&&$critical&&($template=mv_system_notification($critical)))out(['n'=>1,'name'=>'Mayuric','body'=>'You have an important account update. Open Mayuric to review.','h'=>$template['route'],'tag'=>'system-critical','private'=>1]);
 if($r)$r['h']='#/dm/'.$r['username'];
 if($r&&preg_match('/^\[\[post:([A-Za-z0-9]{11})\]\]$/D',$r['body'],$pm)){$r['body']='sent you a post';$r['post_thumb']=mv_push_post_thumb($pm[1],$uid);}
 if($r&&preg_match('/^\[\[reel:[A-Za-z0-9]{11}\]\]$/D',$r['body']))$r['body']='sent you a reel';
 if($r&&strpos($r['body'],'[[gif:')===0)$r['body']='GIF';
 if($r&&strpos($r['body'],'[[voice:')===0)$r['body']='🎙 Voice message';
 if($r)$r['body']=preg_match('/^\[\[img:/',$r['body'])?'📷 Photo':(preg_match('/^\[\[fx:/',$r['body'])?'✨ Sent you a surprise':mb_substr($r['body'],0,120));
 if(!$r){$gm=q('SELECT g.gk,g.name,m.body,s.name sname,s.avatar savatar FROM gmsgs m JOIN cgroups g ON g.id=m.group_id JOIN gmembers b ON b.group_id=m.group_id AND b.user_id=? LEFT JOIN users s ON s.id=m.sender_id WHERE m.id>b.last_read AND m.sender_id<>? AND m.sys=0 AND m.deleted=0 ORDER BY m.id DESC LIMIT 1',[$uid,$uid])->fetch();
  if($gm){if(preg_match('/^\[\[reel:[A-Za-z0-9]{11}\]\]$/D',$gm['body']))$gm['body']='Shared reel';if(preg_match('/^\[\[post:([A-Za-z0-9]{11})\]\]$/D',$gm['body'],$pm))out(['n'=>1,'id'=>0,'h'=>'#/g/'.$gm['gk'],'name'=>$gm['sname']?:$gm['name'],'avatar'=>$gm['savatar'],'body'=>'sent you a post in '.$gm['name'],'post_thumb'=>mv_push_post_thumb($pm[1],$uid),'tag'=>'group-'.$gm['gk']]);out(['n'=>1,'id'=>0,'h'=>'#/g/'.$gm['gk'],'name'=>$gm['name'],'body'=>$gm['sname'].': '.(preg_match('/^\[\[img:/',$gm['body'])?'📷 Photo':mb_substr($gm['body'],0,100))]);}}
 {$n=q('SELECT n.type,n.data,n.actor,n.created t,u.name,u.avatar FROM notifs n LEFT JOIN users u ON u.id=n.actor WHERE n.user_id=? AND n.read_at IS NULL AND NOT (n.type IN("mreq","maccept") AND EXISTS(SELECT 1 FROM mv_chat_prefs cp WHERE cp.user_id=n.user_id AND cp.peer_id=n.actor AND cp.archived=1))'.legacy_notif_where($uid).p_notif_where($uid).' ORDER BY n.created DESC,n.id DESC LIMIT 1',[$uid])->fetch();
  if($n&&(!$r||(int)$n['t']>=(int)$r['t'])){if(($system=mv_system_notification($n))!==null)out(['n'=>1,'name'=>'Mayuric','body'=>'You have a new account update. Open Mayuric to review.','h'=>$system['route'],'tag'=>'system-update','private'=>1]);if(in_array($n['type'],['plike','pcomment','preply','pmention','pcmention','pquote','pcollab','prview100','prview1000'],true)){
    $parts=explode('/',(string)$n['data'],2);$pk=$parts[0];$comment=in_array($n['type'],['pcomment','preply','pcmention'],true)&&isset($parts[1])&&preg_match('/^[1-9][0-9]{0,18}$/D',$parts[1])?'/'.$parts[1]:'';
    $isReel=isset(mv_notif_reel_keys([$pk],$uid)[$pk]);$body=['plike'=>$isReel?'liked your Reel':'liked your post','pcomment'=>$isReel?'commented on your Reel':'commented on your post','preply'=>'replied to your comment','pmention'=>$isReel?'mentioned you in a Reel':'mentioned you in a post','pcmention'=>'mentioned you in a comment','pquote'=>$isReel?'created a response Reel':'quoted your post','pcollab'=>'invited you to collaborate','prview100'=>'Your Reel reached 100 views!','prview1000'=>'Your Reel reached 1,000 views!'][$n['type']];
    out(['n'=>1,'name'=>$n['name']?:'Mayuric','avatar'=>$n['avatar'],'body'=>$body,'post_thumb'=>($isReel||$n['type']==='plike')?mv_push_post_thumb($pk,$uid):null,'h'=>($isReel?'#/reels/':'#/p/').$pk.$comment,'tag'=>'post-'.$n['type'].'-'.str_replace('/','-',$n['data'])]);
   }if(in_array($n['type'],['mreq','maccept'],true)&&chat_locked($uid,(int)$n['actor']))out(['n'=>1,'name'=>'Mayuric','body'=>'New message','private'=>1,'h'=>'#/home','tag'=>'private']);$tx=['follow'=>'joined your squad','freq'=>'wants to join your squad','faccept'=>'accepted your squad request','mreq'=>'sent you a message request','maccept'=>'accepted your message request','smention'=>'mentioned you in their story','ginv'=>'invited you to join a group','welcome'=>'Welcome to Mayuric! 👋','login_new'=>'New sign-in to your account. Review your account security.','pw_chg'=>'Your Mayuric password was changed.'][$n['type']]??($n['type']==='milestone'?'🎉 Your squad just hit '.$n['data'].' people!':'New notification');
   out(['n'=>1,'id'=>0,'h'=>'#/alerts','name'=>$n['name']?:'Mayuric','body'=>$tx]);}}
 if($r&&chat_locked($uid,(int)$r['id']))out(['n'=>1,'name'=>'Mayuric','body'=>'New message','private'=>1,'h'=>'#/home','tag'=>'private']);if($r)$r['tag']='chat-'.$r['id'];out($r?:['n'=>0]);
case 'away':q('UPDATE users SET last_seen=NOW()-INTERVAL 2 MINUTE WHERE id=?',[$uid]);out(['ok'=>1]);
case 'voice_upload':
 if(!$post)err('POST required',405);rl('voice:'.$uid,12,60);
 $w=(int)($_POST['to']??0);$f=$_FILES['voice']??null;$sec=max(1,min(120,(int)($_POST['duration']??1)));
 if($w===$uid||!q('SELECT 1 FROM users WHERE id=?',[$w])->fetch())err('Invalid user');
 $mt=mv_upload_check($f,6000000);$formats=['audio/webm'=>'webm','video/webm'=>'webm','audio/mp4'=>'m4a','video/mp4'=>'m4a','audio/x-m4a'=>'m4a','audio/ogg'=>'ogg','application/ogg'=>'ogg'];
 if(!isset($formats[$mt]))err('Unsupported recording format');
 if(!may_send($w,$why))err($why,403);
 $dir=mv_voice_dir(true);
 $n=bin2hex(random_bytes(16)).'.'.$formats[$mt];if(!move_uploaded_file($f['tmp_name'],$dir.'/'.$n))err('Could not save recording',500);
 $body="[[voice:$n:$sec]]";try{q('INSERT INTO messages(sender_id,receiver_id,body) VALUES(?,?,?)',[$uid,$w,$body]);$id=(int)$db->lastInsertId();}catch(Throwable $e){@unlink($dir.'/'.$n);throw $e;}
 try{q('DELETE FROM typing WHERE user_id=?',[$uid]);}catch(Throwable $e){}
 finish(['id'=>$id,'body'=>$body]);set_time_limit(20);try{chat_push($w,$uid);}catch(Throwable $e){}exit;
case 'voice_get':
 if($post)err('GET required',405);rl('chatmedia:'.$uid,360,60);$n=is_string($_GET['f']??null)?$_GET['f']:'';if(!preg_match('/^[a-f0-9]{32}\\.(webm|m4a|ogg)$/D',$n))err('Not found',404);
 if(!chat_media_access('[[voice:'.$n.':%'))err('Not found',404);
 $dir=mv_voice_dir();$path=$dir.'/'.$n;
 mv_stream_media($path,['webm'=>'audio/webm','m4a'=>'audio/mp4','ogg'=>'audio/ogg'][pathinfo($n,PATHINFO_EXTENSION)]);
case 'upload':
 if(!$post)err('POST required',405);
 rl('u:'.$uid,20,60);
 $w=(int)($_POST['to']??0);$f=$_FILES['photo']??null;
 if($w===$uid||!q('SELECT 1 FROM users WHERE id=?',[$w])->fetch())err('Invalid user');
 $album=$_POST['album']??null;
 if($album!==null&&(!is_string($album)||!preg_match('/^[a-f0-9]{32}$/D',$album)))err('Invalid photo group');
 $im=mv_decode_image($f,8000000);
 $iw=imagesx($im);$ih=imagesy($im);$k=min(1,1280/max($iw,$ih));$nw=max(1,(int)round($iw*$k));$nh=max(1,(int)round($ih*$k));
 $o=imagecreatetruecolor($nw,$nh);imagefill($o,0,0,imagecolorallocate($o,255,255,255));imagecopyresampled($o,$im,0,0,0,0,$nw,$nh,$iw,$ih);
 @mkdir(__DIR__.'/uploads/chat',0755,true);
 $n=bin2hex(random_bytes(10)).'.jpg';if(!imagejpeg($o,__DIR__.'/uploads/chat/'.$n,82))err('Could not save photo',500);
 $body="[[img:$n:{$nw}x{$nh}]]";
 $stored=false;register_shutdown_function(function()use($n,&$stored){if(!$stored)@unlink(__DIR__.'/uploads/chat/'.$n);});
 if(!may_send($w,$why))err($why,403);
 q('INSERT INTO messages(sender_id,receiver_id,body,reply_to,photo_album) VALUES(?,?,?,?,?)',[$uid,$w,$body,rtv($w,$_POST['reply_to']??0),$album]);$stored=true;
 $id=(int)$db->lastInsertId();
 try{q('DELETE FROM typing WHERE user_id=?',[$uid]);}catch(Throwable $e){}
 done($w,['id'=>$id,'body'=>$body]);
case 'img':
 if($post)err('GET required',405);rl('chatmedia:'.$uid,360,60);$n=$_GET['f']??null;
 if(!is_string($n)||!preg_match('/^[a-f0-9]{20}\.jpg$/D',$n)||!(chat_media_access('[[img:'.$n.':%','[[img:'.$n.']]')||mv_group_media_allowed($n,$uid)))err('Not found',404);
 mv_stream_media(__DIR__.'/uploads/chat/'.$n,'image/jpeg');
case 'react':
 $mid=(int)($in['id']??0);chat_message_access($mid);$e=(string)($in['emoji']??'');
 if(!in_array($e,EMOJI,true))err('Bad reaction');
 if(!q('SELECT 1 FROM messages WHERE id=? AND deleted=0 AND (sender_id=? OR receiver_id=?)',[$mid,$uid,$uid])->fetch())err('Message not found');
 $c=q('SELECT emoji FROM reactions WHERE msg_id=? AND user_id=?',[$mid,$uid])->fetchColumn();
 if($c===$e)q('DELETE FROM reactions WHERE msg_id=? AND user_id=?',[$mid,$uid]);else q('REPLACE INTO reactions VALUES(?,?,?)',[$mid,$uid,$e]);
 q('UPDATE messages SET upd=UNIX_TIMESTAMP() WHERE id=?',[$mid]);out(['ok'=>1]);
case 'unsend':
 chat_message_access((int)($in['id']??0));q('UPDATE messages SET deleted=1,upd=UNIX_TIMESTAMP() WHERE id=? AND sender_id=?',[(int)($in['id']??0),$uid]);out(['ok'=>1]);
case 'hide':
 $mid=(int)($in['id']??0);chat_message_access($mid);
 q('UPDATE messages SET hid_s=1 WHERE id=? AND sender_id=?',[$mid,$uid]);q('UPDATE messages SET hid_r=1 WHERE id=? AND receiver_id=?',[$mid,$uid]);out(['ok'=>1]);
case 'forward':
 if(!$post)err('POST required',405);
 chat_message_access((int)($in['id']??0));$m=q('SELECT body FROM messages WHERE id=? AND deleted=0 AND (sender_id=? OR receiver_id=?) AND NOT(sender_id=? AND hid_s=1) AND NOT(receiver_id=? AND hid_r=1)',[(int)($in['id']??0),$uid,$uid,$uid,$uid])->fetch();
 if(!$m)err('Message not found');
 if(strpos($m['body'],'[[img:')===0&&!preg_match('/^\[\[img:([a-f0-9]{20}\.jpg)(?::\d+x\d+)?\]\]$/D',$m['body']))err('Invalid media reference',404);
 if(strpos($m['body'],'[[voice:')===0&&!preg_match('/^\[\[voice:([a-f0-9]{32}\.(?:webm|m4a|ogg)):\d{1,3}\]\]$/D',$m['body']))err('Invalid media reference',404);
 if(strpos($m['body'],'[[img:')===0&&preg_match('/^\[\[img:([a-f0-9]{20}\.jpg)/',$m['body'],$mm)&&!chat_media_access('[[img:'.$mm[1].':%','[[img:'.$mm[1].']]'))err('Not found',404);
 if(strpos($m['body'],'[[voice:')===0&&preg_match('/^\[\[voice:([a-f0-9]{32}\.(?:webm|m4a|ogg)):/',$m['body'],$mm)&&!chat_media_access('[[voice:'.$mm[1].':%'))err('Not found',404);
 $go=[];
 foreach(array_slice(array_unique(array_map('intval',(array)($in['to']??[]))),0,5) as $w){
  if($w===$uid||!q('SELECT 1 FROM users WHERE id=?',[$w])->fetch()||!may_send($w,$why))continue;
  q('INSERT INTO messages(sender_id,receiver_id,body,fwd) VALUES(?,?,?,1)',[$uid,$w,$m['body']]);
  if(!chat_archived($w,$uid)&&(chat_locked($w,$uid)||!q('SELECT 1 FROM users WHERE id=? AND last_seen>NOW()-INTERVAL 12 SECOND',[$w])->fetch()))$go[]=$w;
 }
 finish(['ok'=>1]);set_time_limit(25);foreach($go as $w){try{chat_push($w,$uid);}catch(Throwable $e){}}exit;
case 'ice':
 $s=[['urls'=>['stun:stun.l.google.com:19302','stun:stun1.l.google.com:19302']]];
 $s[]=defined('TURN_URL')?['urls'=>TURN_URL,'username'=>TURN_USER,'credential'=>TURN_PASS]:['urls'=>['turn:openrelay.metered.ca:80','turn:openrelay.metered.ca:443','turns:openrelay.metered.ca:443?transport=tcp'],'username'=>'openrelayproject','credential'=>'openrelayproject'];
 out(['ice'=>$s]);
case 'call_start':
 $w=(int)($in['to']??0);chat_require($w);call_sweep();
 if($w===$uid||!q('SELECT 1 FROM users WHERE id=?',[$w])->fetch())err('Invalid user');
 if(q('SELECT 1 FROM calls WHERE state IN("ring","live") AND (caller IN(?,?) OR callee IN(?,?)) LIMIT 1',[$uid,$w,$uid,$w])->fetch())err('Line is busy. Try again in a moment.',409);
 if(msg_gate($w)!=='ok')err("You can't call this account right now",403);
 q('INSERT INTO calls(caller,callee,offer,t0,hb) VALUES(?,?,?,UNIX_TIMESTAMP(),UNIX_TIMESTAMP())',[$uid,$w,(string)($in['offer']??'')]);
 done($w,['id'=>(int)$db->lastInsertId()]);
case 'call_answer':
 $c=q('SELECT caller FROM calls WHERE id=? AND callee=?',[(int)($in['id']??0),$uid])->fetchColumn();if($c&&!live_call_allowed((int)$c))err('Call unavailable',403);
 if(!q('UPDATE calls SET state="live",answer=?,t2=UNIX_TIMESTAMP(),hb=UNIX_TIMESTAMP() WHERE id=? AND callee=? AND state="ring"',[(string)($in['answer']??''),(int)($in['id']??0),$uid])->rowCount())err('Call is no longer available');
 out(['ok'=>1]);
case 'call_ice':
 $c=q('SELECT id,caller,callee FROM calls WHERE id=? AND state IN("ring","live") AND (caller=? OR callee=?)',[(int)($in['id']??0),$uid,$uid])->fetch();if($c&&!live_call_allowed($c['caller']==$uid?$c['callee']:$c['caller']))err('Call unavailable',403);$cd=(string)($in['cand']??'');
 if($c&&strlen($cd)<2000)q('INSERT INTO call_ice(call_id,from_u,cand) VALUES(?,?,?)',[$c['id'],$uid,$cd]);
 out(['ok'=>1]);
case 'call_poll':
 $id=(int)($_GET['id']??0);
 $c=q('SELECT * FROM calls WHERE id=? AND (caller=? OR callee=?)',[$id,$uid,$uid])->fetch();
 if(!$c)out(['state'=>'ended','cand'=>[]]);if(!live_call_allowed($c['caller']==$uid?$c['callee']:$c['caller']))out(['state'=>'ended','cand'=>[]]);
 if(mt_rand(1,6)===1)call_sweep();
 q('UPDATE calls SET hb=UNIX_TIMESTAMP() WHERE id=? AND state IN("ring","live")',[$id]);
 $c=q('SELECT * FROM calls WHERE id=?',[$id])->fetch();$mc=$c['caller']==$uid;
 out(['state'=>$c['state'],'answer'=>$mc?$c['answer']:null,'hold'=>(int)($mc?$c['hold_e']:$c['hold_c']),'cand'=>q('SELECT id,cand c FROM call_ice WHERE call_id=? AND from_u<>? AND id>? ORDER BY id LIMIT 60',[$id,$uid,(int)($_GET['ci']??0)])->fetchAll()]);
case 'call_hold':
 $h=((int)($in['hold']??0))&3;$id=(int)($in['id']??0);
 q('UPDATE calls SET hold_c=? WHERE id=? AND caller=?',[$h,$id,$uid]);q('UPDATE calls SET hold_e=? WHERE id=? AND callee=?',[$h,$id,$uid]);out(['ok'=>1]);
case 'call_end':
 $c=q('SELECT * FROM calls WHERE id=? AND (caller=? OR callee=?)',[(int)($in['id']??0),$uid,$uid])->fetch();
 if($c)call_close($c,$c['state']==='live'?'ended':($c['callee']==$uid?'declined':'missed'));
 out(['ok'=>1]);
case 'profile_save':
 if(!$post)err('POST required',405);
 if(!is_string($in['name']??null)||!is_string($in['bio']??''))err('Invalid profile fields');
 $nm=trim($in['name']);$bio=trim($in['bio']??'');
 if($nm===''||mb_strlen($nm)>40||mb_strlen($bio)>150)err('Name: 1-40 characters. Bio: up to 150 characters');
 q('UPDATE users SET name=?,bio=? WHERE id=?',[$nm,$bio,$uid]);out(['ok'=>1]);
case 'avatar':
 if(!$post)err('POST required',405);
 $f=$_FILES['avatar']??null;
 $im=mv_decode_image($f,3000000);
 $w=imagesx($im);$h=imagesy($im);$s=min($w,$h);$size=min(1024,$s);$o=imagecreatetruecolor($size,$size);
 imagefill($o,0,0,imagecolorallocate($o,255,255,255));
 imagecopyresampled($o,$im,0,0,($w-$s)>>1,($h-$s)>>1,$size,$size,$s,$s);
 $n='u'.$uid.'_'.bin2hex(random_bytes(8)).'.jpg';$path=__DIR__.'/uploads/'.$n;
 if(!imagejpeg($o,$path,92)){@unlink($path);err('Photo storage unavailable',503);}
 imagedestroy($im);imagedestroy($o);
 try{q('UPDATE users SET avatar=? WHERE id=?',[$n,$uid]);}catch(Throwable $e){@unlink($path);throw $e;}out(['avatar'=>$n]);
case 'password':
 if(!$post)err('POST required',405);
 rl('password:'.$uid,5,600);
 $token=mv_auth_change_password($uid,$in['old']??null,$in['new']??null,$_SESSION['device_hash']??null);
 mv_auth_bind($uid,$token);mv_auth_cookie('mv_chat_grant','',1,true);
 try{q('DELETE FROM mv_chat_grants WHERE user_id=?',[$uid]);}catch(Throwable $e){}
 out(['ok'=>1]);
default:err('Unknown action',404);
}

