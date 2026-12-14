<?php
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
$dsn=getenv('MV_TEST_DSN');if(getenv('MV_STAGING_CONFIRM')!=='YES'||!$dsn||!preg_match('/(?:^|;)dbname=mayuric_ci(?:;|$)/',$dsn))throw new RuntimeException('Use a disposable database named mayuric_ci');
$db=new PDO($dsn,getenv('MV_TEST_DB_USER')?:'root',getenv('MV_TEST_DB_PASS')?:'',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
function check($v,$label){if(!$v)throw new RuntimeException($label);echo "PASS $label\n";}
function err($m,$code=400){throw new RuntimeException($m,$code);}
function denies($fn,$status,$label){try{$fn();}catch(RuntimeException $e){check($e->getCode()===$status,$label);return;}throw new RuntimeException($label.' unexpectedly allowed');}
define('POST_MODERATOR_IDS',[3]);
define('MAYURIC_POSTS',true);require __DIR__.'/../posts.php';
define('MAYURIC_RATE_LIMIT',true);require __DIR__.'/../rate_limit.php';
define('MAYURIC_AUTH',true);require __DIR__.'/../auth_security.php';
define('MAYURIC_MEDIA',true);require __DIR__.'/../legacy_media.php';
define('MAYURIC_CHAT_PRIVACY',true);require __DIR__.'/../chat_privacy.php';

// CLI subprocess invokes the actual Posts dispatcher. No live auth or HTTP transport.
if(($argv[1]??'')==='--action'){
 $req=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR);
 $uid=(int)$req['uid'];$_GET=$req['query']??[];$_POST=[];
 if($dir=getenv('MV_CI_PRIVATE_DIR'))define('POST_PRIVATE_DIR',$dir);
 if(isset($req['range']))$_SERVER['HTTP_RANGE']=$req['range'];
 if($req['action']==='--rate'){try{out(['retry'=>mv_rate_take($req['body']['key'],3,60)]);}catch(Throwable $e){out(['error'=>$e->getMessage()],500);}}
 try{posts_action($req['action'],$req['body']??[],(bool)$req['post']);throw new RuntimeException('Handler returned without response');}
 catch(Throwable $e){if($db->inTransaction())$db->rollBack();$code=$e instanceof PDOException?500:(int)$e->getCode();if($code<400||$code>599)$code=500;echo json_encode(['status'=>$code,'data'=>['error'=>$e->getMessage()]],JSON_THROW_ON_ERROR);exit;}
}
function out($data,$status=200){echo json_encode(['status'=>$status,'data'=>$data],JSON_THROW_ON_ERROR);exit;}
function finish($data){echo json_encode(['status'=>200,'data'=>$data],JSON_THROW_ON_ERROR);}
function push_to($uid){/* No external notification delivery in disposable test. */}
function is_blocked($x,$y){return (bool)q('SELECT 1 FROM blocks WHERE (blocker=? AND blocked=?) OR (blocker=? AND blocked=?)',[$x,$y,$y,$x])->fetchColumn();}
function notify($to,$type,$actor,$data){q('DELETE FROM notifs WHERE user_id=? AND type=? AND actor=? AND data=?',[$to,$type,$actor,$data]);q('INSERT INTO notifs(user_id,type,actor,data,created) VALUES(?,?,?,?,UNIX_TIMESTAMP())',[$to,$type,$actor,$data]);}
function start_action($uid,$action,$body=null,$query=[],$range=null){
 $proc=proc_open([PHP_BINARY,__FILE__,'--action'],[['pipe','r'],['pipe','w'],['pipe','w']],$pipes);
 if(!is_resource($proc))throw new RuntimeException('Could not start handler subprocess');
 fwrite($pipes[0],json_encode(['uid'=>$uid,'action'=>$action,'body'=>$body??[],'query'=>$query,'post'=>$body!==null,'range'=>$range],JSON_THROW_ON_ERROR));fclose($pipes[0]);return [$proc,$pipes,$action];
}
function collect_action($task,$expected=200,$raw=false){[$proc,$pipes,$action]=$task;$output=stream_get_contents($pipes[1]);fclose($pipes[1]);$stderr=stream_get_contents($pipes[2]);fclose($pipes[2]);$exit=proc_close($proc);
 if($exit!==0||$stderr!=='')throw new RuntimeException("$action subprocess failed: ".$stderr);
 if($raw)return $output;
 $r=json_decode($output,true,512,JSON_THROW_ON_ERROR);
 if($r['status']!==$expected)throw new RuntimeException("$action expected $expected got ".$r['status'].' '.json_encode($r['data']));
 return $r['data'];
}
function action($uid,$action,$body=null,$query=[],$expected=200){return collect_action(start_action($uid,$action,$body,$query),$expected);}

