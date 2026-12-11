<?php
// Run only after the existing account-removal process has deleted the user row.
// CLI only; never put this script under public_html.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
if(($argv[1]??'')!=='--confirm-deleted-user'||!ctype_digit($argv[2]??'')||(int)$argv[2]<1)throw new RuntimeException('Usage: php posts-deleted-user.php --confirm-deleted-user USER_ID');
$target=(int)$argv[2];$root=getenv('MV_APP_DIR')?:dirname(__DIR__);require $root.'/config.php';
if(!defined('DB_NAME')||getenv('MV_EXPECT_DB')!==DB_NAME)throw new RuntimeException('Set MV_EXPECT_DB to the exact approved database name; no changes made');
$db=new PDO('mysql:host='.DB_HOST.';dbname='.DB_NAME.';charset=utf8mb4',DB_USER,DB_PASS,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
if($db->query('SELECT DATABASE()')->fetchColumn()!==DB_NAME)throw new RuntimeException('Database target mismatch');
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
define('MAYURIC_POSTS',true);require $root.'/posts.php';
// Refuse to delete active accounts; the operator must quiesce account creation
// and deletion during this cleanup. Numeric IDs must never be recycled.
if(q("SELECT v FROM settings WHERE k='mv_posts_v17'")->fetchColumn()!=='1')throw new RuntimeException('Apply Posts v17 migration before cleanup');
p_deleted_account_cleanup($target);
echo "Deleted-user post cleanup complete. Moderation audit logs are retained for review.\n";
