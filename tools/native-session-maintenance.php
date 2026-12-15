<?php
// Private CLI only; explicit database binding; dry run by default.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
ini_set('display_errors','0');
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
function err($m,$c=400){throw new RuntimeException($m,$c);}
try{
 $expected=$argv[1]??'';$raw=$argv[2]??'25';$apply=($argv[3]??'')==='--apply';
 if(!preg_match('/^[A-Za-z0-9_-]{1,64}$/D',$expected)||!ctype_digit($raw)||(int)$raw<1||(int)$raw>100||count($argv)>4||(count($argv)===4&&!$apply))throw new RuntimeException('Usage: php native-session-maintenance.php EXPECTED_DB [1..100] [--apply]');
 $root=realpath(getenv('MV_APP_DIR')?:dirname(__DIR__));if(!$root||!is_readable($root.'/config.php'))throw new RuntimeException('App config missing');
 require $root.'/config.php';if(!defined('DB_NAME')||DB_NAME!==$expected)throw new RuntimeException('Database mismatch');
 $db=new PDO('mysql:host='.DB_HOST.';dbname='.DB_NAME.';charset=utf8mb4',DB_USER,DB_PASS,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
 if(q('SELECT DATABASE()')->fetchColumn()!==$expected)throw new RuntimeException('Database mismatch');
 define('MAYURIC_AUTH',true);require $root.'/auth_security.php';
 define('MAYURIC_NATIVE_INTERNAL',true);require $root.'/native_auth.php';
 // Never initialize new tables during maintenance, including dry run.
 q('SELECT sid FROM mv_native_sessions LIMIT 0');q('SELECT h FROM mv_native_refresh LIMIT 0');q('SELECT h FROM tokens LIMIT 0');
 echo json_encode(mv_native_cleanup((int)$raw,$apply),JSON_THROW_ON_ERROR).PHP_EOL;
}catch(Throwable $e){fwrite(STDERR,"Native maintenance refused or failed; verify target and initialized schema.\n");exit(1);}
