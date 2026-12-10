<?php
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
$dsn=getenv('MV_TEST_DSN');if(getenv('MV_STAGING_CONFIRM')!=='YES'||!$dsn||!preg_match('/(?:^|;)dbname=mayuric_ci(?:;|$)/',$dsn))throw new RuntimeException('Use a disposable database named mayuric_ci');
$db=new PDO($dsn,getenv('MV_TEST_DB_USER')?:'root',getenv('MV_TEST_DB_PASS')?:'',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
function check($v,$label){if(!$v)throw new RuntimeException($label);echo "PASS $label\n";}
function err($m,$code=400){throw new RuntimeException($m,$code);}
define('MAYURIC_POSTS',true);require __DIR__.'/../posts.php';

// CLI subprocess invokes the actual Posts dispatcher. No live auth or HTTP transport.
if(($argv[1]??'')==='--action'){
 $req=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR);
 $uid=(int)$req['uid'];$_GET=$req['query']??[];$_POST=[];
 try{posts_action($req['action'],$req['body']??[],(bool)$req['post']);throw new RuntimeException('Handler returned without response');}
 catch(Throwable $e){if($db->inTransaction())$db->rollBack();$code=$e instanceof PDOException?500:(int)$e->getCode();if($code<400||$code>599)$code=500;echo json_encode(['status'=>$code,'data'=>['error'=>$e->getMessage()]],JSON_THROW_ON_ERROR);exit;}
}
function out($data,$status=200){echo json_encode(['status'=>$status,'data'=>$data],JSON_THROW_ON_ERROR);exit;}
function finish($data){echo json_encode(['status'=>200,'data'=>$data],JSON_THROW_ON_ERROR);}
function push_to($uid){/* No external notification delivery in disposable test. */}
function rl($key,$max,$sec){/* Rate-limit transport is covered by staging HTTP tests. */}
function is_blocked($x,$y){return (bool)q('SELECT 1 FROM blocks WHERE (blocker=? AND blocked=?) OR (blocker=? AND blocked=?)',[$x,$y,$y,$x])->fetchColumn();}
function notify($to,$type,$actor,$data){q('DELETE FROM notifs WHERE user_id=? AND type=? AND actor=? AND data=?',[$to,$type,$actor,$data]);q('INSERT INTO notifs(user_id,type,actor,data,created) VALUES(?,?,?,?,UNIX_TIMESTAMP())',[$to,$type,$actor,$data]);}
function action($uid,$action,$body=null,$query=[],$expected=200){
 $proc=proc_open([PHP_BINARY,__FILE__,'--action'],[['pipe','r'],['pipe','w'],['pipe','w']],$pipes);
 if(!is_resource($proc))throw new RuntimeException('Could not start handler subprocess');
 fwrite($pipes[0],json_encode(['uid'=>$uid,'action'=>$action,'body'=>$body??[],'query'=>$query,'post'=>$body!==null],JSON_THROW_ON_ERROR));fclose($pipes[0]);$output=stream_get_contents($pipes[1]);fclose($pipes[1]);$stderr=stream_get_contents($pipes[2]);fclose($pipes[2]);$exit=proc_close($proc);
 if($exit!==0||$stderr!=='')throw new RuntimeException("$action subprocess failed: ".$stderr);
 $r=json_decode($output,true,512,JSON_THROW_ON_ERROR);
 if($r['status']!==$expected)throw new RuntimeException("$action expected $expected got ".$r['status'].' '.json_encode($r['data']));
 return $r['data'];
}

