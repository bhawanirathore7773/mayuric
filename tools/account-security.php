<?php
// Private operator CLI; no HTTP route, no automatic mutations. Explicit DB binding.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
ini_set('display_errors','0');
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
function err($m,$c=400){throw new RuntimeException($m,$c);}
try{
 $expected=$argv[1]??'';$command=$argv[2]??'';
 if(!preg_match('/^[a-zA-Z0-9_-]{1,64}$/D',$expected))throw new RuntimeException('Invalid DB');
 $root=realpath(getenv('MV_APP_DIR')?:dirname(__DIR__));if(!$root||!is_readable($root.'/config.php'))throw new RuntimeException('App config missing');
 require $root.'/config.php';if(DB_NAME!==$expected)throw new RuntimeException('DB mismatch');
 $db=new PDO('mysql:host='.DB_HOST.';dbname='.DB_NAME.';charset=utf8mb4',DB_USER,DB_PASS,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
 if(q('SELECT DATABASE()')->fetchColumn()!==$expected)throw new RuntimeException('DB mismatch');
 define('MAYURIC_AUTH',true);require $root.'/auth_security.php';
 if($command==='verify-audit'&&(count($argv)===3||count($argv)===5)){
  $checkpoint=null;
  if(count($argv)===5){$rows=filter_var($argv[3],FILTER_VALIDATE_INT,['options'=>['min_range'=>0]]);if($rows===false)throw new RuntimeException('Invalid checkpoint row count');$checkpoint=['rows'=>$rows,'head'=>$argv[4]];}
  echo json_encode(mv_audit_verify($checkpoint),JSON_THROW_ON_ERROR).PHP_EOL;exit;
 }
 if($command==='rewrap-phones'&&(count($argv)===5||count($argv)===6)){
  if(count($argv)===6&&$argv[5]!=='--apply')throw new RuntimeException('Invalid mode');
  $after=filter_var($argv[3],FILTER_VALIDATE_INT,['options'=>['min_range'=>0]]);$limit=filter_var($argv[4],FILTER_VALIDATE_INT,['options'=>['min_range'=>1,'max_range'=>500]]);
  if($after===false||$limit===false)throw new RuntimeException('Invalid batch');
  echo json_encode(mv_auth_rewrap_batch($after,$limit,count($argv)===6),JSON_THROW_ON_ERROR).PHP_EOL;exit;
 }
 if($command==='invalidate-name-cache'&&(count($argv)===3||count($argv)===4)){
  if(count($argv)===4&&$argv[3]!=='--apply')throw new RuntimeException('Invalid mode');
  echo json_encode(mv_auth_cache_invalidate(count($argv)===4),JSON_THROW_ON_ERROR).PHP_EOL;exit;
 }
 if($command==='purge-auth'&&(count($argv)===4||count($argv)===5)){
  if(count($argv)===5&&$argv[4]!=='--apply')throw new RuntimeException('Invalid mode');
  $limit=filter_var($argv[3],FILTER_VALIDATE_INT,['options'=>['min_range'=>1,'max_range'=>1000]]);
  if($limit===false)throw new RuntimeException('Invalid batch');
  echo json_encode(mv_auth_retention($limit,count($argv)===5),JSON_THROW_ON_ERROR).PHP_EOL;exit;
 }
 if($command!=='set-status'||count($argv)!==10||$argv[9]!=='--apply'||!ctype_digit($argv[3])||!ctype_digit($argv[4])||!ctype_digit($argv[6]))throw new RuntimeException('Usage');
 $features=$argv[7]==='-'?[]:explode(',',$argv[7]);
 echo json_encode(mv_account_set_status((int)$argv[4],$argv[5],(int)$argv[6]?:null,$features,$argv[8],(int)$argv[3]),JSON_THROW_ON_ERROR).PHP_EOL;
}catch(Throwable $e){if(isset($db)&&$db->inTransaction())$db->rollBack();fwrite(STDERR,"Account security command refused or failed.\n");exit(1);}
