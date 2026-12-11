<?php
// CLI only. Install outside public_html. No cron is installed by this file.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
if(($argv[1]??'')!=='--run-cleanup')throw new RuntimeException('Usage: php posts-maintenance.php --run-cleanup [batches=1]');
$root=getenv('MV_APP_DIR')?:dirname(__DIR__);
require $root.'/config.php';
if(!defined('DB_NAME')||getenv('MV_EXPECT_DB')!==DB_NAME)throw new RuntimeException('Set MV_EXPECT_DB to the exact approved database name; no changes made');
$db=new PDO('mysql:host='.DB_HOST.';dbname='.DB_NAME.';charset=utf8mb4',DB_USER,DB_PASS,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
if($db->query('SELECT DATABASE()')->fetchColumn()!==DB_NAME)throw new RuntimeException('Database target mismatch');
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
function err($m,$code=400){throw new RuntimeException($m,$code);}
define('MAYURIC_POSTS',true);require $root.'/posts.php';
define('MAYURIC_RATE_LIMIT',true);require $root.'/rate_limit.php';
if(q("SELECT v FROM settings WHERE k='mv_posts_v15'")->fetchColumn()!=='1')throw new RuntimeException('Apply V15 migration first; no cleanup performed');
$raw=$argv[2]??'1';if(!ctype_digit($raw)||(int)$raw<1||(int)$raw>10)throw new RuntimeException('Batch count must be 1–10');$batches=(int)$raw;
for($i=0;$i<$batches;$i++){
 $stats=p_cleanup(true);if($stats===null){echo "Cleanup busy; skipped\n";break;}
 mv_rate_init();$stats['rate_buckets']=mv_rate_prune();
 $stats['gc_pending']=(int)q('SELECT COUNT(*) FROM mv_post_file_gc')->fetchColumn();
 echo json_encode($stats,JSON_THROW_ON_ERROR).PHP_EOL;
}