check(p_search_term("  नमस्ते\t world  ")==='नमस्ते world','search normalizes whitespace and preserves Unicode');denies(fn()=>p_search_term(['bad']),400,'search rejects arrays');denies(fn()=>p_search_term(str_repeat('a',81)),400,'search rejects oversized term');
check(p_notif_type_bit('pcomment')===p_notif_type_bit('preply')&&p_notif_type_bit('pcmention')===4,'notification category mapping');
check(p_spam_text("  Hello\tWORLD  ")==='hello world'&&p_spam_text("नमस्ते   दोस्त")==="नमस्ते दोस्त",'spam normalization is case and whitespace aware');
$rateKey='ci:'.bin2hex(random_bytes(12));$rateJobs=[];
for($i=0;$i<8;$i++)$rateJobs[]=start_action(1,'--rate',['key'=>$rateKey]);
$rateResults=array_map(fn($job)=>collect_action($job)['retry'],$rateJobs);
check(count(array_filter($rateResults,fn($retry)=>$retry===0))===3,'parallel sliding-window limiter admits exactly three');
$bucket=hash('sha256','60:'.$rateKey);
check(count(json_decode(q('SELECT events FROM mv_rate_windows WHERE bucket=?',[$bucket])->fetchColumn(),true))===3,'rejected limiter calls do not grow bucket');
denies(fn()=>rl($rateKey,3,60),429,'actual rate limiter returns 429');
q('UPDATE mv_rate_windows SET events=?,expires=UNIX_TIMESTAMP()-1 WHERE bucket=?',[json_encode([time()-61]),$bucket]);
check(mv_rate_take($rateKey,3,60)===0,'expired window accepts first request');
q('UPDATE mv_rate_windows SET expires=UNIX_TIMESTAMP()-1 WHERE bucket=?',[$bucket]);mv_rate_prune();
check(!q('SELECT 1 FROM mv_rate_windows WHERE bucket=?',[$bucket])->fetchColumn(),'expired limiter buckets pruned');
q('CREATE TABLE IF NOT EXISTS settings(k VARCHAR(20) PRIMARY KEY,v TEXT NOT NULL) ENGINE=InnoDB');
q('CREATE TABLE IF NOT EXISTS users(id BIGINT UNSIGNED PRIMARY KEY,username VARCHAR(20),name VARCHAR(80),avatar VARCHAR(255),priv TINYINT NOT NULL DEFAULT 0,act TINYINT NOT NULL DEFAULT 1,pass VARCHAR(255) NOT NULL DEFAULT \'\') ENGINE=InnoDB');
q('CREATE TABLE IF NOT EXISTS follows(follower_id BIGINT UNSIGNED,followee_id BIGINT UNSIGNED,status TINYINT,PRIMARY KEY(follower_id,followee_id)) ENGINE=InnoDB');
q('CREATE TABLE IF NOT EXISTS blocks(blocker BIGINT UNSIGNED,blocked BIGINT UNSIGNED,PRIMARY KEY(blocker,blocked)) ENGINE=InnoDB');
q('CREATE TABLE IF NOT EXISTS notifs(id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,user_id BIGINT UNSIGNED,type VARCHAR(12),actor BIGINT UNSIGNED,data VARCHAR(40),created INT UNSIGNED,read_at INT UNSIGNED NULL) ENGINE=InnoDB');
posts_init();posts_init();check(!p_enabled(),'disabled by default');
q("UPDATE settings SET v='1' WHERE k='mv_posts_enabled'");check(p_enabled(),'migration and enable marker');
check((int)q("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name LIKE 'mv_post%'")->fetchColumn()>=36,'schema table count');
check(q("SELECT v FROM settings WHERE k='mv_posts_v11'")->fetchColumn()==='1','file queue migration v11');
check(q("SELECT v FROM settings WHERE k='mv_posts_v12'")->fetchColumn()==='1','publish receipt migration v12');
check(q("SELECT v FROM settings WHERE k='mv_posts_v18'")->fetchColumn()==='1','Reel metadata migration v18');check(!p_reel_meta_enabled(),'Reel metadata feature defaults off');
check(q("SELECT v FROM settings WHERE k='mv_posts_v19'")->fetchColumn()==='1','QoE migration v19');check(!p_reel_qoe_enabled(),'QoE defaults off');check(p_migration_ready()&&!p_reel_events_enabled()&&!p_reel_stats_enabled(),'V21 ready and event/stats collection defaults off');
$row=['quality'=>'low','network'=>'slow','plays'=>1,'first_frames'=>1,'ttff_ms'=>150,'stalls'=>1,'stall_ms'=>300,'frames'=>20,'dropped'=>2];
$rows=p_reel_qoe_rows([$row]);p_reel_qoe_store($rows);p_reel_qoe_store($rows);
$agg=q("SELECT plays,first_frames,ttff_ms,stalls,stall_ms,frames,dropped FROM mv_post_reel_qoe WHERE day_no=? AND quality='low' AND network='slow'",[intdiv(time(),86400)])->fetch();
check(array_map('intval',array_values($agg))===[2,2,300,2,600,40,4],'QoE aggregates atomically');
denies(fn()=>p_reel_qoe_rows([array_replace($row,['dropped'=>21])]),400,'QoE invalid frame counts denied');
denies(fn()=>p_reel_qoe_rows([$row,$row]),400,'QoE duplicate dimensions denied');
denies(fn()=>p_reel_qoe_rows([$row+['user_id'=>1]]),400,'QoE identifier field denied');
q('DELETE FROM mv_post_reel_qoe');
foreach([[1,'alice'],[2,'bob'],[3,'carol'],[4,'dan']] as $u)q('INSERT INTO users(id,username,name,avatar) VALUES(?,?,?,?)',[$u[0],$u[1],$u[1],'']);
q('INSERT INTO follows VALUES(2,1,1)');q('INSERT INTO blocks VALUES(1,4)');
$retries=0;
$retryResult=mv_db_transaction(function()use(&$retries){
 $retries++;q("INSERT INTO settings VALUES('retry_probe','1')");
 if($retries===1){$e=new PDOException('simulated rolled-back deadlock');$e->errorInfo=['40001',1213,'Deadlock'];throw $e;}
 return 42;
});
check($retries===2&&$retryResult===42&&(int)q("SELECT COUNT(*) FROM settings WHERE k='retry_probe'")->fetchColumn()===1,'contention retry rolls back first attempt and commits exactly once');
$tries=0;try{mv_db_transaction(function()use(&$tries){$tries++;q("INSERT INTO settings VALUES('no_retry_probe','1')");throw new RuntimeException('unrelated failure');});throw new LogicException('unexpected success');}catch(RuntimeException $e){check($e->getMessage()==='unrelated failure'&&$tries===1&&!q("SELECT 1 FROM settings WHERE k='no_retry_probe'")->fetchColumn(),'unrelated failure rolls back without replay');}
$tries=0;try{mv_db_transaction(function()use(&$tries){$tries++;$e=new PDOException('lock wait timeout');$e->errorInfo=['HY000',1205,'timeout'];throw $e;},2);throw new LogicException('unexpected success');}catch(PDOException $e){check($tries===2&&!$db->inTransaction(),'contention retry is bounded');}
mv_db_transaction(fn()=>mv_lock_accounts(2,1,2));check(true,'deterministic account lock accepts existing distinct actors');
denies(fn()=>mv_db_transaction(fn()=>mv_lock_accounts(999)),404,'deleted actor cannot enter locked write');
q('CREATE TABLE stories(id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,user_id BIGINT UNSIGNED,file VARCHAR(80),music VARCHAR(80),exp BIGINT UNSIGNED,audience TINYINT UNSIGNED NOT NULL DEFAULT 0,kind VARCHAR(4) NOT NULL DEFAULT "img",text VARCHAR(300) NOT NULL DEFAULT "",bg TINYINT NOT NULL DEFAULT 0,created BIGINT UNSIGNED NOT NULL DEFAULT 0,mt VARCHAR(64) NOT NULL DEFAULT "") ENGINE=InnoDB');
q('CREATE TABLE IF NOT EXISTS mv_story_highlights(id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,user_id BIGINT UNSIGNED NOT NULL,title VARCHAR(40) NOT NULL,cover BIGINT UNSIGNED NOT NULL,version CHAR(32) CHARACTER SET ascii NOT NULL,sort_pos TINYINT UNSIGNED NOT NULL DEFAULT 0,KEY owner_id(user_id,id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
q('CREATE TABLE IF NOT EXISTS mv_story_highlight_items(highlight_id BIGINT UNSIGNED NOT NULL,story_id BIGINT UNSIGNED NOT NULL,pos TINYINT UNSIGNED NOT NULL,PRIMARY KEY(highlight_id,story_id),UNIQUE KEY item_order(highlight_id,pos),KEY story_id(story_id),FOREIGN KEY(highlight_id) REFERENCES mv_story_highlights(id) ON DELETE CASCADE) ENGINE=InnoDB');
q('CREATE TABLE IF NOT EXISTS mv_story_highlight_covers(highlight_id BIGINT UNSIGNED PRIMARY KEY,jpeg MEDIUMBLOB NOT NULL,FOREIGN KEY(highlight_id) REFERENCES mv_story_highlights(id) ON DELETE CASCADE) ENGINE=InnoDB');
q('CREATE TABLE IF NOT EXISTS mv_story_publish_receipts(user_id BIGINT UNSIGNED NOT NULL,attempt VARCHAR(43) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,story_id BIGINT UNSIGNED NOT NULL,archive_status VARCHAR(8) CHARACTER SET ascii NOT NULL,created BIGINT UNSIGNED NOT NULL,PRIMARY KEY(user_id,attempt),KEY expiry(created)) ENGINE=InnoDB');
q('CREATE TABLE IF NOT EXISTS mv_story_uploads(id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,user_id BIGINT UNSIGNED NOT NULL,attempt VARCHAR(43) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,slot VARCHAR(5) CHARACTER SET ascii NOT NULL,kind VARCHAR(4) CHARACTER SET ascii NOT NULL,total INT UNSIGNED NOT NULL,digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,received INT UNSIGNED NOT NULL DEFAULT 0,expires BIGINT UNSIGNED NOT NULL,UNIQUE KEY owner_attempt(user_id,attempt,slot),KEY expires_idx(expires,id)) ENGINE=InnoDB');
q('CREATE TABLE IF NOT EXISTS mv_story_upload_chunks(upload_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,part INT UNSIGNED NOT NULL,digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,bytes MEDIUMBLOB NOT NULL,PRIMARY KEY(upload_id,part),FOREIGN KEY(upload_id) REFERENCES mv_story_uploads(id) ON DELETE CASCADE) ENGINE=InnoDB');
q("INSERT IGNORE INTO settings(k,v) VALUES('mv_story_up_lock','1')");
q('CREATE TABLE story_views(story_id INT UNSIGNED NOT NULL,user_id INT UNSIGNED NOT NULL,owner INT UNSIGNED NOT NULL,t INT UNSIGNED NOT NULL,liked TINYINT NOT NULL DEFAULT 0,PRIMARY KEY(story_id,user_id)) ENGINE=InnoDB');
q('CREATE TABLE IF NOT EXISTS mv_story_gc(name VARCHAR(48) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,next_try BIGINT UNSIGNED NOT NULL,KEY gc_due(next_try,name)) ENGINE=InnoDB');
q('CREATE TABLE story_mentions(story_id BIGINT UNSIGNED,user_id BIGINT UNSIGNED,PRIMARY KEY(story_id,user_id)) ENGINE=InnoDB');
q('CREATE TABLE story_close_friends(user_id INT UNSIGNED NOT NULL,peer_id INT UNSIGNED NOT NULL,PRIMARY KEY(user_id,peer_id),KEY(peer_id)) ENGINE=InnoDB');
q('CREATE TABLE mv_story_archive(story_id BIGINT UNSIGNED PRIMARY KEY,user_id BIGINT UNSIGNED NOT NULL,retain_until BIGINT UNSIGNED NOT NULL,KEY owner_retention(user_id,retain_until),KEY archive_expiry(retain_until)) ENGINE=InnoDB');
q('CREATE TABLE story_close_recipients(story_id INT UNSIGNED NOT NULL,user_id INT UNSIGNED NOT NULL,PRIMARY KEY(story_id,user_id),KEY(user_id)) ENGINE=InnoDB');
q('CREATE TABLE messages(id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,sender_id BIGINT UNSIGNED,receiver_id BIGINT UNSIGNED,body TEXT,reply_to BIGINT UNSIGNED NULL,client_key CHAR(43) CHARACTER SET ascii COLLATE ascii_bin NULL,client_digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,deleted TINYINT DEFAULT 0,hid_s TINYINT DEFAULT 0,hid_r TINYINT DEFAULT 0,UNIQUE KEY mv_direct_attempt(sender_id,client_key)) ENGINE=InnoDB');
q('CREATE TABLE gmsgs(id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,group_id BIGINT UNSIGNED,body TEXT,deleted TINYINT DEFAULT 0) ENGINE=InnoDB');
q('CREATE TABLE gmembers(group_id BIGINT UNSIGNED,user_id BIGINT UNSIGNED,PRIMARY KEY(group_id,user_id)) ENGINE=InnoDB');
chat_prefs_init();
// Direct retry fixtures must run only after messages and privacy tables exist.
$uid=1; // Match the authenticated sender for chat_require().
$directKey=time().':'.str_repeat('a',32);$freshCalls=0;$authorize=function()use(&$freshCalls){$freshCalls++;return null;};
$first=mv_direct_text_write(1,2,'retry fixture',0,$directKey,$authorize);$again=mv_direct_text_write(1,2,'retry fixture',0,$directKey,$authorize);
check($first['new']&&!$again['new']&&$first['id']===$again['id']&&$freshCalls===1,'text retry returns existing id without repeating authorization side effects');
denies(fn()=>mv_direct_text_write(1,2,'changed fixture',0,$directKey,$authorize),409,'different text cannot reuse attempt');
denies(fn()=>mv_direct_text_write(1,3,'retry fixture',0,$directKey,$authorize),409,'different recipient cannot reuse attempt');
denies(fn()=>mv_direct_text_write(1,2,'retry fixture',1,$directKey,$authorize),409,'different reply cannot reuse attempt');
$uid=2;$second=mv_direct_text_write(2,1,'retry fixture',0,$directKey,$authorize);check($second['new']&&$second['id']!==$first['id'],'attempt isolated by sender');
$uid=1;denies(fn()=>mv_direct_text_write(1,4,'blocked',0,$directKey,$authorize),403,'blocked recipient refused');
denies(fn()=>mv_direct_attempt((time()-90000).':'.str_repeat('b',32)),409,'expired retry cannot recreate message');
denies(fn()=>mv_direct_attempt(['bad']),400,'invalid retry type rejected');
q('INSERT INTO mv_chat_prefs(user_id,peer_id,locked) VALUES(1,2,1)');
denies(fn()=>mv_direct_text_write(1,2,'retry fixture',0,$directKey,$authorize),403,'locked conversation requires grant even for retry');
q('DELETE FROM mv_chat_prefs WHERE user_id=1 AND peer_id=2');
q('DELETE FROM messages WHERE client_key=?',[$directKey]);
$storyFile=str_repeat('a',32).'.jpg';$audioFile='a'.str_repeat('b',24).'.m4a';
q('INSERT INTO stories(user_id,file,music,exp) VALUES(1,?,?,UNIX_TIMESTAMP()+600)',[$storyFile,'u:'.$audioFile]);$storyId=$db->lastInsertId();
check(mv_story_media_allowed($storyFile,1)&&mv_story_media_allowed($storyFile,2)&&!mv_story_media_allowed($storyFile,3)&&!mv_story_media_allowed($storyFile,4),'story photo owner and accepted follower only');
check(mv_story_view_write(1,(int)$storyId)['ok']===1&&!q('SELECT 1 FROM story_views WHERE story_id=? AND user_id=1',[$storyId])->fetchColumn(),'owner view does not inflate counts');
denies(fn()=>mv_story_view_write(1,(int)$storyId,true),400,'own Story like denied');denies(fn()=>mv_story_view_write(4,(int)$storyId,true),404,'blocked Story interaction denied');
check(mv_story_view_write(2,(int)$storyId)['ok']===1&&mv_story_view_write(2,(int)$storyId,true)['liked']===1&&mv_story_view_write(2,(int)$storyId,true)['liked']===1,'desired state retry is idempotent');
check(mv_story_view_write(2,(int)$storyId,false)['liked']===0,'unlike preserves view');q('DELETE FROM story_views WHERE story_id=?',[$storyId]);
$trendIds=[];foreach([[1,2,600],[1,1,600],[1,0,600],[1,2,-1],[4,2,600]] as [$owner,$aud,$ttl]){q('INSERT INTO stories(user_id,kind,text,music,mt,created,exp,audience) VALUES(?,"txt","fixture","l:fixture.mp3","fixture",UNIX_TIMESTAMP(),UNIX_TIMESTAMP()+?,?)',[$owner,$ttl,$aud]);$trendIds[]=(int)$db->lastInsertId();}
$trend=mv_story_trending_music(1);check(count($trend)===1&&(int)$trend[0]['c']===1,'trending excludes close, legacy, expired and blocked stories');q('UPDATE users SET priv=1 WHERE id=1');check(!mv_story_trending_music(1),'trending excludes private accounts even for owner');q('UPDATE users SET priv=0 WHERE id=1');foreach($trendIds as $id)q('DELETE FROM stories WHERE id=?',[$id]);
q('INSERT INTO story_mentions VALUES(?,3),(?,4)',[$storyId,$storyId]);
check(mv_story_media_allowed($audioFile,3)&&!mv_story_media_allowed($audioFile,4),'story mention permits audio but cannot override block');
q('DELETE FROM story_mentions WHERE story_id=? AND user_id=3',[$storyId]);q('DELETE FROM follows WHERE follower_id=2 AND followee_id=1');
check(!mv_story_media_allowed($storyFile,2)&&!mv_story_media_allowed($audioFile,3),'story follow and mention revocation');
check(mv_story_active_state(1,$storyId)!==null&&!mv_story_active_state(4,$storyId),'active state owner allowed and blocked viewer denied');
q('UPDATE stories SET audience=1 WHERE id=?',[$storyId]);q('INSERT INTO story_close_friends VALUES(1,2)');
$cfToken=mv_story_cf_token(1,mv_story_cf_list(1));mv_story_cf_confirm(1,mv_story_cf_list(1),$cfToken);check($cfToken===mv_story_cf_token(1,[['id'=>'2']]),'Close Friends fingerprint canonical');denies(fn()=>mv_story_cf_confirm(1,[['id'=>2],['id'=>3]],$cfToken),409,'changed recipient set cannot reuse confirmation');denies(fn()=>mv_story_cf_confirm(2,[['id'=>2]],$cfToken),409,'confirmation is account-bound');denies(fn()=>mv_story_cf_confirm(1,[['id'=>2]],null),409,'missing confirmation denied');q('INSERT INTO story_close_recipients VALUES(?,2)',[$storyId]);q('INSERT IGNORE INTO story_mentions VALUES(?,3)',[$storyId]);check(mv_story_media_allowed($storyFile,2)&&!mv_story_media_allowed($storyFile,3),'close story snapshot and mention isolation');q('DELETE FROM story_close_friends WHERE user_id=1 AND peer_id=2');check(!mv_story_media_allowed($storyFile,2)&&!mv_story_active_state(2,$storyId),'close story list revocation also denies interaction state');q('DELETE FROM story_close_recipients WHERE story_id=?',[$storyId]);q('DELETE FROM story_mentions WHERE story_id=?',[$storyId]);
q('INSERT INTO follows VALUES(2,1,1)');q('UPDATE stories SET exp=UNIX_TIMESTAMP()-1 WHERE id=?',[$storyId]);
check(!mv_story_media_allowed($storyFile,1)&&!mv_story_media_allowed($audioFile,2),'expired story bytes denied even to owner');
q("INSERT INTO settings(k,v) VALUES('mv_story_archive','1') ON DUPLICATE KEY UPDATE v='1'");q('INSERT INTO mv_story_archive VALUES(?,1,UNIX_TIMESTAMP()+3600)',[$storyId]);check(mv_story_archive_media_allowed($storyFile,1)&&mv_story_archive_media_allowed($audioFile,1)&&!mv_story_archive_media_allowed($storyFile,2)&&!mv_story_media_allowed($storyFile,1),'archive only allows owner without reopening expired active story');q('UPDATE mv_story_archive SET retain_until=UNIX_TIMESTAMP()-1 WHERE story_id=?',[$storyId]);check(!mv_story_archive_media_allowed($storyFile,1),'retention expiry denies archive bytes');q('DELETE FROM mv_story_archive WHERE story_id=?',[$storyId]);q("UPDATE settings SET v='0' WHERE k='mv_story_archive'");
q('UPDATE stories SET exp=UNIX_TIMESTAMP()-1200 WHERE id=?',[$storyId]);
q('INSERT INTO mv_story_archive VALUES(?,1,UNIX_TIMESTAMP()+3600)',[$storyId]);
mv_story_delete_locked((int)$storyId,null);
check((bool)q('SELECT 1 FROM stories WHERE id=?',[$storyId])->fetchColumn()&&!(int)q('SELECT COUNT(*) FROM mv_story_gc')->fetchColumn(),'expiry preserves retained archive even when flag disabled');
mv_story_delete_locked((int)$storyId,2);
check((bool)q('SELECT 1 FROM stories WHERE id=?',[$storyId])->fetchColumn(),'non-owner cannot delete archived story');
mv_story_delete_locked((int)$storyId,1);
check(!mv_story_archive_media_allowed($storyFile,1)&&!mv_story_media_allowed($storyFile,1)&&!(bool)q('SELECT 1 FROM stories WHERE id=?',[$storyId])->fetchColumn()&&2===(int)q('SELECT COUNT(*) FROM mv_story_gc')->fetchColumn(),'owner delete revokes access and durably queues photo and audio');
check(!mv_story_gc_one($storyFile,fn($name)=>false)&&(int)q('SELECT next_try>UNIX_TIMESTAMP() FROM mv_story_gc WHERE name=?',[$storyFile])->fetchColumn()===1,'failed unlink is retained with retry delay');
q('UPDATE mv_story_gc SET next_try=UNIX_TIMESTAMP() WHERE name=?',[$storyFile]);
check(mv_story_gc_one($storyFile,fn($name)=>$name===$storyFile)&&!mv_story_gc_one($storyFile,fn($name)=>true),'successful retry removes receipt once');
q('INSERT INTO stories(user_id,file,music,exp) VALUES(1,NULL,?,UNIX_TIMESTAMP()+600)',['u:'.$audioFile]);$shared=(int)$db->lastInsertId();
check(mv_story_gc_one($audioFile,fn($name)=>throw new LogicException('referenced bytes must not be removed')),'shared legacy reference protects bytes');
mv_story_delete_locked($shared,1);
check(mv_story_gc_one($audioFile,fn($name)=>true)&&!(int)q('SELECT COUNT(*) FROM mv_story_gc')->fetchColumn(),'last reference deletion requeues cleanup');
$attempt=time().':'.str_repeat('a',32);check(mv_story_publish_attempt($attempt)===$attempt,'canonical story attempt');denies(fn()=>mv_story_publish_attempt(['bad']),400,'attempt rejects arrays');denies(fn()=>mv_story_publish_attempt(str_repeat('a',32)),400,'attempt requires timestamp');
denies(fn()=>mv_story_publish_new_attempt((time()-86401).':'.str_repeat('b',32)),409,'expired new attempt rejected');denies(fn()=>mv_story_publish_new_attempt((time()+301).':'.str_repeat('b',32)),409,'future new attempt rejected');
mv_db_transaction(function()use($attempt){mv_lock_accounts(1);mv_story_publish_record_locked(1,$attempt,123,'saved');});
check(mv_story_publish_receipt(1,$attempt)['id']==='123'&&mv_story_publish_receipt(1,$attempt)['archive']==='saved'&&!mv_story_publish_receipt(2,$attempt),'durable receipt scoped to owner');
check(mv_db_transaction(function()use($attempt){mv_lock_accounts(1);return mv_story_publish_receipt(1,$attempt,true);})['attempt']===$attempt,'locked replay returns original attempt');
q('DELETE FROM mv_story_publish_receipts WHERE user_id=1 AND attempt=?',[$attempt]);
$chunkAttempt=time().':'.str_repeat('c',32);$first=str_repeat('x',524288);$tail='last';$spec=['attempt'=>$chunkAttempt,'slot'=>'media','kind'=>'vid','total'=>strlen($first.$tail),'digest'=>hash('sha256',$first.$tail)];
denies(fn()=>mv_story_upload_init(1,$spec),503,'chunk engine disabled by default');
q("INSERT INTO settings(k,v) VALUES('mv_story_up','1')");
$up=mv_story_upload_init(1,$spec);$upId=$up['id'];check(mv_story_upload_init(1,$spec)['id']===$upId&&$up['received']===0,'init replay resumes reservation');
denies(fn()=>mv_story_upload_init(1,array_replace($spec,['digest'=>str_repeat('f',64)])),409,'metadata mismatch denied');
denies(fn()=>mv_story_upload_status(2,$upId),404,'foreign status denied');
$part=['id'=>$upId,'offset'=>0,'digest'=>hash('sha256',$first),'bytes'=>base64_encode($first)];$end=['id'=>$upId,'offset'=>524288,'digest'=>hash('sha256',$tail),'bytes'=>base64_encode($tail)];
denies(fn()=>mv_story_upload_chunk(2,$part),404,'foreign chunk denied');denies(fn()=>mv_story_upload_chunk(1,$end),409,'out of order chunk denied');
denies(fn()=>mv_story_upload_chunk(1,array_replace($part,['digest'=>str_repeat('a',64)])),400,'bad chunk digest rejected');
check(mv_story_upload_chunk(1,$part)['received']===524288&&mv_story_upload_chunk(1,$part)['received']===524288,'committed chunk replay does not append');
$other=str_repeat('y',524288);denies(fn()=>mv_story_upload_chunk(1,array_replace($part,['digest'=>hash('sha256',$other),'bytes'=>base64_encode($other)])),409,'different replay bytes rejected');
check(mv_story_upload_chunk(1,$end)['complete']&&mv_story_upload_status(1,$upId)['received']===strlen($first.$tail),'last short chunk completes transport');
denies(fn()=>mv_story_upload_assemble(2,$upId,$chunkAttempt,'media','vid'),404,'foreign assembly denied');
denies(fn()=>mv_story_upload_assemble(1,$upId,$chunkAttempt,'audio','aud'),409,'wrong slot assembly denied');
$assembled=mv_story_upload_assemble(1,$upId,$chunkAttempt,'media','vid');check(hash('sha256',stream_get_contents($assembled['handle']))===$spec['digest'],'assembled whole-file bytes match checksum');fclose($assembled['handle']);
q('UPDATE mv_story_uploads SET digest=? WHERE id=?',[str_repeat('f',64),$upId]);denies(fn()=>mv_story_upload_assemble(1,$upId,$chunkAttempt,'media','vid'),409,'whole-file digest mismatch rejected');q('UPDATE mv_story_uploads SET digest=? WHERE id=?',[$spec['digest'],$upId]);
q('UPDATE mv_story_upload_chunks SET bytes=? WHERE upload_id=? AND part=1',['oops',$upId]);denies(fn()=>mv_story_upload_assemble(1,$upId,$chunkAttempt,'media','vid'),409,'stored corrupt chunk rejected');q('UPDATE mv_story_upload_chunks SET bytes=? WHERE upload_id=? AND part=1',[$tail,$upId]);
check(mv_story_upload_extension('video/mp4',false)==='mp4'&&mv_story_upload_extension('text/html',false)===''&&mv_story_upload_extension('audio/mpeg',true)==='mp3','assembled extensions derived from allowed server MIME');
mv_story_upload_cancel(2,$upId);check(mv_story_upload_status(1,$upId)['complete'],'foreign cancel cannot remove upload');
$audio=mv_story_upload_init(1,['attempt'=>$chunkAttempt,'slot'=>'audio','kind'=>'aud','total'=>1,'digest'=>hash('sha256','a')]);
denies(fn()=>mv_story_upload_init(1,array_replace($spec,['attempt'=>time().':'.str_repeat('d',32)])),409,'account reservation limit');
q('UPDATE mv_story_uploads SET expires=UNIX_TIMESTAMP()-1 WHERE id=?',[$upId]);denies(fn()=>mv_story_upload_status(1,$upId),410,'expired upload inaccessible');$newAttempt=time().':'.str_repeat('d',32);$replacement=mv_story_upload_init(1,array_replace($spec,['attempt'=>$newAttempt]));check($replacement['id']!==$upId&&$replacement['received']===0,'new reservation reclaims expired owner capacity');mv_story_upload_cancel_attempt(1,$newAttempt);mv_story_upload_prune();
check(!(int)q('SELECT COUNT(*) FROM mv_story_upload_chunks WHERE upload_id=?',[$upId])->fetchColumn(),'expired chunks cascade deleted');
mv_story_upload_cancel_attempt(2,$chunkAttempt);check(mv_story_upload_status(1,$audio['id'])['id']===$audio['id'],'foreign attempt cancel cannot remove reservation');mv_story_upload_cancel_attempt(1,$chunkAttempt);check(!(int)q('SELECT COUNT(*) FROM mv_story_uploads WHERE user_id=1')->fetchColumn(),'owner attempt cancel releases reservation');q("DELETE FROM settings WHERE k='mv_story_up'");
check(!mv_story_archive_auto(1)&&!mv_story_archive_auto(2),'automatic archive off by default and account isolated');
denies(fn()=>mv_story_archive_set_auto(1,true),503,'disabled feature cannot opt in');
denies(fn()=>mv_story_archive_set_auto(1,'true'),400,'archive preference rejects non-boolean');
q("UPDATE settings SET v='1' WHERE k='mv_story_archive'");
check(mv_story_archive_set_auto(1,true)&&mv_story_archive_auto(1)&&!mv_story_archive_auto(2),'explicit opt-in applies only to owner');
$autoPublish=function($uid)use($db){return mv_db_transaction(function()use($uid,$db){mv_lock_accounts($uid);q('INSERT INTO stories(user_id,exp) VALUES(?,UNIX_TIMESTAMP()+86400)',[$uid]);$sid=(int)$db->lastInsertId();return [$sid,mv_story_archive_on_publish_locked($uid,$sid)];});};
[$autoId,$autoStatus]=$autoPublish(1);[$otherId,$otherStatus]=$autoPublish(2);
check($autoStatus==='saved'&&$otherStatus==='off','new publish saves only opted-in account');
$retain=q('SELECT retain_until FROM mv_story_archive WHERE story_id=?',[$autoId])->fetchColumn();
check(mv_db_transaction(function()use($autoId){mv_lock_accounts(1);return mv_story_archive_add_locked(1,$autoId);})==='saved'&&$retain===q('SELECT retain_until FROM mv_story_archive WHERE story_id=?',[$autoId])->fetchColumn(),'manual retry does not extend retention');
check(mv_db_transaction(function()use($autoId){mv_lock_accounts(2);return mv_story_archive_add_locked(2,$autoId);})==='expired','archive insertion rejects non-owner');
$archiveFixtureIds=[$autoId,$otherId];for($n=0;$n<99;$n++){[$newId,$status]=$autoPublish(1);check($status==='saved','auto archive capacity '.$n);$archiveFixtureIds[]=$newId;}
[$fullId,$fullStatus]=$autoPublish(1);$archiveFixtureIds[]=$fullId;
check($fullStatus==='full'&&(bool)q('SELECT 1 FROM stories WHERE id=?',[$fullId])->fetchColumn()&&100===(int)q('SELECT COUNT(*) FROM mv_story_archive WHERE user_id=1')->fetchColumn(),'full archive does not block publish or evict saved stories');
check(!mv_story_archive_set_auto(1,false)&&!mv_story_archive_auto(1),'opt-out persisted');
[$offId,$offStatus]=$autoPublish(1);$archiveFixtureIds[]=$offId;
check($offStatus==='off'&&100===(int)q('SELECT COUNT(*) FROM mv_story_archive WHERE user_id=1')->fetchColumn(),'opt-out preserves previous archives');
mv_story_archive_set_auto(1,true);q("UPDATE settings SET v='0' WHERE k='mv_story_archive'");
[$disabledId,$disabledStatus]=$autoPublish(1);$archiveFixtureIds[]=$disabledId;check($disabledStatus==='off','global switch stops auto saves');
mv_story_archive_set_auto(1,false);foreach($archiveFixtureIds as $fixtureId){q('DELETE FROM mv_story_archive WHERE story_id=?',[$fixtureId]);q('DELETE FROM stories WHERE id=?',[$fixtureId]);}
q("UPDATE settings SET v='1' WHERE k='mv_story_archive'");q("INSERT INTO settings(k,v) VALUES('mv_story_hl','1')");
$hlStories=[];foreach([2,2,1,0] as $aud){q('INSERT INTO stories(user_id,file,exp,audience) VALUES(1,?,UNIX_TIMESTAMP()-1,?)',[$storyFile,$aud]);$sid=(int)$db->lastInsertId();$hlStories[]=$sid;q('INSERT INTO mv_story_archive VALUES(?,1,UNIX_TIMESTAMP()+3600)',[$sid]);}
[$ha,$hb,$hc,$hd]=$hlStories;
$payload=['title'=>'Trip','stories'=>[$ha,$hb],'cover'=>$hb];
$hl=mv_story_highlight_save(1,$payload);$hid=(int)$hl['id'];
check(count(mv_story_highlights_list(3,1))===1&&mv_story_highlight_media(3,$hid,$ha)!==null&&!mv_story_media_allowed($storyFile,3),'public highlight uses dedicated media gate without reopening expired story');
check(!mv_story_highlights_list(4,1)&&!mv_story_highlight_media(4,$hid,$ha),'blocked viewer denied both list and media');
q('UPDATE stories SET music=?,mt=? WHERE id=?',['u:'.$audioFile,'Recorded audio',$ha]);
check(mv_story_highlight_item(3,$hid,$ha)['id']===(string)$ha&&mv_story_highlight_audio(3,$hid,$ha)===$audioFile,'fresh item and uploaded audio authorized by exact membership');
check(!mv_story_highlight_item(4,$hid,$ha)&&!mv_story_highlight_audio(4,$hid,$ha)&&!mv_story_highlight_item(3,$hid,$hc),'blocked and unlisted item denied including audio');
q('INSERT INTO story_mentions VALUES(?,2),(?,4)',[$ha,$ha]);
check(mv_story_highlight_mentions(3,$hid,$ha)===['bob']&&!mv_story_highlight_mentions(4,$hid,$ha)&&!mv_story_highlight_mentions(3,$hid,$hc),'recorded mentions restore only for authorized membership and owner block filters');
q('INSERT INTO blocks VALUES(3,2)');check(!mv_story_highlight_mentions(3,$hid,$ha),'viewer block revokes mention identity');q('DELETE FROM blocks WHERE blocker=3 AND blocked=2');
q('UPDATE users SET priv=1 WHERE id=2');check(!mv_story_highlight_mentions(3,$hid,$ha)&&mv_story_highlight_mentions(2,$hid,$ha)===['bob'],'private mentioned account identity filtered unless self or approved follower');q('UPDATE users SET priv=0 WHERE id=2');
q('DELETE FROM story_mentions WHERE story_id=?',[$ha]);
q('UPDATE users SET priv=1 WHERE id=1');check(!mv_story_highlight_item(3,$hid,$ha)&&!mv_story_highlight_audio(3,$hid,$ha)&&mv_story_highlight_audio(2,$hid,$ha)===$audioFile,'item and music respect profile privacy');q('UPDATE users SET priv=0 WHERE id=1');
q('UPDATE users SET priv=1 WHERE id=1');check(!mv_story_highlights_list(3,1)&&!mv_story_highlight_media(3,$hid,$ha)&&mv_story_highlight_media(2,$hid,$ha)!==null,'private profile gate uses current approved follow');q('UPDATE users SET priv=0 WHERE id=1');
foreach([$hc,$hd] as $restricted)denies(fn()=>mv_story_highlight_save(1,['title'=>'Private','stories'=>[$restricted],'cover'=>$restricted]),409,'restricted archived story cannot be published');
denies(fn()=>mv_story_highlight_save(2,$payload),409,'cannot publish another user archive');
denies(fn()=>mv_story_highlight_save(1,['title'=>'Bad','stories'=>[$ha,$ha],'cover'=>$ha]),400,'duplicate items rejected');
$second=mv_story_highlight_save(1,['title'=>'Another','stories'=>[$hb],'cover'=>$hb]);$secondId=(int)$second['id'];
check(mv_story_highlight_reorder(1,['ids'=>[$hid,$secondId],'expected'=>[$secondId,$hid]])['ok']&&array_column(mv_story_highlights_list(3,1),'id')===[(string)$hid,(string)$secondId],'collection order persisted for viewer');
denies(fn()=>mv_story_highlight_reorder(1,['ids'=>[$hid,$secondId],'expected'=>[$secondId,$hid]]),409,'stale collection order rejected');denies(fn()=>mv_story_highlight_reorder(2,['ids'=>[$hid],'expected'=>[]]),400,'foreign collection reorder rejected');mv_story_highlight_delete(1,$secondId,$second['version']);
denies(fn()=>mv_story_highlight_cover_encode('invalid'),400,'invalid custom cover rejected');
if(function_exists('imagecreatetruecolor')){$im=imagecreatetruecolor(256,256);ob_start();imagejpeg($im);$encoded=base64_encode(ob_get_clean());imagedestroy($im);$hl=mv_story_highlight_save(1,array_merge($payload,['id'=>$hid,'version'=>$hl['version'],'cover_mode'=>'custom','cover_jpeg'=>$encoded]));check(is_string(mv_story_highlight_cover(3,$hid))&&!mv_story_highlight_cover(4,$hid),'custom cover follows profile visibility');q('UPDATE users SET priv=1 WHERE id=1');check(!mv_story_highlight_cover(3,$hid)&&is_string(mv_story_highlight_cover(2,$hid)),'custom cover private profile revocation');q('UPDATE users SET priv=0 WHERE id=1');}
$edit=mv_story_highlight_save(1,['id'=>$hid,'version'=>$hl['version'],'title'=>'Reordered','stories'=>[$hb,$ha],'cover'=>$ha]);
check(array_column(mv_story_highlights_list(1,1)[0]['items'],'id')=== [(string)$hb,(string)$ha],'ordered items persisted');
denies(fn()=>mv_story_highlight_delete(1,$hid,$hl['version']),409,'stale delete rejected');denies(fn()=>mv_story_highlight_delete(2,$hid,$edit['version']),404,'foreign delete rejected');
q('UPDATE mv_story_archive SET retain_until=UNIX_TIMESTAMP()-1 WHERE story_id=?',[$ha]);check(!mv_story_highlight_media(3,$hid,$ha)&&!mv_story_highlight_item(3,$hid,$ha)&&!mv_story_highlight_audio(3,$hid,$ha)&&mv_story_highlights_list(3,1)[0]['cover']===(string)$hb,'expired item and audio revoked and cover falls back');
mv_db_transaction(function()use($hb){q('SELECT id FROM stories WHERE id=? FOR UPDATE',[$hb]);mv_story_highlight_detach_locked($hb);q('DELETE FROM mv_story_archive WHERE story_id=?',[$hb]);});
check(!mv_story_highlights_list(3,1)&&!mv_story_highlight_media(3,$hid,$hb)&&!mv_story_highlight_cover(3,$hid)&&count(mv_story_highlights_list(1,1))===1,'archive removal hides empty public collection and custom cover');
$empty=mv_story_highlights_list(1,1)[0];mv_story_highlight_delete(1,$hid,$empty['version']);
check(!mv_story_highlights_list(1,1),'owner can delete empty collection');
foreach($hlStories as $sid){q('DELETE FROM mv_story_archive WHERE story_id=?',[$sid]);q('DELETE FROM stories WHERE id=?',[$sid]);}q("DELETE FROM settings WHERE k='mv_story_hl'");q("UPDATE settings SET v='0' WHERE k='mv_story_archive'");
check(!mv_story_name('../config.php')&&!mv_story_name([$storyFile])&&!mv_story_name(str_repeat('a',32).'.php'),'story filename traversal and unexpected types rejected');
$chatFile=str_repeat('c',20).'.jpg';$voiceFile=str_repeat('d',32).'.webm';$pattern='[[img:'.$chatFile.':%';$exact='[[img:'.$chatFile.']]';
q('INSERT INTO messages(sender_id,receiver_id,body) VALUES(1,2,?),(1,2,?)',[$exact,'[[voice:'.$voiceFile.':3]]']);
$uid=2;check(chat_media_access($pattern,$exact)&&chat_media_access('[[voice:'.$voiceFile.':%'),'direct photo and voice accessible to recipient');
$uid=3;check(!chat_media_access($pattern,$exact)&&!chat_media_access('[[voice:'.$voiceFile.':%'),'direct media denied to outsider');
$uid=2;q('INSERT INTO mv_chat_prefs(user_id,peer_id,locked) VALUES(2,1,1)');check(!chat_media_access($pattern,$exact),'locked chat media requires grant');
q('DELETE FROM mv_chat_prefs WHERE user_id=2 AND peer_id=1');q('INSERT INTO blocks VALUES(2,1)');check(!chat_media_access($pattern,$exact),'blocked direct chat media revoked');q('DELETE FROM blocks WHERE blocker=2 AND blocked=1');
q('UPDATE messages SET hid_r=1 WHERE receiver_id=2');check(!chat_media_access($pattern,$exact),'cleared chat media revoked');q('UPDATE messages SET hid_r=0,deleted=1 WHERE receiver_id=2');check(!chat_media_access('[[voice:'.$voiceFile.':%'),'unsent voice media revoked');
q('INSERT INTO gmsgs(group_id,body) VALUES(10,?)',['[[img:'.$chatFile.':20x20]]']);q('INSERT INTO gmembers VALUES(10,2)');
check(mv_group_media_allowed($chatFile,2)&&!mv_group_media_allowed($chatFile,3),'group photo current membership only');
q('DELETE FROM gmembers WHERE group_id=10 AND user_id=2');check(!mv_group_media_allowed($chatFile,2),'group removal revokes photo');
q('INSERT INTO gmembers VALUES(10,2)');q('UPDATE gmsgs SET deleted=1 WHERE group_id=10');check(!mv_group_media_allowed($chatFile,2),'group unsend revokes photo');
denies(fn()=>mv_media_reference_guard($exact),400,'forged image token rejected');
denies(fn()=>mv_media_reference_guard('[[voice:'.$voiceFile.':3]]'),400,'forged voice token rejected');
mv_media_reference_guard('Normal chat text');mv_media_reference_guard('[[post:AbCdEf12345]]');
check(mv_media_range('bytes=2-4',10)===[2,4]&&mv_media_range('bytes=-3',10)===[7,9]&&mv_media_range('bytes=10-',10)===null&&mv_media_range('bytes=0-1,3-4',10)===null,'legacy range parser rejects unsatisfiable and multipart ranges');
check(mv_image_dimensions(1000,1000,64000000)&&!mv_image_dimensions(20000,1000,640000000)&&!mv_image_dimensions(1000,1000,1000000),'image pixel and memory bounds');
denies(fn()=>mv_upload_check(['error'=>UPLOAD_ERR_OK,'tmp_name'=>__FILE__],10000000),400,'non-HTTP upload rejected');
denies(fn()=>mv_upload_check(['error'=>UPLOAD_ERR_INI_SIZE],10000000),413,'hosting upload limit reported');denies(fn()=>mv_upload_check(['error'=>UPLOAD_ERR_FORM_SIZE],10000000),413,'form upload limit reported');denies(fn()=>mv_upload_check(['error'=>UPLOAD_ERR_PARTIAL],10000000),400,'partial upload rejected');denies(fn()=>mv_upload_check(['error'=>UPLOAD_ERR_CANT_WRITE],10000000),503,'temporary storage failure reported');
check(in_array('video/quicktime',mv_story_mime('mov',false),true)&&!in_array('text/html',mv_story_mime('mp4',false),true),'story MIME extension allowlist');
// Synthetic box fixtures test metadata bounds only; not decodable media.
$storyBox=fn($type,$body)=>pack('N',8+strlen($body)).$type.$body;
$storyDuration=fn($seconds)=>str_repeat("\0",12).pack('NN',1000,$seconds*1000);
$storyTrack=fn($type,$seconds)=>$storyBox('trak',$storyBox('mdia',$storyBox('mdhd',$storyDuration($seconds)).$storyBox('hdlr',str_repeat("\0",8).$type).$storyBox('minf','')));
$storyMovie=fn($type,$movieSeconds,$trackSeconds)=>$storyBox('ftyp','isom').$storyBox('moov',$storyBox('mvhd',$storyDuration($movieSeconds)).$storyTrack($type,$trackSeconds)).$storyBox('mdat','synthetic bytes');
$storyTemp=tmpfile();$storyTempPath=stream_get_meta_data($storyTemp)['uri'];
$putStory=fn($bytes)=>file_put_contents($storyTempPath,$bytes);
$putStory($storyMovie('vide',20,20));check(mv_story_bmff_inspect($storyTempPath)===['duration'=>20,'video'=>1,'audio'=>0]||mv_story_bmff_inspect($storyTempPath)===['duration'=>20.0,'video'=>1,'audio'=>0],'bounded video metadata inspection');mv_story_validate_bmff($storyTempPath,'mp4',false);
denies(fn()=>mv_story_validate_bmff($storyTempPath,'m4a',true),400,'video track rejected as audio');
$putStory($storyMovie('vide',20,60));denies(fn()=>mv_story_validate_bmff($storyTempPath,'mov',false),400,'long track cannot bypass short movie header');
$putStory($storyMovie('soun',90,90));mv_story_validate_bmff($storyTempPath,'m4a',true);denies(fn()=>mv_story_validate_bmff($storyTempPath,'mp4',false),400,'audio-only rejected as video');
$putStory($storyMovie('vide',20,20).$storyBox('moof',''));check(mv_story_bmff_inspect($storyTempPath)===null,'fragmented media rejected');
$putStory(pack('N',999999).'moov'.'short');check(mv_story_bmff_inspect($storyTempPath)===null,'box exceeding file boundary rejected');
$putStory(str_repeat($storyBox('free',''),8200));check(mv_story_bmff_inspect($storyTempPath)===null,'box traversal budget enforced');fclose($storyTemp);
// WAV and ADTS metadata fixtures (not codec-decodable audio).
$audioTemp=tmpfile();$audioTempPath=stream_get_meta_data($audioTemp)['uri'];$putAudio=fn($bytes)=>file_put_contents($audioTempPath,$bytes);
$wavChunk=fn($name,$bytes)=>$name.pack('V',strlen($bytes)).$bytes.(strlen($bytes)%2?"\0":'');
$wav=fn($body)=>'RIFF'.pack('V',strlen($body)+4).'WAVE'.$body;
$wavFmt=pack('vvVVvv',1,1,8000,16000,2,16);
$validWav=$wav($wavChunk('fmt ',$wavFmt).$wavChunk('JUNK','x').$wavChunk('data',str_repeat("\0",16000)));
$putAudio($validWav);check(abs(mv_story_wav_duration($audioTempPath)-1)<0.000001,'WAV PCM duration and odd chunk padding');mv_story_validate_container($audioTempPath,'wav',true);
$putAudio(substr($validWav,0,-1));denies(fn()=>mv_story_validate_container($audioTempPath,'wav',true),400,'WAV truncation rejected');
$putAudio($wav($wavChunk('fmt ',pack('vvVVvv',1,1,8000,1,2,16)).$wavChunk('data','xx')));check(mv_story_wav_duration($audioTempPath)===null,'WAV inconsistent byte rate rejected');
$putAudio($wav($wavChunk('fmt ',$wavFmt).$wavChunk('data','x')));check(mv_story_wav_duration($audioTempPath)===null,'WAV incomplete sample frame rejected');
$adtsFrame=hex2bin('fff15080011ffc').'x';
$putAudio(str_repeat($adtsFrame,10));check(abs(mv_story_adts_duration($audioTempPath)-10240/44100)<0.000001,'ADTS duration from bounded frames');mv_story_validate_container($audioTempPath,'aac',true);
$putAudio("ID3\x04\x00\x00\x00\x00\x00\x00".$adtsFrame);check(mv_story_adts_duration($audioTempPath)>0,'ADTS with bounded ID3 tag');
$putAudio(substr($adtsFrame,0,-1));denies(fn()=>mv_story_validate_container($audioTempPath,'aac',true),400,'ADTS truncated frame rejected');
$putAudio($adtsFrame."junk");check(mv_story_adts_duration($audioTempPath)===null,'ADTS trailing invalid bytes rejected');
$putAudio(hex2bin('fff17c80011ffc').'x');check(mv_story_adts_duration($audioTempPath)===null,'ADTS invalid sample index rejected');
// Synthetic MP3/Ogg fixtures: only structure and metadata, not audio decoding.
$mp3Frame=hex2bin('fffb9064').str_repeat("\0",413);
$putAudio(str_repeat($mp3Frame,10));check(abs(mv_story_mp3_duration($audioTempPath)-11520/44100)<0.000001,'MPEG1 Layer III duration');mv_story_validate_container($audioTempPath,'mp3',true);
$putAudio("ID3\x04\x00\x00\x00\x00\x00\x00".$mp3Frame.'TAG'.str_repeat("\0",125));check(mv_story_mp3_duration($audioTempPath)>0,'MP3 ID3v2 and ID3v1 allowed');
$putAudio(substr($mp3Frame,0,-1));denies(fn()=>mv_story_validate_container($audioTempPath,'mp3',true),400,'MP3 truncation denied');
$putAudio(hex2bin('fffb0064').str_repeat("\0",413));check(mv_story_mp3_duration($audioTempPath)===null,'MP3 free bitrate rejected');
$putAudio($mp3Frame.'junk');check(mv_story_mp3_duration($audioTempPath)===null,'MP3 trailing invalid bytes rejected');
check(mv_story_ogg_crc('123456789')===0x89a1897f,'Ogg CRC reference vector');
$oggPage=function($flags,$granule,$serial,$seq,$packet){$lace='';$remaining=strlen($packet);while($remaining>=255){$lace.=chr(255);$remaining-=255;}$lace.=chr($remaining);$raw='OggS'.chr(0).chr($flags).pack('VVVVV',$granule,0,$serial,$seq,0).chr(strlen($lace)).$lace.$packet;return substr_replace($raw,pack('V',mv_story_ogg_crc($raw)),22,4);};
$opusHead='OpusHead'.chr(1).chr(1).pack('vVvC',312,48000,0,0);
$opusTags='OpusTags'.pack('VV',0,0);
$oggFirst=$oggPage(2,0,123,0,$opusHead);$oggSecond=$oggPage(0,0,123,1,$opusTags);$oggLast=$oggPage(4,48312,123,2,"\x78\x00");
$putAudio($oggFirst.$oggSecond.$oggLast);check(abs(mv_story_ogg_duration($audioTempPath)-1)<0.000001,'Ogg Opus granule duration with pre-skip');mv_story_validate_container($audioTempPath,'ogg',true);
$putAudio($oggFirst.$oggSecond.substr($oggLast,0,-1));denies(fn()=>mv_story_validate_container($audioTempPath,'ogg',true),400,'truncated Ogg page denied');
$putAudio($oggFirst.$oggSecond.substr_replace($oggLast,"\x01",-1));check(mv_story_ogg_duration($audioTempPath)===null,'Ogg CRC mismatch denied');
$putAudio($oggFirst.$oggSecond.$oggPage(4,48312,124,2,"\x78\x00"));check(mv_story_ogg_duration($audioTempPath)===null,'multiplexed Ogg stream denied');
$putAudio($oggFirst.$oggSecond.$oggPage(4,48312,123,3,"\x78\x00"));check(mv_story_ogg_duration($audioTempPath)===null,'Ogg missing page denied');
$putAudio($oggFirst.$oggSecond);check(mv_story_ogg_duration($audioTempPath)===null,'Ogg missing EOS rejected');
$vorbisHead="\x01vorbis".pack('VCVVVVCC',0,2,44100,0,0,0,0x86,1);
$putAudio($oggPage(2,0,123,0,$vorbisHead).$oggPage(0,0,123,1,"\x03vorbis".pack('VV',0,0)."\x01").$oggPage(0,0,123,2,"\x05vorbis\x01").$oggPage(4,44100,123,3,"\x00\x01"));check(abs(mv_story_ogg_duration($audioTempPath)-1)<0.000001,'Ogg Vorbis granule duration');
// Bounded synthetic EBML fixtures; metadata only, no codec decoding.
$ebml=function($id,$body){$n=strlen($body);if($n>=16383)throw new LogicException('fixture too large');return hex2bin($id).($n<127?chr(128|$n):pack('n',0x4000|$n)).$body;};
$webmHeader=$ebml('1a45dfa3',$ebml('4282','webm'));
$webmInfo=fn($ms)=>$ebml('1549a966',$ebml('2ad7b1',"\x0f\x42\x40").($ms===null?'':$ebml('4489',pack('E',$ms))));
$webmTrack=fn($codec)=>$ebml('1654ae6b',$ebml('ae',$ebml('d7',"\x01").$ebml('83',"\x01").$ebml('86',$codec).$ebml('e0',$ebml('b0',"\xa0").$ebml('ba',"\x78"))));
$webmCluster=fn($ms,$track=1)=>$ebml('1f43b675',$ebml('e7',pack('n',$ms)).$ebml('a3',chr(128|$track)."\0\0\x80x"));
$webm=fn($codec,$duration,$timestamp,$track=1)=>$webmHeader.$ebml('18538067',$webmInfo($duration).$webmTrack($codec).$webmCluster($timestamp,$track));
foreach(['V_VP8','V_VP9','V_AV1'] as $codec){$putAudio($webm($codec,2000,1900));$meta=mv_story_webm_inspect($audioTempPath);check($meta&&abs($meta['duration']-2)<0.000001&&$meta['video_blocks']===1,'WebM supported codec metadata '.$codec);}
$putAudio($webm('V_VP8',null,1900));$meta=mv_story_webm_inspect($audioTempPath);check($meta&&$meta['duration']===null&&abs($meta['last_timestamp']-1.9)<0.000001,'WebM absent duration metadata uses bounded timestamps');mv_story_validate_container($audioTempPath,'webm',false);
$putAudio($webm('V_VP8',32000,1900));denies(fn()=>mv_story_validate_container($audioTempPath,'webm',false),400,'WebM overlength declared duration denied');
$putAudio($webm('V_VP8',2000,32000));check(mv_story_webm_inspect($audioTempPath)===null,'WebM late block cannot bypass short metadata');
$putAudio($webm('V_VP8',2000,1900,2));check(mv_story_webm_inspect($audioTempPath)===null,'WebM unknown block track denied');
$putAudio($webm('V_MPEG4/ISO/AVC',2000,1900));check(mv_story_webm_inspect($audioTempPath)===null,'WebM unsupported codec denied');
$putAudio(substr($webm('V_VP8',2000,1900),0,-1));check(mv_story_webm_inspect($audioTempPath)===null,'WebM truncated element denied');
$putAudio($webmHeader.hex2bin('18538067ff').$webmInfo(2000).$webmTrack('V_VP8').$webmCluster(1900));check(mv_story_webm_inspect($audioTempPath)!==null,'WebM unknown-length segment with finite clusters allowed');
fclose($audioTemp);
mv_auth_guard('login','POST','1','same-origin');mv_auth_guard('me','GET','','');
denies(fn()=>mv_auth_guard('logout','GET','','same-origin'),405,'GET logout denied');
denies(fn()=>mv_auth_guard('login','GET','','same-origin'),405,'GET login denied');
denies(fn()=>mv_auth_guard('signup','POST','0','same-origin'),403,'signup rejects wrong CSRF header');
denies(fn()=>mv_auth_guard('password','POST','1','cross-site'),403,'cross-site password change denied');
denies(fn()=>mv_auth_password(str_repeat('a',73),true),400,'new bcrypt password byte limit');
denies(fn()=>mv_auth_password('abc'.chr(0).'defghi'),400,'password NUL rejected');
check(mv_auth_token_hash([])===null&&mv_auth_token_hash('short')===null,'malformed device cookies rejected');
mv_auth_tokens_init();$oldPass='Disposable-password-1';$newPass='Disposable-password-2';
q('UPDATE users SET pass=? WHERE id=2',[password_hash($oldPass,PASSWORD_DEFAULT)]);
$deviceA=mv_auth_issue(2);$deviceB=mv_auth_issue(2);$foreign=mv_auth_issue(3);$hashA=mv_auth_token_hash($deviceA);$hashB=mv_auth_token_hash($deviceB);
check(mv_auth_resolve([], $deviceA)===['uid'=>2,'hash'=>$hashA,'regenerate'=>true],'remember restoration requires session regeneration');
check(mv_auth_resolve(['uid'=>2],$deviceA)['regenerate']===true&&mv_auth_resolve(['uid'=>2],null)===null,'legacy session must prove existing device token');
check(mv_auth_resolve(['uid'=>2,'device_hash'=>$hashA],$deviceA)['regenerate']===false,'valid bound session retained');
check(mv_auth_resolve(['uid'=>2,'device_hash'=>$hashA],$foreign)===null,'mismatched device cookie denied');
mv_auth_revoke_device(2,$hashB,$deviceB);
check(mv_auth_resolve(['uid'=>2,'device_hash'=>$hashB],$deviceB)===null&&mv_auth_token_user($hashA)===2,'device logout revokes bound session but preserves other device');
$deviceB=mv_auth_issue(2);$hashB=mv_auth_token_hash($deviceB);
denies(fn()=>mv_auth_change_password(2,'incorrect',$newPass,$hashA),400,'wrong password change denied');
check(mv_auth_token_user($hashA)===2&&mv_auth_token_user($hashB)===2,'failed password change preserves valid devices');
$replacement=mv_auth_change_password(2,$oldPass,$newPass,$hashA);
check(password_verify($newPass,q('SELECT pass FROM users WHERE id=2')->fetchColumn())&&mv_auth_token_user($hashA)===0&&mv_auth_token_user($hashB)===0&&mv_auth_token_user(mv_auth_token_hash($replacement))===2,'password change atomically revokes all old device sessions');
check(mv_auth_token_user(mv_auth_token_hash($foreign))===3,'password change preserves another account device');
q('UPDATE tokens SET exp=UNIX_TIMESTAMP()-1 WHERE h=?',[mv_auth_token_hash($replacement)]);
check(mv_auth_resolve(['uid'=>2,'device_hash'=>mv_auth_token_hash($replacement)],$replacement)===null,'expired token invalidates bound session');
p_request_guard('GET','','same-origin');p_request_guard('POST','1','');p_account_guard('2',2);p_account_guard(null,2);
check(true,'valid HTTP guard inputs and legacy account header compatibility');
denies(fn()=>p_request_guard('POST','','same-origin'),403,'missing CSRF header denied');
denies(fn()=>p_request_guard('POST','0','same-origin'),403,'incorrect CSRF header denied');
denies(fn()=>p_request_guard('POST','1','cross-site'),403,'cross-site mutation denied');
denies(fn()=>p_request_guard('GET','','same-site'),403,'cross-origin same-site read denied');
denies(fn()=>p_request_guard('PUT','1','same-origin'),405,'unsupported method denied');
denies(fn()=>p_account_guard('1',2),409,'stale account header denied');
foreach([true,false,[],[1],1.5,'1junk','01','-1','9223372036854775808',null] as $malformed)denies(fn()=>p_comment_id($malformed,true),400,'noncanonical comment identifier rejected');
check(p_comment_id('42')===42&&p_comment_id(0,true)===0,'canonical comment identifiers accepted');
action(999,'p_config',null,[],401);check(true,'deleted or missing session account denied');
action(2,'p_feed',[],[],405);action(2,'p_create',null,[],405);check(true,'read and mutation method separation');
$privateTestDir=sys_get_temp_dir().'/mayuric-ci-private-'.bin2hex(random_bytes(8));mkdir($privateTestDir,0700);define('POST_PRIVATE_DIR',$privateTestDir);
$docRoot=$_SERVER['DOCUMENT_ROOT']??null;
try{
 $_SERVER['DOCUMENT_ROOT']=$privateTestDir;try{p_dir();throw new LogicException('Document root storage unexpectedly allowed');}catch(RuntimeException $e){check(str_contains($e->getMessage(),'outside the web root'),'actual document root storage denied');}
 $_SERVER['DOCUMENT_ROOT']='';check(p_dir()===realpath($privateTestDir),'outside root storage allowed');
 $file=bin2hex(random_bytes(16)).'.jpg';symlink(__FILE__,$privateTestDir.'/'.$file);
 try{p_path($file);throw new LogicException('Symlink unexpectedly allowed');}catch(RuntimeException $e){check(str_contains($e->getMessage(),'symlink denied'),'stored media symlink denied');}
}finally{if(isset($file)&&is_link($privateTestDir.'/'.$file))unlink($privateTestDir.'/'.$file);rmdir($privateTestDir);if($docRoot===null)unset($_SERVER['DOCUMENT_ROOT']);else $_SERVER['DOCUMENT_ROOT']=$docRoot;}
$pk=p_pk();q('INSERT INTO mv_posts(pk,user_id,client_key,caption,created,publish_at) VALUES(?,1,?,\'Fixture\',UNIX_TIMESTAMP(),UNIX_TIMESTAMP())',[$pk,bin2hex(random_bytes(16))]);$id=$db->lastInsertId();
$visible=fn($u)=>(bool)q('SELECT 1 FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.id=? AND '.p_vis($u),[$id])->fetchColumn();
check($visible(1)&&$visible(2)&&$visible(3)&&!$visible(4),'public and block visibility');
q('UPDATE mv_posts SET audience=1 WHERE id=?',[$id]);check($visible(1)&&$visible(2)&&!$visible(3),'followers visibility');
q('UPDATE mv_posts SET audience=2 WHERE id=?',[$id]);check(!$visible(2),'close friend denied');q('INSERT INTO mv_post_cf VALUES(1,2)');check($visible(2),'close friend accepted');
q('UPDATE mv_posts SET audience=0 WHERE id=?',[$id]);
p_review_enqueue(0,$id);q('UPDATE mv_post_review SET state=2 WHERE target_type=0 AND target_id=?',[$id]);check(!$visible(1)&&!$visible(2),'quarantine gate');q('UPDATE mv_post_review SET state=0 WHERE target_type=0 AND target_id=?',[$id]);check($visible(2),'restored gate');
q('INSERT INTO mv_post_mentions VALUES(?,2)',[$id]);q('INSERT INTO notifs(user_id,type,actor,data,created) VALUES(2,\'pmention\',1,?,UNIX_TIMESTAMP())',[$pk]);
check((bool)q('SELECT 1 FROM notifs n WHERE n.user_id=2'.p_notif_where(2))->fetchColumn(),'mention visible');q('DELETE FROM mv_post_mentions WHERE post_id=?',[$id]);check(!q('SELECT 1 FROM notifs n WHERE n.user_id=2'.p_notif_where(2))->fetchColumn(),'mention revoked');

q('INSERT INTO mv_post_comments(post_id,user_id,client_key,body,created) VALUES(?,2,?,\'@carol\',UNIX_TIMESTAMP())',[$id,bin2hex(random_bytes(16))]);$cid=$db->lastInsertId();
q('INSERT INTO mv_post_comment_mentions VALUES(?,3)',[$cid]);q('INSERT INTO notifs(user_id,type,actor,data,created) VALUES(3,\'pcmention\',2,?,UNIX_TIMESTAMP())',[$pk]);
check((bool)q('SELECT 1 FROM notifs n WHERE n.user_id=3'.p_notif_where(3))->fetchColumn(),'comment mention visible');
q('UPDATE mv_post_comments SET hidden=1 WHERE id=?',[$cid]);check(!q('SELECT 1 FROM notifs n WHERE n.user_id=3'.p_notif_where(3))->fetchColumn(),'hidden comment mention revoked');
q('UPDATE mv_post_comments SET hidden=0 WHERE id=?',[$cid]);q('INSERT INTO blocks VALUES(3,2)');check(!q('SELECT 1 FROM notifs n WHERE n.user_id=3'.p_notif_where(3))->fetchColumn(),'blocked comment mention revoked');q('DELETE FROM blocks WHERE blocker=3 AND blocked=2');
q('DELETE FROM mv_post_comment_mentions WHERE comment_id=?',[$cid]);check(!q('SELECT 1 FROM notifs n WHERE n.user_id=3'.p_notif_where(3))->fetchColumn(),'removed comment mention revoked');

$rows=q('SELECT '.p_select().' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.id=?',[$id])->fetchAll();$cards=p_cards($rows,2);check(count($cards)===1&&$cards[0]['pk']===$pk&&!isset($cards[0]['id']),'card response');
foreach([1,2,3,4] as $u){$plan=q('EXPLAIN SELECT '.p_select().' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE '.p_vis($u).' ORDER BY p.publish_at DESC,p.id DESC LIMIT 13')->fetchAll();echo 'Visibility query plan viewer '.$u.': '.json_encode($plan)."\n";}

$create=['client_key'=>bin2hex(random_bytes(16)),'caption'=>'Real handler @bob #परीक्षा','media'=>[],'poll'=>[],'audience'=>0,'comments_mode'=>0,'hide_likes'=>false];
$jobs=[start_action(1,'p_create',$create),start_action(1,'p_create',$create)];$created=array_map(fn($job)=>collect_action($job)['pk'],$jobs);$real=$created[0];
check($real===$created[1]&&action(1,'p_create',$create)['pk']===$real&&(int)q('SELECT COUNT(*) FROM mv_posts WHERE user_id=1 AND client_key=?',[$create['client_key']])->fetchColumn()===1,'parallel create and replay return same post');
$receipt=action(1,'p_publish_status',null,['client_key'=>$create['client_key']]);check($receipt['committed']&&$receipt['pk']===$real&&$receipt['state']==='published','lost publish response can be reconciled by owner attempt');
$foreignReceipt=action(3,'p_publish_status',null,['client_key'=>$create['client_key']]);check(!$foreignReceipt['committed']&&$foreignReceipt['pk']===null,'publish status does not disclose foreign attempt');
action(1,'p_publish_status',null,['client_key'=>['bad']],400);action(1,'p_publish_status',['client_key'=>$create['client_key']],[],405);
$otherAccount=action(3,'p_create',$create)['pk'];check($otherAccount!==$real,'same attempt key isolated by account');
check(action(3,'p_publish_status',null,['client_key'=>$create['client_key']])['pk']===$otherAccount,'same attempt receipt scoped to current account');
check(action(1,'p_publish_cancel',['client_key'=>$create['client_key']])['pk']===$real,'cancel after commit returns receipt without deleting post');
$cancelData=array_replace($create,['client_key'=>bin2hex(random_bytes(16))]);$cancelKey=$cancelData['client_key'];
check(action(1,'p_publish_cancel',['client_key'=>$cancelKey])['state']==='cancelled'&&action(1,'p_publish_cancel',['client_key'=>$cancelKey])['state']==='cancelled','cancellation fence is idempotent');
action(1,'p_create',$cancelData,[],409);check(action(1,'p_publish_status',null,['client_key'=>$cancelKey])['state']==='cancelled','cancelled attempt cannot publish');
$foreignPk=action(3,'p_create',$cancelData)['pk'];check(action(3,'p_publish_status',null,['client_key'=>$cancelKey])['pk']===$foreignPk,'cancel fence does not affect other account');action(3,'p_del',['pk'=>$foreignPk]);action(3,'p_purge',['pk'=>$foreignPk]);
$raceData=array_replace($create,['client_key'=>bin2hex(random_bytes(16))]);$raceKey=$raceData['client_key'];$jobs=[start_action(1,'p_create',$raceData),start_action(1,'p_publish_cancel',['client_key'=>$raceKey])];$createResult=json_decode(collect_action($jobs[0],200,true),true,512,JSON_THROW_ON_ERROR);$cancelResult=collect_action($jobs[1]);$raceReceipt=action(1,'p_publish_status',null,['client_key'=>$raceKey]);
check(($createResult['status']===200&&$raceReceipt['committed']&&$cancelResult['committed'])||($createResult['status']===409&&$raceReceipt['state']==='cancelled'&&$cancelResult['state']==='cancelled'),'concurrent publish and cancel have one authoritative outcome');if($raceReceipt['committed']){action(1,'p_del',['pk'=>$raceReceipt['pk']]);action(1,'p_purge',['pk'=>$raceReceipt['pk']]);}
$scheduled=array_replace($create,['client_key'=>bin2hex(random_bytes(16)),'publish_at'=>time()+3600]);
$scheduledPk=action(1,'p_create',$scheduled)['pk'];check(action(1,'p_publish_status',null,['client_key'=>$scheduled['client_key']])['state']==='scheduled','scheduled receipt distinct from public feed');
action(2,'p_get',null,['pk'=>$scheduledPk],404);
action(1,'p_del',['pk'=>$scheduledPk]);check(action(1,'p_publish_status',null,['client_key'=>$scheduled['client_key']])['state']==='deleted','deleted attempt is not republished on retry');action(1,'p_purge',['pk'=>$scheduledPk]);
check(action(1,'p_publish_status',null,['client_key'=>$scheduled['client_key']])['state']==='removed'&&action(1,'p_create',$scheduled)['pk']===$scheduledPk&&!q('SELECT 1 FROM mv_posts WHERE pk=?',[$scheduledPk])->fetchColumn(),'hard purge receipt prevents late duplicate publish');

action(3,'p_del',['pk'=>$otherAccount]);action(3,'p_purge',['pk'=>$otherAccount]);
check(action(2,'p_get',null,['pk'=>$real])['caption']===$create['caption'],'real get');
action(2,'p_insights',null,['pk'=>$real],404);action(2,'p_insights',null,['pk'=>[$real]],404);
action(2,'p_edit',['pk'=>$real,'caption'=>'Unauthorized'],[],404);
check(action(1,'p_get',null,['pk'=>$real])['caption']===$create['caption'],'owner endpoints reject foreign and malformed post identifiers');
action(2,'p_view',['keys'=>[[],null,$real,$real]]);action(2,'p_view',['keys'=>[$real]]);
check((int)action(1,'p_insights',null,['pk'=>$real])['view_c']===1,'malformed view entries ignored and valid view deduplicated');
action(4,'p_get',null,['pk'=>$real],404);
$jobs=[start_action(2,'p_react',['pk'=>$real,'emoji'=>1]),start_action(2,'p_react',['pk'=>$real,'emoji'=>1])];foreach($jobs as $job)check(collect_action($job)['like_c']===1,'parallel reaction stays at one');
check(action(2,'p_react',['pk'=>$real,'emoji'=>1])['like_c']===1,'real reaction idempotency');
check((bool)q("SELECT 1 FROM notifs n WHERE n.user_id=1 AND n.type='plike' AND n.data=?".p_notif_where(1),[$real])->fetchColumn(),'active reaction notification visible');
action(1,'p_prefs',['hidden_words'=>'','quiet'=>false,'notif_mask'=>30]);check((int)action(1,'p_prefs_get')['notif_mask']===30&&!q("SELECT 1 FROM notifs n WHERE n.user_id=1 AND n.type='plike' AND n.data=?".p_notif_where(1),[$real])->fetchColumn(),'disabled likes suppressed from read gate');
action(1,'p_prefs',['hidden_words'=>'','quiet'=>false]);check((int)action(1,'p_prefs_get')['notif_mask']===30,'legacy prefs write preserves category mask');action(1,'p_prefs',['hidden_words'=>'','quiet'=>false,'notif_mask'=>31]);
action(2,'p_react',['pk'=>$real,'emoji'=>0]);check(action(1,'p_get',null,['pk'=>$real])['like_c']==0,'real unlike');
check(!q("SELECT 1 FROM notifs n WHERE n.user_id=1 AND n.type='plike' AND n.data=?".p_notif_where(1),[$real])->fetchColumn(),'unlike revokes notification and unread eligibility');
$jobs=[start_action(2,'p_save',['pk'=>$real,'on'=>true]),start_action(2,'p_save',['pk'=>$real,'on'=>true])];foreach($jobs as $job)collect_action($job);check(action(1,'p_insights',null,['pk'=>$real])['save_c']==1,'parallel save idempotency');
$ck=action(2,'p_col_create',['name'=>'Private collection'])['ck'];
action(3,'p_col_rename',['collection'=>$ck,'name'=>'Hijacked'],[],404);action(3,'p_col_del',['collection'=>$ck],[],404);action(3,'p_saved',null,['collection'=>$ck],404);action(3,'p_col_item',['pk'=>$real,'collection'=>$ck,'on'=>true],[],404);
check(action(2,'p_collections')['items'][0]['name']==='Private collection'&&count(action(3,'p_collections')['items'])===0,'collection owner isolation');
$membership=['pk'=>$real,'collection'=>$ck,'on'=>true];$jobs=[start_action(2,'p_col_item',$membership),start_action(2,'p_col_item',$membership)];foreach($jobs as $job)collect_action($job);
check(count(action(2,'p_saved',null,['collection'=>$ck])['items'])===1&&(int)action(1,'p_insights',null,['pk'=>$real])['save_c']===1,'parallel collection adds preserve one membership and save count');
action(2,'p_col_del',['collection'=>$ck]);check(count(action(2,'p_saved')['items'])===1,'collection deletion preserves bookmark');
$draftKey=bin2hex(random_bytes(16));$draftData=['revision'=>null,'client_key'=>$draftKey,'data'=>['caption'=>'Owner-only draft']];
$revision=action(2,'p_draft_save',$draftData)['revision'];check(action(3,'p_draft_get')['draft']===null,'cloud draft read is account scoped');
action(3,'p_draft_del',['revision'=>$revision],[],409);
$draftData['revision']=$revision;$jobs=[start_action(2,'p_draft_save',$draftData),start_action(2,'p_draft_save',$draftData)];$statuses=[];foreach($jobs as $job){$raw=collect_action($job,200,true);$statuses[]=json_decode($raw,true,512,JSON_THROW_ON_ERROR)['status'];}sort($statuses);
check($statuses===[200,409],'parallel draft revision accepts one writer');
$latest=action(2,'p_draft_get')['draft'];check($latest['data']['caption']==='Owner-only draft','foreign draft delete did not mutate owner data');
$token=bin2hex(random_bytes(16));action(2,'p_chunk_start',['token'=>$token,'total'=>1024]);
action(3,'p_chunk_start',['token'=>$token,'total'=>1024],[],404);action(3,'p_chunk_status',null,['token'=>$token],404);action(3,'p_chunk_cancel',['token'=>$token]);check(action(2,'p_chunk_status',null,['token'=>$token])['total']===1024,'foreign chunk cancellation is non-disclosing and leaves owner session intact');
action(2,'p_chunk_cancel',['token'=>$token]);action(2,'p_chunk_status',null,['token'=>$token],404);
$stage=bin2hex(random_bytes(16));$file=bin2hex(random_bytes(16)).'.jpg';$mediaDir=sys_get_temp_dir().'/mayuric-ci-media-'.bin2hex(random_bytes(8));mkdir($mediaDir,0700);file_put_contents($mediaDir.'/'.$file,'ci-fixture-bytes');putenv('MV_CI_PRIVATE_DIR='.$mediaDir);
try{
 q('INSERT INTO mv_post_stage VALUES(?,?,0,?,?,?,1,1,16,UNIX_TIMESTAMP())',[$stage,2,$file,$file,$file]);
 action(3,'p_draft_media',null,['token'=>$stage],404);
 check(collect_action(start_action(2,'p_draft_media',null,['token'=>$stage]),200,true)==='ci-fixture-bytes','staged media bytes owner only');
 action(3,'p_draft_save',['revision'=>null,'client_key'=>bin2hex(random_bytes(16)),'data'=>['media'=>[['token'=>$stage]]]],[],409);
 action(3,'p_create',array_replace($create,['client_key'=>bin2hex(random_bytes(16)),'media'=>[['token'=>$stage]]]),[],409);
 check((bool)q('SELECT 1 FROM mv_post_stage WHERE token=? AND user_id=2',[$stage])->fetchColumn(),'foreign publish and draft cannot consume stage');
 $mediaPost=action(2,'p_create',array_replace($create,['client_key'=>bin2hex(random_bytes(16)),'media'=>[['token'=>$stage]]]))['pk'];
 action(2,'p_draft_media',null,['token'=>$stage],404);$query=['pk'=>$mediaPost,'pos'=>0];
 check(collect_action(start_action(3,'p_media',null,$query,'bytes=0-1'),200,true)==='ci','authorized published media range bytes');
 action(3,'p_media',null,array_replace($query,['pos'=>'bad']),404);
 action(2,'p_edit',['pk'=>$mediaPost,'caption'=>'Private media','audience'=>3,'comments_mode'=>0]);action(3,'p_media',null,$query,404);
 check(collect_action(start_action(2,'p_media',null,$query),200,true)==='ci-fixture-bytes','media privacy change denies foreign bytes and retains owner access');
 action(2,'p_edit',['pk'=>$mediaPost,'hide_likes'=>true,'sensitive'=>true,'comments_mode'=>2,'place'=>'Jaipur','vibe'=>'quiet']);
 action(2,'p_edit',['pk'=>$mediaPost,'caption'=>'Caption-only edit']);
 $preserved=q('SELECT audience,hide_likes,`sensitive`,comments_mode,place,vibe FROM mv_posts WHERE pk=?',[$mediaPost])->fetch();
 check((int)$preserved['audience']===3&&(int)$preserved['hide_likes']===1&&(int)$preserved['sensitive']===1&&(int)$preserved['comments_mode']===2&&$preserved['place']==='Jaipur'&&$preserved['vibe']==='quiet','partial edit preserves audience and all omitted privacy settings');
 action(3,'p_get',null,['pk'=>$mediaPost],404);action(3,'p_media',null,$query,404);
 action(2,'p_del',['pk'=>$mediaPost]);action(2,'p_purge',['pk'=>$mediaPost]);check(!is_file($mediaDir.'/'.$file)&&!q('SELECT 1 FROM mv_post_file_gc WHERE file=?',[$file])->fetchColumn(),'purge drains durable file queue');
}finally{putenv('MV_CI_PRIVATE_DIR');if(is_file($mediaDir.'/'.$file))unlink($mediaDir.'/'.$file);rmdir($mediaDir);}
action(2,'p_draft_del',['revision'=>$latest['revision']]);
mkdir($privateTestDir,0700);$gcFile=bin2hex(random_bytes(16)).'.jpg';$gcToken=bin2hex(random_bytes(16));file_put_contents($privateTestDir.'/'.$gcFile,'gc-fixture');
try{
 q('INSERT INTO mv_post_stage VALUES(?,?,0,?,?,?,1,1,10,UNIX_TIMESTAMP())',[$gcToken,2,$gcFile,$gcFile,$gcFile]);
 $rows=[['file'=>$gcFile,'thumb'=>$gcFile,'fullfile'=>$gcFile]];
 q('INSERT INTO mv_post_lqip VALUES(?,?)',[$gcFile,'data:image/png;base64,AAAA']);
 $db->beginTransaction();p_queue_files($rows);$db->rollBack();
 check(!q('SELECT 1 FROM mv_post_file_gc WHERE file=?',[$gcFile])->fetchColumn()&&is_file($privateTestDir.'/'.$gcFile),'rolled back deletion cannot queue committed media removal');
 mv_db_transaction(fn()=>p_queue_files($rows));p_gc_files();
 check(is_file($privateTestDir.'/'.$gcFile)&&q('SELECT 1 FROM mv_post_file_gc WHERE file=?',[$gcFile])->fetchColumn(),'cleanup defers referenced file');
 check(q('SELECT 1 FROM mv_post_lqip WHERE file=?',[$gcFile])->fetchColumn(),'referenced preview retained');
 mv_db_transaction(function()use($gcToken,$rows){q('DELETE FROM mv_post_stage WHERE token=?',[$gcToken]);p_queue_files($rows);});
 q('UPDATE mv_post_file_gc SET next_try=0 WHERE file=?',[$gcFile]);p_gc_files();
 check(!is_file($privateTestDir.'/'.$gcFile)&&!q('SELECT 1 FROM mv_post_file_gc WHERE file=?',[$gcFile])->fetchColumn(),'deferred orphan removed after last reference disappears');
 check(!q('SELECT 1 FROM mv_post_lqip WHERE file=?',[$gcFile])->fetchColumn(),'preview deleted with unreferenced media');
}finally{if(is_file($privateTestDir.'/'.$gcFile))unlink($privateTestDir.'/'.$gcFile);rmdir($privateTestDir);}

$comment=['pk'=>$real,'parent'=>0,'body'=>'Hey @carol','client_key'=>bin2hex(random_bytes(16))];action(2,'p_cmt_add',$comment);action(2,'p_cmt_add',$comment);
$list=action(3,'p_cmt_list',null,['pk'=>$real]);check(count($list['items'])===1,'real comment idempotency');
$count=action(1,'p_profile_count',null,['u'=>'alice']);check(isset($count['count'])&&$count['count']>=1,'profile count includes visible own posts');$card=action(3,'p_get',null,['pk'=>$real]);check($card['comment_preview']['body']===$comment['body']&&$card['comment_preview']['username']==='bob','plain text visible comment preview');
q('INSERT IGNORE INTO follows VALUES(3,2,1)');action(2,'p_react',['pk'=>$real,'emoji'=>1]);
$liked=action(3,'p_get',null,['pk'=>$real]);check($liked['followed_liker']==='bob'&&$liked['liker_profile']['username']==='bob'&&array_key_exists('avatar',$liked['liker_profile']),'connected liker profile includes avatar field');$reactors=action(3,'p_likers',null,['pk'=>$real]);check(in_array('bob',array_column($reactors['items'],'username'),true),'visible reactions list');q('DELETE FROM follows WHERE follower_id=3 AND followee_id=2');q('INSERT IGNORE INTO follows VALUES(2,3,1)');check(action(3,'p_get',null,['pk'=>$real])['liker_profile']['username']==='bob','public follower shown');q('DELETE FROM follows WHERE follower_id=2 AND followee_id=3');q('INSERT IGNORE INTO follows VALUES(3,2,1)');
q('UPDATE mv_posts SET hide_likes=1 WHERE pk=?',[$real]);$hidden=action(3,'p_get',null,['pk'=>$real]);check($hidden['like_c']===null&&$hidden['followed_liker']===null&&$hidden['liker_profile']===null&&!action(3,'p_likers',null,['pk'=>$real])['items'],'hidden counts suppress liker identity');q('UPDATE mv_posts SET hide_likes=0 WHERE pk=?',[$real]);
q('INSERT INTO blocks VALUES(3,2)');$blockedCard=action(3,'p_get',null,['pk'=>$real]);check($blockedCard['comment_preview']===null&&$blockedCard['followed_liker']===null&&$blockedCard['liker_profile']===null&&!in_array('bob',array_column(action(3,'p_likers',null,['pk'=>$real])['items'],'username'),true),'blocked author suppressed in previews and liker summary');q('DELETE FROM blocks WHERE blocker=3 AND blocked=2');action(2,'p_react',['pk'=>$real,'emoji'=>0]);q('DELETE FROM follows WHERE follower_id=3 AND followee_id=2');
$other=action(1,'p_create',array_replace($create,['client_key'=>bin2hex(random_bytes(16)),'caption'=>'Other post']))['pk'];
action(2,'p_cmt_add',array_replace($comment,['pk'=>$other]),[],409);
check(count(action(2,'p_cmt_list',null,['pk'=>$other])['items'])===0,'cross-post comment attempt conflict without mutation');
action(1,'p_del',['pk'=>$other]);action(1,'p_purge',['pk'=>$other]);
check((bool)q('SELECT 1 FROM notifs n WHERE n.user_id=3 AND '.p_notif_post_key_sql().'=?'.p_notif_where(3),[$real])->fetchColumn(),'real comment mention delivery');
$cid=$list['items'][0]['id'];$row=q('SELECT user_id,created,UNIX_TIMESTAMP() now_db FROM mv_post_comments WHERE id=?',[$cid])->fetch();check((int)$row['user_id']===2&&abs((int)$row['now_db']-(int)$row['created'])<900,'fresh comment owner and DB clock');action(3,'p_cmt_edit',['pk'=>$real,'comment'=>$cid,'body'=>'Denied'],[],403);
check(q('SELECT body FROM mv_post_comments WHERE id=?',[$cid])->fetchColumn()===$comment['body'],'non-owner comment edit denied without mutation');
$edit=['pk'=>$real,'comment'=>$cid,'body'=>'Edited without mention','expected_body'=>$comment['body'],'expected_edited_at'=>0];action(2,'p_cmt_edit',$edit);$editTime=q('SELECT edited_at FROM mv_post_comments WHERE id=?',[$cid])->fetchColumn();action(2,'p_cmt_edit',$edit);check(q('SELECT edited_at FROM mv_post_comments WHERE id=?',[$cid])->fetchColumn()===$editTime,'conditional edit replay does not change timestamp');action(2,'p_cmt_edit',array_replace($edit,['body'=>'Stale overwrite']),[],409);action(3,'p_cmt_edit',$edit,[],403);
check(q('SELECT body FROM mv_post_comments WHERE id=?',[$cid])->fetchColumn()==='Edited without mention','owner comment edit persisted');
check(!q('SELECT 1 FROM notifs n WHERE n.user_id=3 AND '.p_notif_post_key_sql().'=?'.p_notif_where(3),[$real])->fetchColumn(),'real comment mention edit revoke');
q('UPDATE mv_post_comments SET created=UNIX_TIMESTAMP()-901 WHERE id=?',[$cid]);action(2,'p_cmt_edit',['pk'=>$real,'comment'=>$cid,'body'=>'Too late'],[],403);check(q('SELECT body FROM mv_post_comments WHERE id=?',[$cid])->fetchColumn()==='Edited without mention','expired comment edit denied without mutation');
action(2,'p_report',['pk'=>$real,'comment'=>$cid,'reason'=>'spam'],[],400);
action(1,'p_report',['pk'=>$real,'comment'=>$cid,'reason'=>'harassment']);action(1,'p_report',['pk'=>$real,'comment'=>$cid,'reason'=>'spam']);
action(2,'p_review_list',null,[],404);
denies(fn()=>p_review_cursor('0:3:1:1:'.str_repeat('a',32),1,3),400,'review cursor cannot cross queue filters');
$reviewPageKeys=[];$reviewPageIds=[];
for($i=0;$i<52;$i++){
 $pk='R'.sprintf('%010d',$i);q('INSERT INTO mv_posts(pk,user_id,client_key,caption,created,publish_at) VALUES(?,?,?,?,UNIX_TIMESTAMP(),UNIX_TIMESTAMP())',[$pk,1,bin2hex(random_bytes(16)),'Pagination fixture']);
 $pid=(int)$db->lastInsertId();$reviewPageIds[]=$pid;$caseKey=bin2hex(random_bytes(16));$reviewPageKeys[]=$caseKey;
 q('INSERT INTO mv_post_review(target_type,target_id,case_key,state,updated) VALUES(0,?,?,0,1700000000)',[$pid,$caseKey]);
 q("INSERT INTO mv_post_reports VALUES(2,0,?,'spam',1700000000)",[$pid]);
}
$rp1=action(3,'p_review_list',null,['type'=>0]);check(count($rp1['items'])===50&&is_string($rp1['cursor']),'review pagination first page bounded');
$rp2=action(3,'p_review_list',null,['type'=>0,'cursor'=>$rp1['cursor']]);$page1=array_column($rp1['items'],'case_key');$page2=array_column($rp2['items'],'case_key');
check(!array_intersect($page1,$page2)&&!array_diff($reviewPageKeys,array_merge($page1,$page2)),'tied report priorities paginate without gaps or duplicates');
action(3,'p_review_list',null,['type'=>1,'cursor'=>$rp1['cursor']],400);action(3,'p_review_list',null,['cursor'=>['bad']],400);
$versionCase=$rp1['items'][0];$target=q('SELECT target_id FROM mv_post_review WHERE case_key=?',[$versionCase['case_key']])->fetchColumn();q("UPDATE mv_post_reports SET reason='other' WHERE target_type=0 AND target_id=?",[$target]);
action(3,'p_review_decide',['case_key'=>$versionCase['case_key'],'state'=>1,'reason'=>'Stale reasons','version'=>$versionCase['version']],[],409);
foreach($reviewPageIds as $pid){q('DELETE FROM mv_post_reports WHERE target_type=0 AND target_id=?',[$pid]);q('DELETE FROM mv_post_review WHERE target_type=0 AND target_id=?',[$pid]);q('DELETE FROM mv_posts WHERE id=?',[$pid]);}
$queue=action(3,'p_review_list');$case=array_values(array_filter($queue['items'],fn($x)=>(int)$x['target_type']===1))[0];
check((int)$case['reports']===1&&$case['preview']==='Edited without mention'&&$case['can_decide']&&!isset($case['target_id'])&&!isset($case['reporter']),'moderator public comment preview and deduplicated anonymous reporting');
$decision=['case_key'=>$case['case_key'],'state'=>2,'reason'=>'Reviewed test fixture','version'=>$case['version']];
action(2,'p_review_decide',$decision,[],404);
$reply=array_replace($comment,['parent'=>$cid,'body'=>'Reply @carol','client_key'=>bin2hex(random_bytes(16))]);action(1,'p_cmt_add',$reply);
$replyId=action(3,'p_cmt_list',null,['pk'=>$real,'parent'=>$cid])['items'][0]['id'];
$rootComment=action(3,'p_cmt_list',null,['pk'=>$real])['items'][0];check((int)$rootComment['reply_count']===1&&(int)$rootComment['creator_replied']===1,'visible reply count and creator replied badge');
$focus=action(3,'p_cmt_list',null,['pk'=>$real,'focus'=>$replyId]);check($focus['focused']&&(int)$focus['parent']===(int)$cid&&count($focus['items'])===1&&(int)$focus['items'][0]['id']===(int)$replyId,'focused reply returns only authorized thread target');
// Synthetic voice bytes on the reply exercise access revocation, not audio codecs.
q('INSERT INTO mv_post_voice_policy VALUES(1,1) ON DUPLICATE KEY UPDATE enabled=1');q('INSERT INTO mv_post_voice VALUES(?,?,?,?)',[$replyId,hash('sha256','voice-fixture'),'audio/webm','voice-fixture']);
check(collect_action(start_action(2,'p_voice_media',null,['pk'=>$real,'comment'=>$replyId]),200,true)==='voice-fixture','voice reply accessible before moderation');
q('UPDATE mv_post_voice_policy SET enabled=0 WHERE user_id=1');action(2,'p_voice_media',null,['pk'=>$real,'comment'=>$replyId],404);
q('UPDATE mv_post_voice_policy SET enabled=1 WHERE user_id=1');
q("UPDATE mv_posts SET audience=3 WHERE pk=?",[$real]);action(2,'p_voice_media',null,['pk'=>$real,'comment'=>$replyId],404);
q("UPDATE mv_posts SET audience=0 WHERE pk=?",[$real]);
check(collect_action(start_action(2,'p_voice_media',null,['pk'=>$real,'comment'=>$replyId]),200,true)==='voice-fixture','voice reads honor policy and audience revocation');
check((int)action(1,'p_insights',null,['pk'=>$real])['cmt_c']===2,'visible reply included before quarantine');
$jobs=[start_action(3,'p_review_decide',$decision),start_action(3,'p_review_decide',$decision)];$statuses=[];foreach($jobs as $job)$statuses[]=json_decode(collect_action($job,200,true),true,512,JSON_THROW_ON_ERROR)['status'];sort($statuses);check($statuses===[200,409],'concurrent moderation accepts one versioned decision');
check(count(action(2,'p_cmt_list',null,['pk'=>$real])['items'])===0&&(int)action(1,'p_insights',null,['pk'=>$real])['cmt_c']===0,'quarantine suppresses parent and replies and reconciles counter');
check(action(2,'p_get',null,['pk'=>$real])['comment_preview']===null,'quarantined comment excluded from card preview');
action(2,'p_voice_media',null,['pk'=>$real,'comment'=>$replyId],404);
action(2,'p_cmt_list',null,['pk'=>$real,'focus'=>$replyId],404);
action(2,'p_cmt_list',null,['pk'=>$real,'parent'=>$cid],404);action(2,'p_cmt_like',['pk'=>$real,'comment'=>$cid,'on'=>true],[],404);
action(2,'p_cmt_add',array_replace($reply,['client_key'=>bin2hex(random_bytes(16))]),[],404);
action(3,'p_report',['pk'=>$real,'comment'=>$replyId,'reason'=>'spam'],[],404);
check(!q('SELECT 1 FROM notifs n WHERE n.user_id=3 AND '.p_notif_post_key_sql().'=?'.p_notif_where(3),[$real])->fetchColumn(),'quarantined thread mention notification suppressed');
action(3,'p_review_decide',$decision,[],409);
check((int)q('SELECT COUNT(*) FROM mv_post_review_log WHERE case_key=?',[$case['case_key']])->fetchColumn()===1,'stale duplicate decision adds no audit event');
$case=array_values(array_filter(action(3,'p_review_list',null,['state'=>2])['items'],fn($x)=>$x['case_key']===$decision['case_key']))[0];
action(3,'p_review_decide',['case_key'=>$case['case_key'],'state'=>0,'reason'=>'Restore fixture','version'=>$case['version']]);
check((int)action(1,'p_insights',null,['pk'=>$real])['cmt_c']===2&&count(action(2,'p_cmt_list',null,['pk'=>$real])['items'])===1,'restore reconciles thread count and visibility');
check((int)q('SELECT COUNT(*) FROM mv_post_review_log WHERE case_key=?',[$case['case_key']])->fetchColumn()===2,'audit history records quarantine and restoration exactly once');
action(1,'p_edit',['pk'=>$real,'caption'=>'Followers only','audience'=>1,'comments_mode'=>0]);
$privateCase=array_values(array_filter(action(3,'p_review_list')['items'],fn($x)=>$x['case_key']===$case['case_key']))[0];
check($privateCase['preview']===null&&$privateCase['pk']===null&&!$privateCase['can_decide'],'private review returns metadata only');
action(3,'p_review_decide',['case_key'=>$privateCase['case_key'],'state'=>2,'reason'=>'Denied','version'=>$privateCase['version']],[],409);
$ownReviewPost=action(3,'p_create',array_replace($create,['client_key'=>bin2hex(random_bytes(16)),'caption'=>'Moderator own post']))['pk'];action(2,'p_report',['pk'=>$ownReviewPost,'reason'=>'spam']);$ownCase=array_values(array_filter(action(3,'p_review_list')['items'],fn($x)=>$x['pk']===$ownReviewPost))[0];check(!$ownCase['can_decide'],'moderator cannot decide own content');action(3,'p_review_decide',['case_key'=>$ownCase['case_key'],'state'=>2,'reason'=>'Denied','version'=>$ownCase['version']],[],409);action(3,'p_del',['pk'=>$ownReviewPost]);action(3,'p_purge',['pk'=>$ownReviewPost]);
action(3,'p_get',null,['pk'=>$real],404);check(action(2,'p_get',null,['pk'=>$real])['caption']==='Followers only','real audience change');
action(3,'p_react',['pk'=>$real,'emoji'=>1],[],404);action(3,'p_cmt_add',array_replace($comment,['client_key'=>bin2hex(random_bytes(16))]),[],404);
$deleteTest=action(2,'p_create',array_replace($create,['client_key'=>bin2hex(random_bytes(16)),'caption'=>'Delete replay fixture']))['pk'];action(2,'p_cmt_add',array_replace($comment,['pk'=>$deleteTest,'body'=>'Delete replay','client_key'=>bin2hex(random_bytes(16))]));$deleteCid=action(2,'p_cmt_list',null,['pk'=>$deleteTest])['items'][0]['id'];$delete=['pk'=>$deleteTest,'comment'=>$deleteCid];foreach([true,[$deleteCid],$deleteCid.'junk'] as $badId)action(2,'p_cmt_del',['pk'=>$deleteTest,'comment'=>$badId],[],400);check((int)action(2,'p_insights',null,['pk'=>$deleteTest])['cmt_c']===1,'malformed delete targets do not mutate comment');action(2,'p_cmt_del',$delete);action(2,'p_cmt_del',$delete);action(3,'p_cmt_del',$delete,[],404);check((int)action(2,'p_insights',null,['pk'=>$deleteTest])['cmt_c']===0,'authorized delete replay does not decrement twice');action(2,'p_del',['pk'=>$deleteTest]);action(2,'p_purge',['pk'=>$deleteTest]);
$pinPost=action(2,'p_create',array_replace($create,['client_key'=>bin2hex(random_bytes(16)),'caption'=>'Pin regression fixture']))['pk'];
foreach(['Pin first','Pin second'] as $body)action(2,'p_cmt_add',array_replace($comment,['pk'=>$pinPost,'body'=>$body,'client_key'=>bin2hex(random_bytes(16))]));
$pinRows=action(2,'p_cmt_list',null,['pk'=>$pinPost,'sort'=>'new'])['items'];$pinA=$pinRows[1]['id'];$pinB=$pinRows[0]['id'];
action(3,'p_cmt_pin',['pk'=>$pinPost,'comment'=>$pinA,'on'=>true],[],403);action(2,'p_cmt_pin',['pk'=>$pinPost,'comment'=>$pinA,'on'=>true]);action(2,'p_cmt_pin',['pk'=>$pinPost,'comment'=>$pinA,'on'=>true]);check((string)action(3,'p_cmt_list',null,['pk'=>$pinPost,'sort'=>'top'])['items'][0]['id']===(string)$pinA,'owner pin is idempotent and ranks first');
action(2,'p_cmt_pin',['pk'=>$pinPost,'comment'=>$pinB,'on'=>true]);$pins=action(3,'p_cmt_list',null,['pk'=>$pinPost,'sort'=>'top'])['items'];check((string)$pins[0]['id']===(string)$pinB&&(int)$pins[0]['pinned']===1&&(int)$pins[1]['pinned']===0,'one visible top-level pin per post');
action(2,'p_cmt_add',array_replace($comment,['pk'=>$pinPost,'body'=>'Nested reply','parent'=>$pinA,'client_key'=>bin2hex(random_bytes(16))]));$pinReply=action(2,'p_cmt_list',null,['pk'=>$pinPost,'parent'=>$pinA])['items'][0]['id'];action(2,'p_cmt_pin',['pk'=>$pinPost,'comment'=>$pinReply,'on'=>true],[],409);action(2,'p_cmt_pin',['pk'=>$pinPost,'comment'=>$pinB,'on'=>false]);check(!(int)action(2,'p_cmt_list',null,['pk'=>$pinPost,'sort'=>'top'])['items'][0]['pinned'],'owner can unpin');action(2,'p_del',['pk'=>$pinPost]);action(2,'p_purge',['pk'=>$pinPost]);
// Two comments from the same actor must not share a notification identity.
$eventPost=action(1,'p_create',array_replace($create,['client_key'=>bin2hex(random_bytes(16)),'caption'=>'Exact event fixture']))['pk'];
foreach(['Event one @carol','Event two @carol'] as $body)action(2,'p_cmt_add',array_replace($comment,['pk'=>$eventPost,'body'=>$body,'client_key'=>bin2hex(random_bytes(16))]));
$events=action(1,'p_cmt_list',null,['pk'=>$eventPost,'sort'=>'new'])['items'];$eventA=$events[1]['id'];$eventB=$events[0]['id'];
$eventKeys=q("SELECT n.data FROM notifs n WHERE n.user_id=1 AND n.type='pcomment' AND ".p_notif_post_key_sql().'=?'.p_notif_where(1).' ORDER BY n.id',[$eventPost])->fetchAll(PDO::FETCH_COLUMN);
check($eventKeys===[$eventPost.'/'.$eventA,$eventPost.'/'.$eventB],'same actor distinct exact comment event identities');
action(2,'p_cmt_del',['pk'=>$eventPost,'comment'=>$eventB]);
check(q("SELECT n.data FROM notifs n WHERE n.user_id=1 AND n.type='pcomment' AND ".p_notif_post_key_sql().'=?'.p_notif_where(1),[$eventPost])->fetchAll(PDO::FETCH_COLUMN)===[$eventPost.'/'.$eventA],'deleted exact event does not redirect to another visible comment');
check(q("SELECT n.data FROM notifs n WHERE n.user_id=3 AND n.type='pcmention' AND ".p_notif_post_key_sql().'=?'.p_notif_where(3),[$eventPost])->fetchAll(PDO::FETCH_COLUMN)===[$eventPost.'/'.$eventA],'deleted exact mention event revoked independently');
action(1,'p_del',['pk'=>$eventPost]);action(1,'p_purge',['pk'=>$eventPost]);
// Hidden root edits must revoke descendants and prevent new replies, even for the root author.
check(p_mention_names('Hi @Carol.Test mail@carol @abcdefghijklmnopqrstu @bob @BOB')===['carol.test','bob'],'mention parser supports dotted usernames without partial or email matches');
$hiddenPost=action(1,'p_create',array_replace($create,['client_key'=>bin2hex(random_bytes(16)),'caption'=>'Hidden thread fixture']))['pk'];
action(1,'p_prefs',['hidden_words'=>'blockword','quiet'=>false]);
action(2,'p_cmt_add',array_replace($comment,['pk'=>$hiddenPost,'body'=>'Root before moderation','client_key'=>bin2hex(random_bytes(16))]));$hiddenRoot=action(2,'p_cmt_list',null,['pk'=>$hiddenPost])['items'][0]['id'];
action(3,'p_cmt_add',array_replace($comment,['pk'=>$hiddenPost,'body'=>'Child before moderation','parent'=>$hiddenRoot,'client_key'=>bin2hex(random_bytes(16))]));$hiddenChild=action(2,'p_cmt_list',null,['pk'=>$hiddenPost,'parent'=>$hiddenRoot])['items'][0]['id'];action(1,'p_cmt_pin',['pk'=>$hiddenPost,'comment'=>$hiddenRoot,'on'=>true]);
action(2,'p_cmt_edit',['pk'=>$hiddenPost,'comment'=>$hiddenRoot,'body'=>'blockword']);
check((int)action(1,'p_insights',null,['pk'=>$hiddenPost])['cmt_c']===0,'hidden root excludes descendant from count');$ownHidden=action(2,'p_cmt_list',null,['pk'=>$hiddenPost])['items'][0];check((int)$ownHidden['hidden']===1&&!(int)$ownHidden['pinned'],'hidden root author sees status and pin is cleared');
action(2,'p_cmt_list',null,['pk'=>$hiddenPost,'parent'=>$hiddenRoot],404);action(3,'p_cmt_list',null,['pk'=>$hiddenPost,'focus'=>$hiddenChild],404);
action(2,'p_cmt_add',array_replace($comment,['pk'=>$hiddenPost,'body'=>'Cannot reply to hidden root','parent'=>$hiddenRoot,'client_key'=>bin2hex(random_bytes(16))]),[],404);
action(2,'p_cmt_like',['pk'=>$hiddenPost,'comment'=>$hiddenRoot,'on'=>true],[],404);
action(1,'p_prefs',['hidden_words'=>'','quiet'=>false]);action(2,'p_cmt_edit',['pk'=>$hiddenPost,'comment'=>$hiddenRoot,'body'=>'Restored root']);check((int)action(1,'p_insights',null,['pk'=>$hiddenPost])['cmt_c']===2,'visible root restores descendant count');action(1,'p_del',['pk'=>$hiddenPost]);action(1,'p_purge',['pk'=>$hiddenPost]);
// Bounded nested threads: default-off write gate; full ancestor authorization always applies.
$treePost=action(1,'p_create',array_replace($create,['client_key'=>bin2hex(random_bytes(16)),'caption'=>'Deep thread fixture']))['pk'];
$makeTree=function($user,$parent,$body,$status=200)use($treePost,$comment){return action($user,'p_cmt_add',array_replace($comment,['pk'=>$treePost,'parent'=>$parent,'body'=>$body,'client_key'=>bin2hex(random_bytes(16))]),[],$status);};
$treeChild=function($parent)use($treePost){return action(1,'p_cmt_list',null,['pk'=>$treePost,'parent'=>$parent])['items'][0];};
check(action(1,'p_config',null)['nested_comments']===false,'nested creation default off');
$makeTree(2,0,'Tree root');$root=$treeChild(0)['id'];$makeTree(3,$root,'Level one');$one=$treeChild($root)['id'];$makeTree(2,$one,'Disabled nested',409);
q("INSERT INTO settings(k,v) VALUES('mv_nested_comments','1') ON DUPLICATE KEY UPDATE v='1'");
$makeTree(2,$one,'Level two');$two=$treeChild($one)['id'];$makeTree(3,$two,'Level three @alice');$three=$treeChild($two)['id'];check($treeChild($two)['depth']===3,'three nested reply levels');$makeTree(2,$three,'Too deep',409);
check((bool)q("SELECT 1 FROM notifs n WHERE n.user_id=2 AND n.type='preply' AND n.data=?".p_notif_where(2),[$treePost.'/'.$one])->fetchColumn(),'immediate parent receives exact reply notification');
check((bool)q("SELECT 1 FROM notifs n WHERE n.user_id=3 AND n.type='preply' AND n.data=?".p_notif_where(3),[$treePost.'/'.$two])->fetchColumn(),'nested parent receives exact reply notification');
check((int)q("SELECT COUNT(*) FROM notifs WHERE user_id=1 AND type='preply' AND data=?",[$treePost.'/'.$three])->fetchColumn()===1,'post owner receives one reply event');
$deepFocus=action(1,'p_cmt_list',null,['pk'=>$treePost,'focus'=>$three]);check((string)$deepFocus['items'][0]['id']===(string)$three,'nested deep link');
q('INSERT INTO blocks VALUES(3,2)');check(!q("SELECT 1 FROM notifs n WHERE n.user_id=3 AND n.type='preply' AND n.data=?".p_notif_where(3),[$treePost.'/'.$two])->fetchColumn(),'blocked ancestor revokes nested reply notification');action(3,'p_cmt_list',null,['pk'=>$treePost,'focus'=>$three],404);action(3,'p_cmt_like',['pk'=>$treePost,'comment'=>$three,'on'=>true],[],404);q('DELETE FROM blocks WHERE blocker=3 AND blocked=2');
q("INSERT INTO mv_post_voice VALUES(?,?,'audio/webm',?)",[$three,hash('sha256','nested-fixture'),'nested-fixture']);q('INSERT INTO mv_post_voice_policy VALUES(1,1) ON DUPLICATE KEY UPDATE enabled=1');
check(collect_action(start_action(1,'p_voice_media',null,['pk'=>$treePost,'comment'=>$three,'account'=>'1']),200,true)==='nested-fixture','nested voice visible before ancestor removal');action(1,'p_voice_media',null,['pk'=>$treePost,'comment'=>$three,'account'=>'2'],404);action(1,'p_voice_media',null,['pk'=>$treePost,'comment'=>$three,'account'=>['1']],404);
q('UPDATE mv_post_comments SET hidden=1 WHERE id=?',[$root]);p_recount_comments(q('SELECT id FROM mv_posts WHERE pk=?',[$treePost])->fetchColumn());action(1,'p_cmt_list',null,['pk'=>$treePost,'focus'=>$three],404);action(1,'p_voice_media',null,['pk'=>$treePost,'comment'=>$three],404);check((int)action(1,'p_insights',null,['pk'=>$treePost])['cmt_c']===0,'hidden ancestor suppresses all descendant counts');
q('UPDATE mv_post_comments SET hidden=0 WHERE id=?',[$root]);action(1,'p_cmt_del',['pk'=>$treePost,'comment'=>$one]);check((int)action(1,'p_insights',null,['pk'=>$treePost])['cmt_c']===1&&!q('SELECT 1 FROM mv_post_voice WHERE comment_id=?',[$three])->fetchColumn(),'subtree deletion removes descendant voice and counts');action(1,'p_cmt_list',null,['pk'=>$treePost,'focus'=>$three],404);
q("UPDATE settings SET v='0' WHERE k='mv_nested_comments'");action(1,'p_del',['pk'=>$treePost]);action(1,'p_purge',['pk'=>$treePost]);
// Quote path shares the durable publishing fence with the ordinary composer.
$source=action(2,'p_create',array_replace($create,['client_key'=>bin2hex(random_bytes(16)),'caption'=>'Quote source','allow_remix'=>true]))['pk'];
$quoteKey=bin2hex(random_bytes(16));$quote=['source'=>$source,'client_key'=>$quoteKey,'caption'=>'A quote','audience'=>0];
action(1,'p_publish_cancel',['client_key'=>$quoteKey]);action(1,'p_quote_create',$quote,[],409);
check(action(1,'p_publish_status',null,['client_key'=>$quoteKey])['state']==='cancelled','cancelled quote cannot bypass ordinary publishing fence');
$quote['client_key']=bin2hex(random_bytes(16));$quoted=action(2,'p_quote_create',$quote)['pk'];
check(action(2,'p_quote_create',$quote)['pk']===$quoted&&action(2,'p_publish_status',null,['client_key'=>$quote['client_key']])['pk']===$quoted,'quote retry returns owner-scoped receipt');
action(2,'p_del',['pk'=>$quoted]);action(2,'p_purge',['pk'=>$quoted]);
check(action(2,'p_quote_create',$quote)['pk']===$quoted&&!q('SELECT 1 FROM mv_posts WHERE pk=?',[$quoted])->fetchColumn(),'purged quote cannot be recreated by retry');
action(2,'p_del',['pk'=>$source]);action(2,'p_purge',['pk'=>$source]);
action(1,'p_del',['pk'=>$real]);action(2,'p_get',null,['pk'=>$real],404);action(1,'p_purge',['pk'=>$real]);check(!q('SELECT 1 FROM mv_posts WHERE pk=?',[$real])->fetchColumn(),'real hard purge');

// Account reports are anonymous, deduplicated and never grant automatic sanctions.
q('INSERT INTO users(id,username,name,avatar) VALUES(5,\'reportfixture\',\'Report fixture\',\'\')');
action(2,'p_account_report',['username'=>'reportfixture','reason'=>'spam']);
action(2,'p_account_report',['username'=>'reportfixture','reason'=>'other']);
action(5,'p_account_report',['username'=>'reportfixture','reason'=>'spam'],[],404);
action(2,'p_account_report',['username'=>'not_found_fixture','reason'=>'spam'],[],404);
$case=array_values(array_filter(action(3,'p_review_list')['items'],fn($x)=>(int)$x['target_type']===2))[0];
check((int)$case['reports']===1&&$case['preview']==='@reportfixture'&&$case['can_decide']&&!isset($case['reporter'])&&!isset($case['target_id']),'account reporting deduplicated and reviewer identities protected');
action(3,'p_review_decide',['case_key'=>$case['case_key'],'state'=>2,'reason'=>'No automatic sanctions','version'=>$case['version']],[],409);
q('UPDATE users SET priv=1 WHERE id=5');
$private=array_values(array_filter(action(3,'p_review_list')['items'],fn($x)=>$x['case_key']===$case['case_key']))[0];
check($private['preview']===null&&!$private['can_decide'],'private account review hides identity');
q('UPDATE users SET priv=0 WHERE id=5');q('INSERT INTO blocks VALUES(5,2)');
action(2,'p_account_report',['username'=>'reportfixture','reason'=>'spam'],[],404);q('DELETE FROM blocks WHERE blocker=5 AND blocked=2');
$case=array_values(array_filter(action(3,'p_review_list')['items'],fn($x)=>$x['case_key']===$case['case_key']))[0];
action(3,'p_review_decide',['case_key'=>$case['case_key'],'state'=>1,'reason'=>'Reviewed public fixture','version'=>$case['version']]);
check((int)q('SELECT state FROM mv_post_review WHERE case_key=?',[$case['case_key']])->fetchColumn()===1,'account moderation decision audited without sanction');
$poll=action(5,'p_create',array_replace($create,['client_key'=>bin2hex(random_bytes(16)),'caption'=>'Vote retry fixture','poll'=>['First','Second']]))['pk'];
check(action(2,'p_poll_vote',['pk'=>$poll,'pos'=>0])['vote']===0,'initial poll vote accepted');
q('UPDATE mv_post_options SET ends=UNIX_TIMESTAMP()-1 WHERE post_id=(SELECT id FROM mv_posts WHERE pk=?)',[$poll]);
check(action(2,'p_poll_vote',['pk'=>$poll,'pos'=>0])['vote']===0,'committed vote receipt survives poll expiry');
action(3,'p_poll_vote',['pk'=>$poll,'pos'=>0],[],409);
$survivor=action(2,'p_create',array_replace($create,['client_key'=>bin2hex(random_bytes(16)),'caption'=>'Surviving account fixture']))['pk'];
action(5,'p_react',['pk'=>$survivor,'emoji'=>1]);action(5,'p_cmt_add',['pk'=>$survivor,'body'=>'Delete fixture','parent'=>0,'client_key'=>bin2hex(random_bytes(16))]);
try{p_deleted_account_cleanup(5);throw new LogicException('Active account cleanup unexpectedly allowed');}catch(RuntimeException $e){check(str_contains($e->getMessage(),'Account still exists'),'active account cleanup refuses without mutation');}
try{mv_story_deleted_batch(5);throw new LogicException('Active Story cleanup unexpectedly allowed');}catch(RuntimeException $e){check(str_contains($e->getMessage(),'Account still exists'),'active Story cleanup refuses without mutation');}
$deletedStoryFile=str_repeat('d',32).'.jpg';q('INSERT INTO stories(user_id,file,exp,audience) VALUES(5,?,UNIX_TIMESTAMP()+3600,2)',[$deletedStoryFile]);$deletedStory=(int)$db->lastInsertId();q('INSERT INTO mv_story_archive VALUES(?,5,UNIX_TIMESTAMP()+3600)',[$deletedStory]);q('INSERT INTO story_mentions VALUES(?,2)',[$deletedStory]);q('INSERT INTO story_views(story_id,user_id,owner,t,liked) VALUES(?,2,5,UNIX_TIMESTAMP(),1)',[$deletedStory]);
q('INSERT INTO mv_story_highlights(user_id,title,cover,version) VALUES(5,?,?,?)',['Deleted owner',$deletedStory,str_repeat('a',32)]);$deletedHighlight=(int)$db->lastInsertId();q('INSERT INTO mv_story_highlight_items VALUES(?,?,0)',[$deletedHighlight,$deletedStory]);q('INSERT INTO mv_story_highlight_covers VALUES(?,?)',[$deletedHighlight,'synthetic']);
$deletedAttempt=time().':'.str_repeat('e',32);q('INSERT INTO mv_story_publish_receipts VALUES(5,?,?,?,UNIX_TIMESTAMP())',[$deletedAttempt,$deletedStory,'saved']);
$deletedUpload=str_repeat('e',32);q('INSERT INTO mv_story_uploads(id,user_id,attempt,slot,kind,total,digest,received,expires) VALUES(?,5,?,"media","img",1,?,1,UNIX_TIMESTAMP()+3600)',[$deletedUpload,$deletedAttempt,hash('sha256','x')]);q('INSERT INTO mv_story_upload_chunks VALUES(?,0,?,?)',[$deletedUpload,hash('sha256','x'),'x']);
q('INSERT INTO story_close_friends VALUES(5,2),(2,5)');q('INSERT INTO settings(k,v) VALUES(?,"1")',[mv_story_archive_auto_key(5)]);
$survivorId=q('SELECT id FROM mv_posts WHERE pk=?',[$survivor])->fetchColumn();
// Synthetic post-linked row tests actual FK deletion via the account cleanup path.
$deletedMetaId=q('SELECT id FROM mv_posts WHERE pk=?',[$poll])->fetchColumn();q('INSERT INTO mv_post_reel_meta VALUES(?,1000,320,180,100,1,UNIX_TIMESTAMP())',[$deletedMetaId]);
$deletedRoot=action(2,'p_cmt_list',null,['pk'=>$survivor])['items'][0]['id'];
action(3,'p_cmt_add',array_replace($comment,['pk'=>$survivor,'parent'=>$deletedRoot,'body'=>'Surviving author descendant','client_key'=>bin2hex(random_bytes(16))]));
$deletedChild=action(2,'p_cmt_list',null,['pk'=>$survivor,'parent'=>$deletedRoot])['items'][0]['id'];
action(2,'p_report',['pk'=>$survivor,'comment'=>$deletedChild,'reason'=>'spam']);
$orphanCase=bin2hex(random_bytes(16));q('INSERT INTO mv_post_review(target_type,target_id,case_key,state,updated) VALUES(0,999999999,?,0,UNIX_TIMESTAMP())',[$orphanCase]);
q('INSERT INTO mv_post_reports VALUES(3,0,999999999,\'spam\',UNIX_TIMESTAMP())');
q('DELETE FROM users WHERE id=5');$preview=p_deleted_account_preview(5);check($preview['direct_rows']['mv_posts']>=1&&$preview['direct_rows']['descendant_comments']>=1&&q('SELECT 1 FROM mv_post_comments WHERE id=?',[$deletedChild])->fetchColumn(),'deleted-user preview is read-only and includes descendants');
p_deleted_account_cleanup(5);p_deleted_account_cleanup(5);check(!q('SELECT 1 FROM mv_post_reel_meta WHERE post_id=?',[$deletedMetaId])->fetchColumn(),'deleted account cascades Reel metadata');
check(mv_story_deleted_preview(5)['direct_rows']['stories']===1&&q('SELECT 1 FROM stories WHERE id=?',[$deletedStory])->fetchColumn(),'deleted Story preview is read-only');
check(mv_story_deleted_batch(5,1)['complete']&&mv_story_deleted_batch(5,1)['complete'],'deleted Story cleanup is idempotent');
check(!q('SELECT 1 FROM stories WHERE id=?',[$deletedStory])->fetchColumn()&&!q('SELECT 1 FROM mv_story_archive WHERE story_id=?',[$deletedStory])->fetchColumn()&&!q('SELECT 1 FROM mv_story_highlight_covers WHERE highlight_id=?',[$deletedHighlight])->fetchColumn(),'owned Story archive and cover cascade removed');
check(!q('SELECT 1 FROM mv_story_upload_chunks WHERE upload_id=?',[$deletedUpload])->fetchColumn()&&!mv_story_publish_receipt(5,$deletedAttempt)&&!mv_story_archive_auto(5),'upload chunks and receipt/preferences removed');
check(!q('SELECT 1 FROM story_views WHERE owner=5 OR user_id=5')->fetchColumn()&&!q('SELECT 1 FROM story_close_friends WHERE user_id=5 OR peer_id=5')->fetchColumn()&&q('SELECT 1 FROM mv_story_gc WHERE name=?',[$deletedStoryFile])->fetchColumn(),'interaction cleanup and durable file cleanup receipt');
check(mv_story_gc_one($deletedStoryFile,fn($name)=>true),'deleted account media queue consumed with synthetic remover');
check(!q('SELECT 1 FROM mv_post_comments WHERE id IN (?,?)',[$deletedRoot,$deletedChild])->fetchColumn(),'removed identity subtree hard deleted');
check(!q('SELECT 1 FROM mv_post_review WHERE target_type=1 AND target_id=?',[$deletedChild])->fetchColumn()&&!q('SELECT 1 FROM notifs WHERE data=? AND type=\'preply\'',[$survivor.'/'.$deletedChild])->fetchColumn(),'only subtree moderation and exact events removed');
check(q('SELECT 1 FROM mv_post_review WHERE case_key=?',[$orphanCase])->fetchColumn()&&q('SELECT 1 FROM mv_post_reports WHERE target_type=0 AND target_id=999999999')->fetchColumn(),'unrelated orphan moderation data preserved');q('DELETE FROM mv_post_review WHERE case_key=?',[$orphanCase]);q('DELETE FROM mv_post_reports WHERE target_type=0 AND target_id=999999999');
check(!q('SELECT 1 FROM mv_posts WHERE user_id=5')->fetchColumn()&&!q('SELECT 1 FROM mv_post_reports WHERE target_type=2 AND target_id=5')->fetchColumn()&&!q('SELECT 1 FROM mv_post_review WHERE target_type=2 AND target_id=5')->fetchColumn(),'deleted account cascade removes own posts and account reports idempotently');
$counts=action(2,'p_insights',null,['pk'=>$survivor]);check((int)$counts['like_c']===0&&(int)$counts['cmt_c']===0&&action(2,'p_get',null,['pk'=>$survivor])['caption']==='Surviving account fixture','deleted account cascade preserves other owner and reconciles counters');
// Deterministic keyset boundary: two posts share one publication second.
$stamp=time()-2;$k1=p_pk();$k2=p_pk();
foreach([$k1,$k2] as $k)q('INSERT INTO mv_posts(pk,user_id,client_key,caption,created,publish_at) VALUES(?,2,?,?,?,?)',[$k,bin2hex(random_bytes(16)),'Home boundary fixture',$stamp,$stamp]);
check(action(2,'p_feed_new',null,['since'=>$stamp,'boundary'=>$k1])['new'],'same-second newer key triggers feed refresh');
$restored=action(2,'p_home_restore',null,['mode'=>'p_feed','keys'=>$k1.','.$k2])['items'];
check(array_column($restored,'pk')===[$k1,$k2],'home restore preserves arbitrary loaded order');
q('UPDATE mv_posts SET archived=1 WHERE pk=?',[$k1]);
check(array_column(action(2,'p_home_restore',null,['mode'=>'p_feed','keys'=>$k1.','.$k2])['items'],'pk')===[$k2],'home restore revalidates archive state');
q('DELETE FROM mv_posts WHERE pk IN (?,?)',[$k1,$k2]);

 // Disposable-only anti-abuse fixtures. New users avoid consuming unrelated smoke-test budgets.
 q("INSERT INTO users(id,username,name,avatar) VALUES(91,'spamfixture','Spam fixture',''),(92,'spampeer','Spam peer','')");
 q("INSERT INTO settings(k,v) VALUES('mv_spam_guard','1') ON DUPLICATE KEY UPDATE v='1'");
 $spamCreate=['caption'=>'Distinct abuse fixture','client_key'=>bin2hex(random_bytes(16)),'media'=>[],'poll'=>[],'audience'=>0,'comments_mode'=>0];
 $spamPost=action(91,'p_create',$spamCreate)['pk'];$spamId=q('SELECT id FROM mv_posts WHERE pk=?',[$spamPost])->fetchColumn();
 $same=['pk'=>$spamPost,'parent'=>0,'body'=>'Repeated useful comment','client_key'=>bin2hex(random_bytes(16))];
 for($i=0;$i<3;$i++){if($i)$same['client_key']=bin2hex(random_bytes(16));action(92,'p_cmt_add',$same);}
 action(92,'p_cmt_add',$same);action(92,'p_cmt_add',array_replace($same,['body'=>'  REPEATED useful   comment ','client_key'=>bin2hex(random_bytes(16))]),[],409);
 check((int)action(91,'p_insights',null,['pk'=>$spamPost])['cmt_c']===3,'exact comment replay accepted, fourth normalized duplicate rejected');
 // Old synthetic rows avoid dependence on wall-clock duration of subprocess tests.
 q('UPDATE mv_post_comments SET created=UNIX_TIMESTAMP()-120 WHERE post_id=?',[$spamId]);
 for($i=0;$i<8;$i++)q('INSERT INTO mv_post_comments(post_id,user_id,client_key,body,created) VALUES(?,?,?,?,UNIX_TIMESTAMP())',[$spamId,92,bin2hex(random_bytes(16)),'Burst fixture '.$i]);
 action(92,'p_cmt_add',array_replace($same,['body'=>'Different burst body','client_key'=>bin2hex(random_bytes(16))]),[],429);
 q('UPDATE mv_post_comments SET created=UNIX_TIMESTAMP()-31 WHERE post_id=?',[$spamId]);
 action(92,'p_cmt_add',array_replace($same,['body'=>'Different body after cooldown','client_key'=>bin2hex(random_bytes(16))]));
 for($i=0;$i<2;$i++)action(91,'p_create',array_replace($spamCreate,['client_key'=>bin2hex(random_bytes(16))]));
 check(action(91,'p_create',$spamCreate)['pk']===$spamPost,'publish receipt survives duplicate guard');
 action(91,'p_create',array_replace($spamCreate,['caption'=>'  DISTINCT abuse   fixture ','client_key'=>bin2hex(random_bytes(16))]),[],409);
 action(91,'p_create',array_replace($spamCreate,['caption'=>'Distinct abuse fixture','poll'=>['A','B'],'client_key'=>bin2hex(random_bytes(16))]));
 q("UPDATE settings SET v='0' WHERE k='mv_spam_guard'");
 action(91,'p_create',array_replace($spamCreate,['client_key'=>bin2hex(random_bytes(16))]));
 check(true,'anti-spam flag rollback and legitimate distinct poll allowed');
 q('DELETE FROM mv_posts WHERE user_id IN(91,92)');q('DELETE FROM mv_post_publish_attempts WHERE user_id IN(91,92)');q('DELETE FROM notifs WHERE user_id IN(91,92) OR actor IN(91,92)');q('DELETE FROM users WHERE id IN(91,92)');

 // Search privacy fixtures inserted in disposable DB only.
 q("INSERT INTO users(id,username,name,avatar) VALUES(93,'searchfixture','Search fixture',''),(94,'searchviewer','Search viewer','')");
 $searchKeys=[];foreach([0,1,2,3] as $aud){$pk='Q'.sprintf('%010d',$aud);$searchKeys[]=$pk;q('INSERT INTO mv_posts(pk,user_id,client_key,caption,audience,created,publish_at) VALUES(?,?,?,?,?,UNIX_TIMESTAMP(),UNIX_TIMESTAMP())',[$pk,93,bin2hex(random_bytes(16)),'Unique खोज 100%_needle #searchfixture',$aud]);p_tags($db->lastInsertId(),'#searchfixture');}
 $query=['q'=>'100%_needle'];$found=action(94,'p_search_posts',null,$query)['items'];check(array_column($found,'pk')===[$searchKeys[0]],'caption literal wildcard search excludes restricted audiences');
 $trends=action(94,'p_search_trending')['items'];$tag=array_values(array_filter($trends,fn($t)=>$t['tag']==='searchfixture'));check(count($tag)===1&&(int)$tag[0]['posts']===1,'trending counts only public eligible posts');
 q('UPDATE mv_posts SET `sensitive`=1 WHERE pk=?',[$searchKeys[0]]);check(!action(94,'p_search_posts',null,$query)['items'],'sensitive search excluded');q('UPDATE mv_posts SET `sensitive`=0 WHERE pk=?',[$searchKeys[0]]);
 q('INSERT INTO mv_post_mutes VALUES(94,93)');check(!action(94,'p_search_posts',null,$query)['items']&&!in_array('searchfixture',action(94,'p_suggest',null,['q'=>'searchfixture'])['tags'],true),'muted author search and tags excluded');q('DELETE FROM mv_post_mutes WHERE user_id=94');
 q('INSERT INTO blocks VALUES(93,94)');check(!action(94,'p_search_posts',null,$query)['items'],'blocked author search excluded');q('DELETE FROM blocks WHERE blocker=93 AND blocked=94');
 q('DELETE FROM mv_posts WHERE user_id=93');q('DELETE FROM users WHERE id IN(93,94)');

 // Dedicated profile fixtures; no production accounts.
 q("INSERT INTO users(id,username,name,avatar,priv) VALUES(95,'profilefixture','Profile fixture','',0),(96,'profileviewer','Profile viewer','',0)");
 $profileKeys=[];for($i=0;$i<3;$i++){$pk='F'.sprintf('%010d',$i);$profileKeys[]=$pk;q('INSERT INTO mv_posts(pk,user_id,client_key,caption,created,publish_at,like_c) VALUES(?,?,?,?,UNIX_TIMESTAMP(),UNIX_TIMESTAMP(),?)',[$pk,95,bin2hex(random_bytes(16)),'Profile fixture '.$i,$i]);}
 $grid=action(95,'p_grid_get');$reversed=array_reverse(array_column($grid['items'],'pk'));action(95,'p_grid_order',['keys'=>$reversed,'version'=>$grid['version']]);check(array_column(action(95,'p_grid_get')['items'],'pk')===$reversed,'versioned grid reorder persisted');action(95,'p_grid_order',['keys'=>[],'version'=>$grid['version']],[],409);
 $summary=action(95,'p_creator_summary',null,['days'=>30]);check($summary['totals']['posts']===3&&$summary['totals']['likes']===3&&count($summary['items'])===3,'owner summary aggregates current eligible post counters');check(action(96,'p_creator_summary',null,['days'=>30,'u'=>'profilefixture'])['totals']['posts']===0,'creator summary ignores foreign owner parameter');
 action(95,'p_creator_summary',null,['days'=>8],400);q('UPDATE users SET priv=1 WHERE id=95');check(!action(96,'p_user',null,['u'=>'profilefixture'])['items']&&action(96,'p_profile_count',null,['u'=>'profilefixture'])['count']===0,'private target profile grid and count denied');
 q('INSERT INTO follows(follower_id,followee_id,status) VALUES(96,95,1)');check(count(action(96,'p_user',null,['u'=>'profilefixture'])['items'])===3,'approved follower can see eligible profile posts');check(!action(96,'p_user',null,['u'=>'profilefixture','kind'=>'quotes'])['items'],'quotes tab does not return ordinary posts');
 q('INSERT INTO blocks VALUES(95,96)');check(!action(96,'p_user',null,['u'=>'profilefixture'])['items'],'blocked profile denied even with accepted follow');
 q('DELETE FROM blocks WHERE blocker=95 AND blocked=96');q('DELETE FROM follows WHERE follower_id=96 AND followee_id=95');q('DELETE FROM mv_posts WHERE user_id=95');q('DELETE FROM users WHERE id IN(95,96)');

// Phase 3.1: separate public social feeds and Reel-only ranking inclusion.
check(!p_reel_tabs_enabled(),'Reel tabs default off');
q("INSERT INTO settings(k,v) VALUES('mv_reels_enabled','1'),('mv_reel_tabs_on','1') ON DUPLICATE KEY UPDATE v='1'");
foreach([[970,'tabviewer'],[971,'tabmutual'],[972,'tabfollow'],[973,'tabstranger'],[974,'tabprivate'],[975,'tabpending']] as [$id,$name])q('INSERT INTO users(id,username,name,avatar,priv) VALUES(?,?,?,?,?)',[$id,$name,$name,'',$id===974?1:0]);
foreach([[970,971,1],[971,970,1],[970,972,1],[970,974,1],[970,975,0]] as $edge)q('INSERT INTO follows(follower_id,followee_id,status) VALUES(?,?,?)',$edge);
$tabKeys=[];$now=time()-60;
foreach([971,972,973,974,975] as $author){
 $pk='T'.sprintf('%010d',$author);$tabKeys[$author]=$pk;
 q('INSERT INTO mv_posts(pk,user_id,client_key,caption,created,publish_at) VALUES(?,?,?,?,?,?)',[$pk,$author,bin2hex(random_bytes(16)),'Reel tab fixture',$now+$author-970,$now+$author-970]);
 $id=$db->lastInsertId();$file=str_repeat('d',32).'.mp4';q('INSERT INTO mv_post_media(post_id,pos,kind,file,thumb,fullfile,w,h,alt) VALUES(?,0,1,?,?,?,320,480,?)',[$id,$file,$file,$file,'fixture']);
}
$following=action(970,'p_reels_recent',null,['feed'=>'following']);check(array_column($following['items'],'pk')===[$tabKeys[972],$tabKeys[971]],'Following public accepted accounts newest first');
$friends=action(970,'p_reels_recent',null,['feed'=>'friends']);check(array_column($friends['items'],'pk')===[$tabKeys[971]],'Friends mutual follows only');
action(970,'p_reels_recent',null,['feed'=>'friends','cursor'=>'following:1:'.$tabKeys[971]],400);
action(970,'p_reels_recent',null,['feed'=>'invalid'],400);
action(970,'p_reels_recent',null,['feed'=>'friends','stage'=>'recent'],400);
action(970,'p_reel_get',null,['pk'=>$tabKeys[972],'feed'=>'friends'],404);
$followed=q('SELECT p.pk FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.pk=? AND '.p_reel_rank_where(970,true).p_reel_filter(),[$tabKeys[971]])->fetchColumn();check($followed===$tabKeys[971],'Reels For You includes followed creators');
check(!q('SELECT p.pk FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.pk=? AND '.p_discover_where(970),[$tabKeys[971]])->fetchColumn(),'Explore discovery excludes followed creators unchanged');
q('INSERT INTO mv_post_mutes VALUES(970,971)');check(!action(970,'p_reels_recent',null,['feed'=>'friends'])['items'],'muted mutual excluded');q('DELETE FROM mv_post_mutes WHERE user_id=970');
q('INSERT INTO blocks VALUES(971,970)');check(!action(970,'p_reels_recent',null,['feed'=>'friends'])['items'],'blocked mutual excluded');q('DELETE FROM blocks WHERE blocker=971 AND blocked=970');
q('UPDATE mv_posts SET audience=3 WHERE pk=?',[$tabKeys[971]]);check(!action(970,'p_reels_recent',null,['feed'=>'friends'])['items'],'private transition excluded');q('UPDATE mv_posts SET audience=0 WHERE pk=?',[$tabKeys[971]]);
q('DELETE FROM follows WHERE follower_id=971 AND followee_id=970');check(!action(970,'p_reels_recent',null,['feed'=>'friends'])['items'],'unfollow revalidated');action(970,'p_reel_get',null,['pk'=>$tabKeys[971],'feed'=>'friends'],404);
// Phase 3.2: deduplication, strict prefix/page quota and independent eligibility gates.
check(!p_reel_sources_enabled(),'Candidate sources default off');
q("INSERT INTO settings(k,v) VALUES('mv_reel_sources_on','1') ON DUPLICATE KEY UPDATE v='1'");
check(p_reel_sources_enabled(),'Candidate sources opt in');
$pools=p_reel_candidate_sources(970,p_reel_epoch(970),time(),[],[971=>1],[]);
check(in_array($tabKeys[971],array_column($pools['interest'],'pk'),true),'Creator affinity source');
check(in_array($tabKeys[972],array_column($pools['followed'],'pk'),true),'Accepted followed source');
check(!in_array($tabKeys[975],array_column($pools['followed'],'pk'),true),'Pending follow not included');
$merged=p_reel_merge_sources($pools);$keys=array_column($merged,'pk');
check(count($keys)===count(array_unique($keys))&&!in_array($tabKeys[974],$keys,true),'Sources deduplicate and exclude private authors');
check(!p_reel_follow_slot(2,0)&&p_reel_follow_slot(3,0)&&!p_reel_follow_slot(6,1)&&p_reel_follow_slot(7,1),'Followed quota applies to short pages');
q('INSERT INTO blocks VALUES(972,970)');$blocked=p_reel_merge_sources(p_reel_candidate_sources(970,p_reel_epoch(970),time(),[],[972=>1],[]));check(!in_array($tabKeys[972],array_column($blocked,'pk'),true),'All candidate sources exclude blocked creators');q('DELETE FROM blocks WHERE blocker=972 AND blocked=970');
q("UPDATE settings SET v='0' WHERE k='mv_reel_sources_on'");
$event=['key'=>str_repeat('a',32),'session'=>str_repeat('b',32),'pk'=>$tabKeys[971],'type'=>'impression'];
$batch=['session'=>str_repeat('c',32),'generation'=>p_reel_epoch(970),'rows'=>[$event]];
action(970,'p_reel_events',$batch,[],503);
q("INSERT INTO settings(k,v) VALUES('mv_reel_events_on','1') ON DUPLICATE KEY UPDATE v='1'");
q("INSERT INTO settings(k,v) VALUES('mv_reel_stats_on','1') ON DUPLICATE KEY UPDATE v='1'");
check(p_reel_stats_enabled(),'Reel stats opt in');
check(action(970,'p_reel_events',$batch)['accepted']===1,'Reel event accepted');
action(970,'p_reel_events',$batch);
check((int)q('SELECT COUNT(*) FROM mv_post_reel_events WHERE user_id=970')->fetchColumn()===1,'Reel event retry idempotent');
$bad=$batch;$bad['rows'][]=$event;action(970,'p_reel_events',$bad,[],400);
$bad=$batch;$bad['generation']++;action(970,'p_reel_events',$bad,[],409);
$bad=$batch;$bad['rows'][0]['key']=str_repeat('d',32);$bad['rows'][0]['pk']=$tabKeys[974];check(action(970,'p_reel_events',$bad)['accepted']===0,'Private author event dropped');
q('INSERT INTO blocks VALUES(971,970)');$bad['rows'][0]['pk']=$tabKeys[971];check(action(970,'p_reel_events',$bad)['accepted']===0,'Blocked author event dropped');q('DELETE FROM blocks WHERE blocker=971 AND blocked=970');
$bad=$batch;$bad['rows'][0]['type']='like';action(970,'p_reel_events',$bad,[],400);
$body=['pk'=>$tabKeys[971],'emoji'=>1,'reel_session'=>str_repeat('b',32)];
action(970,'p_react',$body);action(970,'p_react',$body);$body['emoji']=0;action(970,'p_react',$body);
$share=['pk'=>$tabKeys[971],'client_key'=>bin2hex(random_bytes(16))];action(970,'p_share',$share);action(970,'p_share',$share);
$comment=['pk'=>$tabKeys[971],'client_key'=>bin2hex(random_bytes(16)),'body'=>'Reel event fixture','parent'=>0];action(970,'p_cmt_add',$comment);action(970,'p_cmt_add',$comment);
$save=['pk'=>$tabKeys[971],'on'=>true];action(970,'p_save',$save);action(970,'p_save',$save);
action(970,'p_hide',['pk'=>$tabKeys[971],'reel_feedback'=>'not_interested']);
$eventCounts=array_column(q('SELECT event_type,COUNT(*) n FROM mv_post_reel_events WHERE user_id=970 GROUP BY event_type')->fetchAll(),'n','event_type');
foreach(['impression','like','unlike','share','comment','save','not_interested'] as $type)check((int)($eventCounts[$type]??0)===1,'Committed Reel event once: '.$type);
$statId=q('SELECT id FROM mv_posts WHERE pk=?',[$tabKeys[971]])->fetchColumn();
$stat=q('SELECT * FROM mv_post_reel_stats WHERE post_id=?',[$statId])->fetch();
foreach(['impressions','likes','unlikes','shares','comments','saves','negative_events'] as $col)check((int)$stat[$col]===1,'Incremental event stats once: '.$col);
$watchKey=bin2hex(random_bytes(16));
q('INSERT INTO mv_post_reel_watches(session_key,user_id,post_id,generation,duration_ms,created,updated) VALUES(?,?,?,?,?,UNIX_TIMESTAMP()-30,UNIX_TIMESTAMP())',[$watchKey,970,$statId,p_reel_epoch(970),4000]);
q('DELETE FROM mv_post_hidden WHERE user_id=970');
$sample=['session'=>$watchKey,'generation'=>p_reel_epoch(970),'seq'=>1,'watch_ms'=>1000];
action(970,'p_reel_watch',$sample);action(970,'p_reel_watch',$sample);
$sample['seq']=2;$sample['watch_ms']=8000;action(970,'p_reel_watch',$sample);action(970,'p_reel_watch',$sample);
$stat=q('SELECT * FROM mv_post_reel_stats WHERE post_id=?',[$statId])->fetch();
foreach(['plays'=>1,'watch_ms'=>8000,'watch_ratio_ppm'=>1000000,'completed'=>1,'replay_sessions'=>1,'replays'=>1] as $col=>$n)check((int)$stat[$col]===$n,'Cumulative watch stats: '.$col);
$f=p_reel_stats_batch([$statId])[$statId];
check($f['completion_rate']>.25&&$f['completion_rate']<.5&&$f['avg_watch_ratio']>.4&&$f['avg_watch_ratio']<.5,'Small samples smoothed toward prior');
check(p_reel_stats_features([])['completion_rate']===.25,'Cold start prior');
check(abs(p_reel_rank_decay(604800)-.5)<.00001,'Ranker seven day half-life');
$rankCfg=p_reel_ranker_config('{}');check($rankCfg['version']===2,'Malformed ranker settings use safe defaults');
check(p_reel_rank_score(['completion'=>1],$rankCfg['weights'])>p_reel_rank_score(['completion'=>.2,'fast_skip'=>1],$rankCfg['weights']),'Quality wins over fast skip');
check(p_reel_rank_score(['tag'=>1],$rankCfg['weights'])>p_reel_rank_score(['tag'=>1,'personal_negative'=>1],$rankCfg['weights']),'Personal negative signal penalizes score');
check(!p_reel_ranker_enabled(),'Ranker default off');
q("UPDATE settings SET v='1' WHERE k='mv_reel_sources_on'");
q("INSERT INTO settings(k,v) VALUES('mv_reel_rank_on','1') ON DUPLICATE KEY UPDATE v='1'");
check(p_reel_ranker_enabled(),'Ranker opt in with prerequisites');
$profile=p_reel_rank_profile(970,p_reel_epoch(970),time());check(isset($profile['badPosts'][$statId]),'Ranker uses current-generation negative events');
$rankToken=bin2hex(random_bytes(16));q('INSERT INTO mv_post_discovery VALUES(?,?,UNIX_TIMESTAMP(),?)',[$rankToken,970,json_encode([['pk'=>$tabKeys[971],'reason'=>'interest','ranker_version'=>2]])]);
$taggedBatch=$batch;$taggedBatch['rows'][0]['key']=bin2hex(random_bytes(16));$taggedBatch['rows'][0]['rank_token']=$rankToken;action(970,'p_reel_events',$taggedBatch);
check((int)q('SELECT value FROM mv_post_reel_events WHERE user_id=970 AND event_key=?',[$taggedBatch['rows'][0]['key']])->fetchColumn()===2,'Impression version from account-bound frozen ranking');
$taggedBatch['rows'][0]['key']=bin2hex(random_bytes(16));$taggedBatch['rows'][0]['rank_token']=bin2hex(random_bytes(16));action(970,'p_reel_events',$taggedBatch);
check((int)q('SELECT value FROM mv_post_reel_events WHERE user_id=970 AND event_key=?',[$taggedBatch['rows'][0]['key']])->fetchColumn()===0,'Unverified impression attribution remains unknown');
$session=action(970,'p_reels_start',[]);$rankedPage=action(970,'p_reels',null,['cursor'=>$session['cursor']]);foreach($rankedPage['items'] as $item)check(isset($item['rank_token'])&&$item['pk']!==$tabKeys[974],'Ranked page attribution and public gate');
check(!p_reel_session_enabled(),'Session adaptation default off');
check(p_reel_session_adjust(['topic'],['topic'=>2],[])===0,'Two skips do not penalize');
check(p_reel_session_adjust(['topic'],['topic'=>3],[])===-1.5,'Three topic skips downrank');
check(p_reel_session_adjust(['topic'],[],['topic'=>1.0])===1.0,'Replay boosts related topic');
q("INSERT INTO settings(k,v) VALUES('mv_reel_session_on','1') ON DUPLICATE KEY UPDATE v='1'");
check(p_reel_session_enabled(),'Session adaptation opt in');
$adaptSession=action(970,'p_reels_start',[]);
$adaptPage=action(970,'p_reels',null,['cursor'=>$adaptSession['cursor']]);
check(count($adaptPage['items'])<=8,'Adaptive Reel page bounded at eight');
$adaptToken=explode(':',$adaptSession['cursor'])[0];
$adaptFrozen=q('SELECT ranked FROM mv_post_discovery WHERE token=?',[$adaptToken])->fetchColumn();
$adaptRetry=action(970,'p_reels',null,['cursor'=>$adaptSession['cursor']]);
check(array_column($adaptRetry['items'],'pk')===array_column($adaptPage['items'],'pk'),'Adaptive page replay stable');
check(q('SELECT ranked FROM mv_post_discovery WHERE token=?',[$adaptToken])->fetchColumn()===$adaptFrozen,'Adaptive retry does not reorder frozen prefix');
action(971,'p_reels',null,['cursor'=>$adaptSession['cursor']],404);
q("UPDATE settings SET v='0' WHERE k IN ('mv_reel_session_on','mv_reel_rank_on','mv_reel_sources_on')");
q('DELETE FROM mv_post_reel_watches WHERE session_key=?',[$watchKey]);
check(!q('SELECT 1 FROM mv_post_reel_stat_watches WHERE session_key=?',[$watchKey])->fetchColumn(),'Watch checkpoint cascades on expiry/deletion');
q("UPDATE settings SET v='0' WHERE k='mv_reel_stats_on'");
q("UPDATE settings SET v='0' WHERE k='mv_reel_events_on'");
q('DELETE FROM mv_post_reel_events WHERE user_id=970');
q("UPDATE settings SET v='0' WHERE k='mv_reel_tabs_on'");action(970,'p_reels_recent',null,['feed'=>'following'],503);
q("UPDATE settings SET v='0' WHERE k='mv_reels_enabled'");
q('DELETE FROM mv_posts WHERE user_id BETWEEN 970 AND 975');q('DELETE FROM follows WHERE follower_id BETWEEN 970 AND 975 OR followee_id BETWEEN 970 AND 975');q('DELETE FROM users WHERE id BETWEEN 970 AND 975');

echo "Migration, visibility and handler smoke complete. Disposable DB only.\n";
