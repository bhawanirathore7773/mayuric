<?php
// Only disposable CI. The production installer/schema is not in this repository.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
if(getenv('MV_E2E_CONFIRM')!=='DISPOSABLE_CI'||getenv('CI')!=='true')throw new RuntimeException('CI only');
$db=new PDO('mysql:host=127.0.0.1;port=3306;dbname=mayuric_e2e;charset=utf8mb4','root','ci_disposable_only',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);

if(($argv[1]??'')==='recovery-hold-age'){
 $id=$argv[2]??'';if(!preg_match('/^[a-f0-9]{32}$/D',$id))throw new RuntimeException('Invalid disposable reference');
 $s=$db->prepare("UPDATE mv_auth_recovery SET approved_at=UNIX_TIMESTAMP()-90000 WHERE id=? AND state='approved'");
 $s->execute([$id]);if($s->rowCount()!==1)throw new RuntimeException('Missing approved disposable request');exit;
}
if(($argv[1]??'')==='auth-otp-age'){
 $phone=$argv[2]??'';if(!preg_match('/^[6-9][0-9]{9}$/D',$phone))throw new RuntimeException('Invalid disposable phone');
 $master=hash('sha256','mayuric disposable CI only key');$derived=hash_hmac('sha256','mayuric-auth-v1:phone-index',hex2bin($master),true);$blind=hash_hmac('sha256','+91'.$phone,$derived);
 $db->prepare('UPDATE mv_auth_otp_requests SET created=UNIX_TIMESTAMP()-3601 WHERE phone_blind_idx=?')->execute([$blind]);
 $db->prepare('DELETE FROM mv_rate_windows WHERE bucket=?')->execute([hash('sha256','30:otp-cooldown:'.$blind)]);exit;
}
if(($argv[1]??'')==='auth-account'){
 $un=$argv[2]??'';if(!preg_match('/^reg_[a-f0-9]{12}$/D',$un))throw new RuntimeException('Invalid test account');
 $db->prepare('INSERT INTO users(username,name,pass) VALUES(?,?,?)')->execute([$un,$un,password_hash('Disposable!123',PASSWORD_DEFAULT)]);exit;
}
if(($argv[1]??'')==='navigation-accounts'){
 $suffix=$argv[2]??'';if(!preg_match('/^[a-f0-9]{10}$/D',$suffix))throw new RuntimeException('Invalid navigation fixture');
 $db->beginTransaction();
 try{
  $insert=$db->prepare('INSERT INTO users(username,name,pass) VALUES(?,?,?)');$ids=[];
  foreach(['nav_a_','nav_b_'] as $prefix){$name=$prefix.$suffix;$insert->execute([$name,$name,password_hash('Disposable!123',PASSWORD_DEFAULT)]);$ids[]=(int)$db->lastInsertId();}
  $db->prepare('INSERT INTO follows(follower_id,followee_id,status) VALUES(?,?,1)')->execute($ids);
  $db->commit();
 }catch(Throwable $e){$db->rollBack();throw $e;}exit;
}
if(($argv[1]??'')==='test-rate-boundary'){
 // Cases run sequentially on a disposable database. Remove only shared fixture
 // read/login/create/render buckets BETWEEN tests; never change a production limit or reset mid-case.
 $buckets=[hash('sha256','600:lg:127.0.0.1')];
 $users=$db->query("SELECT id,username FROM users WHERE username IN ('e2e_owner','e2e_follower','e2e_outsider','e2e_blocked')")->fetchAll(PDO::FETCH_ASSOC);
 foreach($users as $user){foreach(['postsread','postsmedia','postdiscovery','homerestore'] as $key)$buckets[]=hash('sha256','60:'.$key.':'.$user['id']);$buckets[]=hash('sha256','600:lu:'.$user['username']);foreach(['postcreate','reelrender','reelcaption','reelasr'] as $key)$buckets[]=hash('sha256','3600:'.$key.':'.$user['id']);}
 $s=$db->prepare('DELETE FROM mv_rate_windows WHERE bucket IN ('.implode(',',array_fill(0,count($buckets),'?')).')');$s->execute($buckets);exit;
}
if(in_array($argv[1]??'',['reel-network-arm','reel-network-status','reel-network-clear'],true)){
 $dir=getenv('RUNNER_TEMP');if(!$dir||!is_dir($dir))throw new RuntimeException('Missing disposable runner directory');
 $file=$dir.'/mayuric-reel-network.json';$fp=fopen($file,'c+');if(!$fp||!flock($fp,LOCK_EX))throw new RuntimeException('Cannot lock network fixture');
 try{
  $mode=$argv[1];
  if($mode==='reel-network-arm'){
   $kind=$argv[2]??'';$pk=$argv[3]??'';if(!in_array($kind,['stale','watch','reject-reaction'],true)||(in_array($kind,['watch','reject-reaction'],true)&&!preg_match('/^[A-Za-z0-9]{11}$/D',$pk)))throw new RuntimeException('Invalid network fixture');
   $owner=(int)$db->query("SELECT id FROM users WHERE username='e2e_owner'")->fetchColumn();if(!$owner)throw new RuntimeException('Missing fixture viewer');
   $state=['kind'=>$kind,'owner'=>$owner,'pk'=>$pk];
  }elseif($mode==='reel-network-clear'){$state=[];}
  else{
   $state=json_decode(stream_get_contents($fp)?:'{}',true,512,JSON_THROW_ON_ERROR);
   if(!empty($state['session'])){$s=$db->prepare('SELECT w.seq,w.watch_ms,w.generation FROM mv_post_reel_watches w JOIN mv_posts p ON p.id=w.post_id WHERE w.session_key=? AND w.user_id=? AND p.pk=?');$s->execute([$state['session'],$state['owner'],$state['pk']]);$row=$s->fetch(PDO::FETCH_ASSOC);$state['ack']=$row?array_map('intval',$row):null;}
   echo json_encode($state,JSON_THROW_ON_ERROR);exit;
  }
  rewind($fp);ftruncate($fp,0);fwrite($fp,json_encode($state,JSON_THROW_ON_ERROR));fflush($fp);
 }finally{flock($fp,LOCK_UN);fclose($fp);}exit;
}
if(in_array($argv[1]??'',['story-marker-remove','story-marker-restore','story-index-remove','story-index-restore'],true)){
 // Disposable release validator drift rehearsal, after the legacy bootstrap.
 switch($argv[1]){
  case 'story-marker-remove':$db->exec("DELETE FROM settings WHERE k='v15'");break;
  case 'story-marker-restore':$db->exec("INSERT INTO settings(k,v) VALUES('v15','1')");break;
  case 'story-index-remove':$db->exec('ALTER TABLE mv_story_publish_receipts DROP INDEX expiry');break;
  case 'story-index-restore':$db->exec('ALTER TABLE mv_story_publish_receipts ADD INDEX expiry(created)');break;
 }exit;
}
if(in_array($argv[1]??'',['reel-widen-enable','reel-widen-disable'],true)){
 $s=$db->prepare("INSERT INTO settings(k,v) VALUES('mv_reel_feed_widen',?) ON DUPLICATE KEY UPDATE v=VALUES(v)");$s->execute([$argv[1]==='reel-widen-enable'?'1':'0']);exit;
}
if(($argv[1]??'')==='reel-widen-age'){
 $pk=$argv[2]??'';$days=$argv[3]??'';if(!preg_match('/^[A-Za-z0-9]{11}$/D',$pk)||!in_array($days,['10','20','45'],true))throw new RuntimeException('Invalid disposable age');
 $s=$db->prepare('UPDATE mv_posts SET publish_at=UNIX_TIMESTAMP()-?,created=UNIX_TIMESTAMP()-? WHERE pk=?');$s->execute([(int)$days*86400,(int)$days*86400,$pk]);if($s->rowCount()!==1)throw new RuntimeException('Missing fixture reel');exit;
}
if(in_array($argv[1]??'',['reel-abuse-limit','reel-abuse-state','reel-abuse-yesterday'],true)){
 $value=$argv[2]??'';
 if($argv[1]==='reel-abuse-limit'){
  if($value==='default')$db->exec("DELETE FROM settings WHERE k='mv_reel_publish_max'");elseif(in_array($value,['1','2'],true)){$s=$db->prepare("INSERT INTO settings(k,v) VALUES('mv_reel_publish_max',?) ON DUPLICATE KEY UPDATE v=VALUES(v)");$s->execute([$value]);}else throw new RuntimeException('Invalid limit');exit;
 }
 if(!preg_match('/^[A-Za-z0-9]{11}$/D',$value))throw new RuntimeException('Invalid Reel');
 if($argv[1]==='reel-abuse-yesterday'){
  $s=$db->prepare("UPDATE mv_post_views v JOIN mv_posts p ON p.id=v.post_id JOIN users u ON u.id=v.user_id SET v.created=UNIX_TIMESTAMP()-86400 WHERE p.pk=? AND u.username='e2e_owner'");$s->execute([$value]);exit;
 }
 $s=$db->prepare('SELECT p.view_c,m.content_sha256,(SELECT COUNT(*) FROM mv_post_reel_meta x WHERE x.content_sha256=m.content_sha256) matches,(SELECT COALESCE(SUM(extra_count),0) FROM mv_post_reel_view_counts v WHERE v.post_id=p.id) repeats FROM mv_posts p JOIN mv_post_reel_meta m ON m.post_id=p.id WHERE p.pk=?');$s->execute([$value]);echo json_encode($s->fetch(PDO::FETCH_ASSOC),JSON_THROW_ON_ERROR);exit;
}
if(in_array($argv[1]??'',['reel-report-accounts','reel-report-clean','reel-report-state'],true)){
 $prefix=$argv[2]??'';if(!preg_match('/^rr_[a-f0-9]{8}$/D',$prefix))throw new RuntimeException('Invalid report fixture');
 if($argv[1]==='reel-report-accounts'){
  $s=$db->prepare('INSERT INTO users(username,name,pass) VALUES(?,?,?)');foreach(['_third','_viewer'] as $suffix){$name=$prefix.$suffix;$s->execute([$name,$name,password_hash('Disposable!123',PASSWORD_DEFAULT)]);}exit;
 }
 $pk=$argv[3]??'';if(!preg_match('/^[A-Za-z0-9]{11}$/D',$pk))throw new RuntimeException('Invalid report Reel');
 $s=$db->prepare('SELECT p.id,p.deleted_at,p.archived,r.state,r.case_key,(SELECT COUNT(*) FROM mv_post_reports rp WHERE rp.target_type=0 AND rp.target_id=p.id) reports FROM mv_posts p LEFT JOIN mv_post_review r ON r.target_type=0 AND r.target_id=p.id WHERE p.pk=?');$s->execute([$pk]);$row=$s->fetch(PDO::FETCH_ASSOC);
 if($argv[1]==='reel-report-state'){echo json_encode($row,JSON_THROW_ON_ERROR);exit;}
 if($row){$s=$db->prepare('DELETE FROM mv_post_reports WHERE target_type=0 AND target_id=?');$s->execute([$row['id']]);$s=$db->prepare('DELETE FROM mv_post_review WHERE target_type=0 AND target_id=?');$s->execute([$row['id']]);}
 $s=$db->prepare('DELETE FROM users WHERE username IN (?,?)');$s->execute([$prefix.'_third',$prefix.'_viewer']);exit;
}
if(($argv[1]??'')==='reel-insights-seed'){
 $pk=$argv[2]??'';$mode=$argv[3]??'';if(!preg_match('/^[A-Za-z0-9]{11}$/D',$pk)||!in_array($mode,['full','sparse'],true))throw new RuntimeException('Invalid insights fixture');
 $s=$db->prepare('SELECT id FROM mv_posts WHERE pk=?');$s->execute([$pk]);$id=$s->fetchColumn();if(!$id)throw new RuntimeException('Missing Reel');
 $at=intdiv(time()-86400,3600)*3600+60;$db->beginTransaction();
 $w=$db->prepare('INSERT INTO mv_post_reel_watches(session_key,user_id,post_id,generation,duration_ms,watch_ms,created,updated) VALUES(?,?,?,0,1000,?,?,?)');
 $e=$db->prepare("INSERT INTO mv_post_reel_events(user_id,event_key,post_id,session_key,generation,event_type,value,ts) VALUES(?,?,?,?,0,'watch_source',?,?)");
 $count=$mode==='full'?20:1;
 for($i=0;$i<$count;$i++){$uid=900000000+$i+($mode==='sparse'?100:0);$key=bin2hex(random_bytes(16));$w->execute([$key,$uid,$id,$mode==='full'?800:1000,$at,$at]);$e->execute([$uid,$key,$id,$key,$mode==='full'?3:5,$at]);}
 $db->commit();exit;
}
if(($argv[1]??'')==='reel-widen-watch'){
 $pk=$argv[2]??'';if(!preg_match('/^[A-Za-z0-9]{11}$/D',$pk))throw new RuntimeException('Invalid fixture reel');
 $s=$db->prepare("INSERT INTO mv_post_reel_watches(session_key,user_id,post_id,generation,duration_ms,watch_ms,created,updated) SELECT ?,u.id,p.id,COALESCE(e.generation,0),1000,900,UNIX_TIMESTAMP()-345600,UNIX_TIMESTAMP()-345600 FROM mv_posts p JOIN users u ON u.username='e2e_owner' LEFT JOIN mv_post_reel_epochs e ON e.user_id=u.id WHERE p.pk=?");$s->execute([bin2hex(random_bytes(16)),$pk]);if($s->rowCount()!==1)throw new RuntimeException('Missing fixture reel or user');exit;
}
if(($argv[1]??'')==='reel-cache-mode'){
 $mode=$argv[2]??'';if(!in_array($mode,['enabled','zero','disabled'],true))throw new RuntimeException('Invalid Reel cache fixture mode');
 $s=$db->prepare("INSERT INTO settings(k,v) VALUES(?,?) ON DUPLICATE KEY UPDATE v=VALUES(v)");
 $s->execute(['mv_reel_cache_on',$mode==='disabled'?'0':'1']);$s->execute(['mv_reel_cache_ttl',$mode==='zero'?'0':'120']);exit;
}
if(in_array($argv[1]??'',['reel-meta-enable','reel-meta-disable'],true)){
 $s=$db->prepare("INSERT INTO settings(k,v) VALUES('mv_reel_meta_enabled',?) ON DUPLICATE KEY UPDATE v=VALUES(v)");$s->execute([$argv[1]==='reel-meta-enable'?'1':'0']);exit;
}
if(($argv[1]??'')==='reel-meta-checkpoint'){
 $pk=$argv[2]??'';if(!preg_match('/^[A-Za-z0-9]{11}$/D',$pk))throw new RuntimeException('Invalid disposable reel');
 $s=$db->prepare('SELECT id FROM mv_posts WHERE pk=?');$s->execute([$pk]);$id=$s->fetchColumn();if(!$id)throw new RuntimeException('Missing fixture reel');echo ((int)$id-1).PHP_EOL;exit;
}
if(($argv[1]??'')==='reel-age-cursor'){
 $token=$argv[2]??'';if(!preg_match('/^[a-f0-9]{32}$/D',$token))throw new RuntimeException('Invalid discovery token');
 $s=$db->prepare('UPDATE mv_post_discovery SET created=UNIX_TIMESTAMP()-1801 WHERE token=?');$s->execute([$token]);if($s->rowCount()!==1)throw new RuntimeException('Missing disposable discovery session');exit;
}
if(($argv[1]??'')==='rollback-session'){
 // Dedicated disposable identity; do not reset or weaken production rate limits.
 $un='roll_'.bin2hex(random_bytes(6));$token=bin2hex(random_bytes(32));$db->beginTransaction();try{$s=$db->prepare('INSERT INTO users(username,name,pass) VALUES(?,?,?)');$s->execute([$un,'Rollback fixture',password_hash(bin2hex(random_bytes(24)),PASSWORD_DEFAULT)]);$uid=(int)$db->lastInsertId();$s=$db->prepare('INSERT INTO tokens(h,user_id,exp) VALUES(?,?,UNIX_TIMESTAMP()+3600)');$s->execute([hash('sha256',$token),$uid]);$db->commit();echo $un.' '.$token.PHP_EOL;}catch(Throwable $e){$db->rollBack();throw $e;}exit;
}
if(in_array($argv[1]??'',['nested-enable','nested-disable'],true)){$s=$db->prepare("INSERT INTO settings(k,v) VALUES('mv_nested_comments',?) ON DUPLICATE KEY UPDATE v=VALUES(v)");$s->execute([$argv[1]==='nested-enable'?'1':'0']);exit;}
if(in_array($argv[1]??'',['reel-tabs-enable','reel-tabs-disable'],true)){$s=$db->prepare("INSERT INTO settings(k,v) VALUES('mv_reel_tabs_on',?) ON DUPLICATE KEY UPDATE v=VALUES(v)");$s->execute([$argv[1]==='reel-tabs-enable'?'1':'0']);exit;}
if(in_array($argv[1]??'',['reels-enable','reels-disable'],true)){$s=$db->prepare("INSERT INTO settings(k,v) VALUES('mv_reels_enabled',?) ON DUPLICATE KEY UPDATE v=VALUES(v)");$s->execute([$argv[1]==='reels-enable'?'1':'0']);exit;}
if(in_array($argv[1]??'',['enable','disable'],true)){
 $value=$argv[1]==='enable'?'1':'0';
 $stmt=$db->prepare("UPDATE settings SET v=? WHERE k='mv_posts_enabled'");$stmt->execute([$value]);
 if($stmt->rowCount()!==1)throw new RuntimeException('Expected feature flag transition');
 exit;
}
if(in_array($argv[1]??'',['seed-reel-stress','clear-reel-stress'],true)){
 $prefix=$argv[2]??'';if(!preg_match('/^[a-f0-9]{6}$/D',$prefix))throw new RuntimeException('Invalid Reel stress prefix');
 $owner=$db->query("SELECT id FROM users WHERE username='e2e_follower'")->fetchColumn();if(!$owner)throw new RuntimeException('Missing fixture owner');
 if($argv[1]==='clear-reel-stress'){$s=$db->prepare("DELETE FROM mv_posts WHERE user_id=? AND pk LIKE ? AND caption LIKE 'Reel stress fixture %'");$s->execute([$owner,'R'.$prefix.'%']);exit;}
 $pk=$argv[3]??'';if(!preg_match('/^[A-Za-z0-9]{11}$/D',$pk))throw new RuntimeException('Invalid fixture source');
 $s=$db->prepare("SELECT m.file,m.thumb,m.fullfile,m.w,m.h FROM mv_posts p JOIN mv_post_media m ON m.post_id=p.id AND m.pos=0 WHERE p.pk=? AND p.user_id=? AND p.caption='Reel stress source' AND p.audience=0 AND m.kind=1");
 $s->execute([$pk,$owner]);$media=$s->fetch(PDO::FETCH_ASSOC);if(!$media)throw new RuntimeException('Missing stress source');
 $db->beginTransaction();
 try{
  $post=$db->prepare('INSERT INTO mv_posts(pk,user_id,client_key,caption,created,publish_at) VALUES(?,?,?,?,?,?)');
  $copy=$db->prepare('INSERT INTO mv_post_media(post_id,pos,kind,file,thumb,fullfile,w,h,alt) VALUES(?,0,1,?,?,?,?,?,?)');
  for($i=0;$i<24;$i++){
   $id='R'.$prefix.sprintf('%04d',$i);$now=time()-1;
   $post->execute([$id,$owner,bin2hex(random_bytes(16)),'Reel stress fixture '.$prefix.' '.$i,$now,$now]);
   $copy->execute([$db->lastInsertId(),$media['file'],$media['thumb'],$media['fullfile'],$media['w'],$media['h'],'Reel stress fixture']);
  }
  $db->commit();
 }catch(Throwable $e){$db->rollBack();throw $e;}exit;
}
if(in_array($argv[1]??'',['seed-scroll','clear-scroll'],true)){
 $prefix=$argv[2]??'';if(!preg_match('/^[a-f0-9]{6}$/D',$prefix))throw new RuntimeException('Invalid scrolling fixture prefix');
 $owner=$db->query("SELECT id FROM users WHERE username='e2e_owner'")->fetchColumn();if(!$owner)throw new RuntimeException('Missing fixture account');
 if($argv[1]==='clear-scroll'){$s=$db->prepare("DELETE FROM mv_posts WHERE user_id=? AND pk LIKE ? AND caption LIKE 'Scroll fixture %'");$s->execute([$owner,'S'.$prefix.'%']);exit;}
 $db->beginTransaction();try{$s=$db->prepare("INSERT INTO mv_posts(pk,user_id,client_key,caption,created,publish_at) VALUES(?,?,?,?,?,?)");$now=time()-2;for($i=0;$i<504;$i++){$pk='S'.$prefix.sprintf('%04d',$i);$t=$now-intdiv($i,12);$s->execute([$pk,$owner,bin2hex(random_bytes(16)),'Scroll fixture '.$prefix.' '.$i,$t,$t]);}$db->commit();}catch(Throwable $e){$db->rollBack();throw $e;}exit;
}
if(($argv[1]??'')==='seed-reactions'){
 $pk=$argv[2]??'';if(!preg_match('/^[A-Za-z0-9]{11}$/D',$pk))throw new RuntimeException('Invalid fixture post');
 $stmt=$db->prepare("SELECT p.id,p.user_id FROM mv_posts p JOIN users u ON u.id=p.user_id WHERE p.pk=? AND u.username='e2e_follower' AND p.caption LIKE 'Offline poll %' AND p.audience=0");$stmt->execute([$pk]);$post=$stmt->fetch();if(!$post)throw new RuntimeException('Fixture post missing');
 $db->beginTransaction();
 try{
   $user=$db->prepare("INSERT INTO users(username,name,pass) VALUES(?,?,'!')");
   $react=$db->prepare('INSERT INTO mv_post_reacts VALUES(?,?,1)');
   $notif=$db->prepare("INSERT INTO notifs(user_id,type,actor,data,created) VALUES(?,'plike',?,?,UNIX_TIMESTAMP())");
   $actors=[];$prefix='rx_'.bin2hex(random_bytes(4));
   for($i=0;$i<85;$i++){$name=$prefix.'_'.$i;$user->execute([$name,$name]);$actor=(int)$db->lastInsertId();$actors[]=$actor;$react->execute([$post['id'],$actor]);$notif->execute([$post['user_id'],$actor,$pk]);}
   $stmt=$db->prepare('INSERT INTO blocks VALUES(?,?)');$stmt->execute([$post['user_id'],$actors[0]]);
   $stmt=$db->prepare('DELETE FROM mv_post_reacts WHERE post_id=? AND user_id=?');$stmt->execute([$post['id'],$actors[1]]);
   $stmt=$db->prepare('UPDATE mv_posts SET like_c=(SELECT COUNT(*) FROM mv_post_reacts WHERE post_id=?) WHERE id=?');$stmt->execute([$post['id'],$post['id']]);
   $db->commit();
 }catch(Throwable $e){$db->rollBack();throw $e;}
 exit;
}
if(($argv[1]??'')!=='seed')throw new RuntimeException('Expected seed, seed-reactions or flag transition');
$db->exec("CREATE TABLE users(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,username VARCHAR(20) NOT NULL UNIQUE,name VARCHAR(80) NOT NULL,pass VARCHAR(255) NOT NULL,bio VARCHAR(300) NOT NULL DEFAULT '',avatar VARCHAR(255) NOT NULL DEFAULT '',created_at DATETIME DEFAULT CURRENT_TIMESTAMP,last_seen DATETIME NULL,priv TINYINT NOT NULL DEFAULT 0,act TINYINT NOT NULL DEFAULT 1) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
$db->exec("CREATE TABLE follows(follower_id INT UNSIGNED NOT NULL,followee_id INT UNSIGNED NOT NULL,status TINYINT NOT NULL DEFAULT 1,PRIMARY KEY(follower_id,followee_id),KEY(followee_id)) ENGINE=InnoDB");
$db->exec("CREATE TABLE messages(id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,sender_id INT UNSIGNED NOT NULL,receiver_id INT UNSIGNED NOT NULL,body VARCHAR(2000) NOT NULL,created_at DATETIME DEFAULT CURRENT_TIMESTAMP,read_at DATETIME NULL,delivered_at DATETIME NULL,KEY(sender_id,receiver_id,id),KEY(receiver_id,id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
$db->exec("CREATE TABLE settings(k VARCHAR(20) PRIMARY KEY,v TEXT NOT NULL) ENGINE=InnoDB");
$s=$db->prepare('INSERT INTO users(username,name,pass) VALUES(?,?,?)');
foreach(['e2e_owner','e2e_follower','e2e_outsider','e2e_blocked'] as $u)$s->execute([$u,$u,password_hash('Disposable!123',PASSWORD_DEFAULT)]);
$db->exec('INSERT INTO follows VALUES(2,1,1)');
