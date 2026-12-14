<?php
// Actual dispatcher benchmark; never usable as a web endpoint or on a live DB.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
$dsn=getenv('MV_TEST_DSN');
if(getenv('MV_STAGING_CONFIRM')!=='YES'||!$dsn||!preg_match('/(?:^|;)dbname=mayuric_ci(?:;|$)/',$dsn))throw new RuntimeException('Disposable mayuric_ci required');
$db=new PDO($dsn,getenv('MV_TEST_DB_USER')?:'root',getenv('MV_TEST_DB_PASS')?:'',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
if($db->query('SELECT DATABASE()')->fetchColumn()!=='mayuric_ci')throw new RuntimeException('Wrong benchmark DB');
$req=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR);
$uid=(int)$req['uid'];$queries=0;$plans=[];$response=null;
function q($s,$p=[]){global $db,$queries,$plans,$req;$queries++;if(!empty($req['plan'])&&count($plans)<6&&preg_match('/^SELECT /i',$s)&&preg_match('/mv_post_(?:reel_events|reel_watches|media)|FROM mv_posts p JOIN users a/i',$s)&&!str_contains($s,'FOR UPDATE'))$plans[]=[$s,$p];$t=$db->prepare($s);$t->execute($p);return $t;}
function err($m,$code=400){throw new RuntimeException($m,$code);}
function out($data,$status=200){global $response;$response=['status'=>$status,'data'=>$data];exit;}
function finish($data){out($data);}
function push_to($uid){}
define('MAYURIC_POSTS',true);define('MAYURIC_RATE_LIMIT',true);
$source=__DIR__.'/../posts.php';
if($req['version']==='before'){
 $source=realpath(getenv('MV_REEL_BENCH_BASELINE')?:'');
 if(!$source||dirname($source)!==realpath(__DIR__.'/..')||basename($source)!=='posts-benchmark-baseline.php')throw new RuntimeException('Pinned local baseline required');
}
require $source;require __DIR__.'/../rate_limit.php';
if(!empty($req['private']))define('POST_PRIVATE_DIR',$req['private']);
$_GET=$req['query']??[];$_POST=[];if(isset($req['range']))$_SERVER['HTTP_RANGE']=$req['range'];
$start=hrtime(true);ob_start();
register_shutdown_function(function()use($start){
 global $db,$queries,$plans,$response;
 $elapsed=(hrtime(true)-$start)/1e6;$bytes=ob_get_clean();$count=$queries;$peak=memory_get_peak_usage(true);
 if($db->inTransaction())$db->rollBack();
 $explain=[];foreach($plans as [$s,$p]){try{$stmt=$db->prepare('EXPLAIN '.$s);$stmt->execute($p);$explain[]=['sql_sha256'=>hash('sha256',$s),'tables'=>array_map(fn($r)=>array_intersect_key($r,array_flip(['table','type','key','rows','Extra'])),$stmt->fetchAll())];}catch(Throwable $e){$explain[]=['error'=>'EXPLAIN failed'];}}
 if($response===null)$response=['status'=>http_response_code()?:200,'data'=>['bytes'=>strlen($bytes),'sha256'=>hash('sha256',$bytes)]];
 echo json_encode($response+['ms'=>$elapsed,'queries'=>$count,'peak_bytes'=>$peak,'plans'=>$explain],JSON_THROW_ON_ERROR).PHP_EOL;
});
try{posts_action($req['action'],$req['body']??[],isset($req['body']));err('Handler returned',500);}
catch(Throwable $e){if($db->inTransaction())$db->rollBack();out(['error'=>$e->getMessage()],$e instanceof PDOException?500:((int)$e->getCode()>=400?(int)$e->getCode():500));}
