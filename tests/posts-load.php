<?php
// CLI-only staging load fixture. Copy into the application directory temporarily, never public deploy.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
if(getenv('MV_STAGING_CONFIRM')!=='YES')throw new RuntimeException('Staging only: set MV_STAGING_CONFIRM=YES');
require __DIR__.'/../config.php';
$db=new PDO('mysql:host='.DB_HOST.';dbname='.DB_NAME.';charset=utf8mb4',DB_USER,DB_PASS,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
function q($sql,$args=[]){global $db;$t=$db->prepare($sql);$t->execute($args);return $t;}
define('MAYURIC_POSTS',true);require __DIR__.'/../posts.php';
$ids=array_values(array_filter(array_map('intval',explode(',',getenv('MV_SEED_USERS')?:'')),fn($v)=>$v>0));
if(count($ids)<2)throw new RuntimeException('Provide comma-separated existing disposable staging account ids');
foreach($ids as $id)if(!q('SELECT id FROM users WHERE id=?',[$id])->fetchColumn())throw new RuntimeException('Unknown staging account');
$run=getenv('MV_SEED_RUN')?:'';if(!preg_match('/^[a-zA-Z0-9]{8,24}$/D',$run))throw new RuntimeException('Set unique MV_SEED_RUN (8–24 alphanumeric chars)');
$prefix='__MVSEED__'.$run.':';
if(($argv[1]??'')==='clean'){q('DELETE FROM mv_posts WHERE LEFT(caption,?)=?',[strlen($prefix),$prefix]);echo "Fixture removed\n";exit;}
$posts=max(1,min(100000,(int)(getenv('MV_SEED_POSTS')?:5000)));$comments=max(0,min(10,(int)(getenv('MV_SEED_COMMENTS_PER_POST')?:10)));
if(q('SELECT 1 FROM mv_posts WHERE LEFT(caption,?)=? LIMIT 1',[strlen($prefix),$prefix])->fetchColumn())throw new RuntimeException('Fixture exists; use new run or clean');
for($i=0;$i<$posts;$i++){$db->beginTransaction();try{$u=$ids[$i%count($ids)];$t=time()-$i*5;q('INSERT INTO mv_posts(pk,user_id,client_key,caption,created,publish_at,cmt_c) VALUES(?,?,?,?,?,?,?)',[p_pk(),$u,bin2hex(random_bytes(16)),$prefix.$i,$t,$t,$comments]);$pid=$db->lastInsertId();for($k=0;$k<$comments;$k++)q('INSERT INTO mv_post_comments(post_id,user_id,client_key,body,created) VALUES(?,?,?,?,?)',[$pid,$ids[($k+$i)%count($ids)],bin2hex(random_bytes(16)),'Fixture comment '.$k,$t]);$db->commit();}catch(Throwable $e){$db->rollBack();throw $e;}}
$u=$ids[0];$vis=p_vis($u);$following=" AND (p.user_id=$u OR EXISTS(SELECT 1 FROM follows f WHERE f.follower_id=$u AND f.followee_id=p.user_id AND f.status=1))";
$queries=['Following'=>'SELECT '.p_select().' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE '.$vis.$following.' ORDER BY p.publish_at DESC,p.id DESC LIMIT 13','Profile'=>'SELECT '.p_select().' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE '.$vis.' AND p.user_id='.$u.' ORDER BY IF(p.pinned_at IS NULL,p.publish_at,4294967295) DESC,p.id DESC LIMIT 13','Explore'=>'SELECT '.p_select().' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE '.$vis.' AND a.priv=0 AND p.audience=0 AND p.sensitive=0 ORDER BY p.publish_at DESC,p.id DESC LIMIT 13'];
foreach($queries as $name=>$sql){echo "\n$name EXPLAIN\n";print_r(q('EXPLAIN '.$sql)->fetchAll());$times=[];for($n=0;$n<30;$n++){$start=hrtime(true);q($sql)->fetchAll();$times[]=(hrtime(true)-$start)/1000000;}sort($times);echo 'SQL-only p95 ms: '.$times[28]."\n";}
echo "Seeded $posts posts and ".($posts*$comments)." comments. Run clean with same MV_SEED_RUN after testing.\n";
