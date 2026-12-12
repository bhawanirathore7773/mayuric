<?php
// Install outside public_html. No scheduler or production migration is installed.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
$mode=$argv[1]??'';
if(!in_array($mode,['--run-cleanup','--deleted-preview','--deleted-apply'],true))throw new RuntimeException('Usage: story-maintenance.php --run-cleanup [1-10] | --deleted-preview USER_ID | --deleted-apply USER_ID --confirm-frozen-deleted-account');
$root=getenv('MV_APP_DIR')?:dirname(__DIR__);
require $root.'/config.php';
if(!defined('DB_NAME')||getenv('MV_EXPECT_DB')!==DB_NAME)throw new RuntimeException('Set MV_EXPECT_DB to the exact approved database name; no changes made');
$db=new PDO('mysql:host='.DB_HOST.';dbname='.DB_NAME.';charset=utf8mb4',DB_USER,DB_PASS,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
if($db->query('SELECT DATABASE()')->fetchColumn()!==DB_NAME)throw new RuntimeException('Database target mismatch');
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
function err($m,$code=400){throw new RuntimeException($m,$code);}
define('MAYURIC_DB_RETRY',true);require $root.'/db_retry.php';
define('MAYURIC_MEDIA',true);require $root.'/legacy_media.php';
if(q("SELECT v FROM settings WHERE k='v15'")->fetchColumn()!=='1')throw new RuntimeException('Legacy v15 migration required; no cleanup performed');
if($mode==='--run-cleanup'){
 $raw=$argv[2]??'1';if(!ctype_digit($raw)||(int)$raw<1||(int)$raw>10)throw new RuntimeException('Batch count must be 1–10');
 for($i=0;$i<(int)$raw;$i++)echo json_encode(mv_story_cleanup_batch(),JSON_THROW_ON_ERROR).PHP_EOL;
 exit;
}
$raw=$argv[2]??'';if(!preg_match('/^[1-9][0-9]{0,9}$/D',$raw)||(int)$raw>4294967295)throw new RuntimeException('Invalid user ID');
$target=(int)$raw;
if($mode==='--deleted-preview'){echo json_encode(mv_story_deleted_preview($target),JSON_THROW_ON_ERROR).PHP_EOL;exit;}
if(($argv[3]??'')!=='--confirm-frozen-deleted-account')throw new RuntimeException('Explicit confirmation required; freeze external account lifecycle and never recycle IDs');
echo json_encode(mv_story_deleted_batch($target),JSON_THROW_ON_ERROR).PHP_EOL;