q('CREATE TABLE IF NOT EXISTS settings(k VARCHAR(20) PRIMARY KEY,v TEXT NOT NULL) ENGINE=InnoDB');
q('CREATE TABLE IF NOT EXISTS users(id BIGINT UNSIGNED PRIMARY KEY,username VARCHAR(20),name VARCHAR(80),avatar VARCHAR(255),priv TINYINT NOT NULL DEFAULT 0) ENGINE=InnoDB');
q('CREATE TABLE IF NOT EXISTS follows(follower_id BIGINT UNSIGNED,followee_id BIGINT UNSIGNED,status TINYINT,PRIMARY KEY(follower_id,followee_id)) ENGINE=InnoDB');
q('CREATE TABLE IF NOT EXISTS blocks(blocker BIGINT UNSIGNED,blocked BIGINT UNSIGNED,PRIMARY KEY(blocker,blocked)) ENGINE=InnoDB');
q('CREATE TABLE IF NOT EXISTS notifs(id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,user_id BIGINT UNSIGNED,type VARCHAR(12),actor BIGINT UNSIGNED,data VARCHAR(40),created INT UNSIGNED,read_at INT UNSIGNED NULL) ENGINE=InnoDB');
posts_init();posts_init();check(!p_enabled(),'disabled by default');
q("UPDATE settings SET v='1' WHERE k='mv_posts_enabled'");check(p_enabled(),'migration and enable marker');
check((int)q("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name LIKE 'mv_post%'")->fetchColumn()>=35,'schema table count');
foreach([[1,'alice'],[2,'bob'],[3,'carol'],[4,'dan']] as $u)q('INSERT INTO users(id,username,name,avatar) VALUES(?,?,?,?)',[$u[0],$u[1],$u[1],'']);
q('INSERT INTO follows VALUES(2,1,1)');q('INSERT INTO blocks VALUES(1,4)');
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
$real=action(1,'p_create',$create)['pk'];check(action(1,'p_create',$create)['pk']===$real,'real create idempotency');
check(action(2,'p_get',null,['pk'=>$real])['caption']===$create['caption'],'real get');
action(4,'p_get',null,['pk'=>$real],404);
check(action(2,'p_react',['pk'=>$real,'emoji'=>1])['like_c']===1,'real reaction');
check(action(2,'p_react',['pk'=>$real,'emoji'=>1])['like_c']===1,'real reaction idempotency');
action(2,'p_react',['pk'=>$real,'emoji'=>0]);check(action(1,'p_get',null,['pk'=>$real])['like_c']==0,'real unlike');
action(2,'p_save',['pk'=>$real,'on'=>true]);action(2,'p_save',['pk'=>$real,'on'=>true]);check(action(1,'p_insights',null,['pk'=>$real])['save_c']==1,'real save idempotency');
$comment=['pk'=>$real,'parent'=>0,'body'=>'Hey @carol','client_key'=>bin2hex(random_bytes(16))];action(2,'p_cmt_add',$comment);action(2,'p_cmt_add',$comment);
$list=action(3,'p_cmt_list',null,['pk'=>$real]);check(count($list['items'])===1,'real comment idempotency');
check((bool)q('SELECT 1 FROM notifs n WHERE n.user_id=3 AND n.data=?'.p_notif_where(3),[$real])->fetchColumn(),'real comment mention delivery');
$cid=$list['items'][0]['id'];$row=q('SELECT user_id,created,UNIX_TIMESTAMP() now_db FROM mv_post_comments WHERE id=?',[$cid])->fetch();check((int)$row['user_id']===2&&abs((int)$row['now_db']-(int)$row['created'])<900,'fresh comment owner and DB clock');action(3,'p_cmt_edit',['pk'=>$real,'comment'=>$cid,'body'=>'Denied'],[],403);
check(q('SELECT body FROM mv_post_comments WHERE id=?',[$cid])->fetchColumn()===$comment['body'],'non-owner comment edit denied without mutation');
action(2,'p_cmt_edit',['pk'=>$real,'comment'=>$cid,'body'=>'Edited without mention']);
check(q('SELECT body FROM mv_post_comments WHERE id=?',[$cid])->fetchColumn()==='Edited without mention','owner comment edit persisted');
check(!q('SELECT 1 FROM notifs n WHERE n.user_id=3 AND n.data=?'.p_notif_where(3),[$real])->fetchColumn(),'real comment mention edit revoke');
q('UPDATE mv_post_comments SET created=UNIX_TIMESTAMP()-901 WHERE id=?',[$cid]);action(2,'p_cmt_edit',['pk'=>$real,'comment'=>$cid,'body'=>'Too late'],[],403);check(q('SELECT body FROM mv_post_comments WHERE id=?',[$cid])->fetchColumn()==='Edited without mention','expired comment edit denied without mutation');
action(1,'p_edit',['pk'=>$real,'caption'=>'Followers only','audience'=>1,'comments_mode'=>0]);action(3,'p_get',null,['pk'=>$real],404);check(action(2,'p_get',null,['pk'=>$real])['caption']==='Followers only','real audience change');
action(3,'p_react',['pk'=>$real,'emoji'=>1],[],404);action(3,'p_cmt_add',array_replace($comment,['client_key'=>bin2hex(random_bytes(16))]),[],404);
action(1,'p_del',['pk'=>$real]);action(2,'p_get',null,['pk'=>$real],404);action(1,'p_purge',['pk'=>$real]);check(!q('SELECT 1 FROM mv_posts WHERE pk=?',[$real])->fetchColumn(),'real hard purge');

echo "Migration, visibility and handler smoke complete. Disposable DB only.\n";
