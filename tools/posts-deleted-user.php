<?php
// Run only after the existing account-removal process has deleted the user row.
// CLI only; never put this script under public_html.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
$mode=$argv[1]??'';$raw=$argv[2]??'';
$batch=in_array($mode,['--scan-deleted-users','--reconcile-deleted-users'],true);
if(count($argv)!==3||!in_array($mode,['--preview-deleted-user','--confirm-deleted-user','--scan-deleted-users','--reconcile-deleted-users'],true)||!preg_match($batch?'/^(?:0|[1-9][0-9]{0,18})$/D':'/^[1-9][0-9]{0,18}$/D',$raw)||filter_var($raw,FILTER_VALIDATE_INT)===false)throw new RuntimeException('Usage: php posts-deleted-user.php --preview-deleted-user|--confirm-deleted-user USER_ID or --scan-deleted-users|--reconcile-deleted-users AFTER_ID');
if(in_array($mode,['--confirm-deleted-user','--reconcile-deleted-users'],true)&&getenv('MV_ACCOUNT_WRITES_FROZEN')!=='YES')throw new RuntimeException('Explicit maintenance write-freeze confirmation required; no changes made');
$target=(int)$raw;$root=getenv('MV_APP_DIR')?:dirname(__DIR__);require $root.'/config.php';
if(!defined('DB_NAME')||getenv('MV_EXPECT_DB')!==DB_NAME)throw new RuntimeException('Set MV_EXPECT_DB to the exact approved database name; no changes made');
$db=new PDO('mysql:host='.DB_HOST.';dbname='.DB_NAME.';charset=utf8mb4',DB_USER,DB_PASS,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
if($db->query('SELECT DATABASE()')->fetchColumn()!==DB_NAME)throw new RuntimeException('Database target mismatch');
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
define('MAYURIC_POSTS',true);require $root.'/posts.php';
// Refuse to delete active accounts; the operator must quiesce account creation
// and deletion during this cleanup. Numeric IDs must never be recycled.
if(!p_migration_ready())throw new RuntimeException('Apply current Posts migration before cleanup');
if($batch){
 $ids=p_deleted_account_candidates($target,25);$apply=$mode==='--reconcile-deleted-users';$completed=[];
 foreach($ids as $id){if($apply){p_deleted_account_cleanup($id);$completed[]=$id;}}
 echo json_encode(['dry_run'=>!$apply,'candidate_ids'=>$ids,'completed_ids'=>$completed,'next_after_id'=>$ids?end($ids):$target,'limit'=>25,'legacy_data_not_in_scope'=>true],JSON_THROW_ON_ERROR).PHP_EOL;exit;
}
if($mode==='--preview-deleted-user'){echo json_encode(p_deleted_account_preview($target),JSON_THROW_ON_ERROR|JSON_PRETTY_PRINT).PHP_EOL;exit;}
p_deleted_account_cleanup($target);
echo "Deleted-user post cleanup complete. Moderation audit logs are retained for review.\n";
