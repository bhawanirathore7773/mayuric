<?php
// CLI only. Install outside public_html. No cron is installed by this file.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
if(!in_array($argv[1]??'',['--run-cleanup','--reel-qoe','--reel-hash-backfill','--reel-retention'],true))throw new RuntimeException('Usage: php posts-maintenance.php --run-cleanup [batches=1] [--apply] or --reel-qoe [days=7] or --reel-hash-backfill [after_id=0] [--apply] or --reel-retention [batches=1] [--apply]');
$root=getenv('MV_APP_DIR')?:dirname(__DIR__);
require $root.'/config.php';
if(!defined('DB_NAME')||getenv('MV_EXPECT_DB')!==DB_NAME)throw new RuntimeException('Set MV_EXPECT_DB to the exact approved database name; no changes made');
$db=new PDO('mysql:host='.DB_HOST.';dbname='.DB_NAME.';charset=utf8mb4',DB_USER,DB_PASS,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
if($db->query('SELECT DATABASE()')->fetchColumn()!==DB_NAME)throw new RuntimeException('Database target mismatch');
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
function err($m,$code=400){throw new RuntimeException($m,$code);}
define('MAYURIC_POSTS',true);require $root.'/posts.php';
define('MAYURIC_RATE_LIMIT',true);require $root.'/rate_limit.php';
if(!p_migration_ready())throw new RuntimeException('Apply current Posts migration first; no cleanup performed');
if($argv[1]==='--reel-hash-backfill'){
 $raw=$argv[2]??'0';$apply=($argv[3]??'')==='--apply';if(!ctype_digit($raw)||strlen($raw)>18||isset($argv[3])&&!$apply)throw new RuntimeException('Invalid backfill cursor or apply flag');
 $rows=q('SELECT p.id FROM mv_posts p LEFT JOIN mv_post_reel_meta r ON r.post_id=p.id WHERE p.id>? AND (r.content_sha256 IS NULL)'.p_reel_filter().' ORDER BY p.id LIMIT 25',[$raw])->fetchAll();
 $updated=0;$skipped=0;$next=$raw;
 foreach($rows as $row){$id=$row['id'];$next=(string)$id;if(!$apply)continue;
  try{$db->beginTransaction();$media=q('SELECT m.file,m.w,m.h FROM mv_posts p JOIN mv_post_media m ON m.post_id=p.id AND m.pos=0 LEFT JOIN mv_post_reel_meta r ON r.post_id=p.id WHERE p.id=? AND r.content_sha256 IS NULL'.p_reel_filter().' FOR UPDATE',[$id])->fetch();if($media&&p_reel_meta_store($id,$media['file'],(int)$media['w'],(int)$media['h']))$updated++;else $skipped++;$db->commit();}
  catch(Throwable $e){if($db->inTransaction())$db->rollBack();$skipped++;}
 }
 echo json_encode(['dry_run'=>!$apply,'candidates'=>count($rows),'updated'=>$updated,'skipped'=>$skipped,'next_after_id'=>$next],JSON_THROW_ON_ERROR).PHP_EOL;exit;
}
if($argv[1]==='--reel-qoe'){
 $raw=$argv[2]??'7';if(!ctype_digit($raw)||(int)$raw<1||(int)$raw>60)throw new RuntimeException('Days must be 1–60');
 $rows=q('SELECT day_no,quality,network,plays,first_frames,ttff_ms,stalls,stall_ms,frames,dropped FROM mv_post_reel_qoe WHERE day_no>=? ORDER BY day_no DESC,quality,network LIMIT 720',[intdiv(time(),86400)-(int)$raw+1])->fetchAll();
 foreach($rows as &$r){$r['day']=gmdate('Y-m-d',(int)$r['day_no']*86400);unset($r['day_no']);$r['avg_ttff_ms']=(int)$r['first_frames']?round($r['ttff_ms']/$r['first_frames'],1):null;$r['dropped_pct']=(int)$r['frames']?round(100*$r['dropped']/$r['frames'],2):null;}unset($r);
 echo json_encode(['window_days'=>(int)$raw,'rows'=>$rows],JSON_THROW_ON_ERROR).PHP_EOL;exit;
}
$raw=$argv[2]??'1';$apply=($argv[3]??'')==='--apply';if(!ctype_digit($raw)||(int)$raw<1||(int)$raw>10||isset($argv[3])&&!$apply||count($argv)>4)throw new RuntimeException('Batch count must be 1–10; optional --apply');$batches=(int)$raw;
if(!$apply){echo json_encode(['dry_run'=>true,'per_batch_retention_candidates'=>p_reel_retention_run(false),'requested_batches'=>$batches,'scope'=>$argv[1],'note'=>'Preview only; full cleanup also handles expired drafts, uploads, stages, posts and queued files.'],JSON_THROW_ON_ERROR).PHP_EOL;exit;}
if($argv[1]==='--reel-retention'){for($i=0;$i<$batches;$i++){ $stats=p_reel_retention_run(true);if($stats===null){echo "Cleanup busy; skipped\n";break;}echo json_encode(['dry_run'=>false,'deleted'=>$stats],JSON_THROW_ON_ERROR).PHP_EOL;}exit;}
for($i=0;$i<$batches;$i++){
 $stats=p_cleanup(true);if($stats===null){echo "Cleanup busy; skipped\n";break;}
 mv_rate_init();$stats['rate_buckets']=mv_rate_prune();
 $stats['gc_pending']=(int)q('SELECT COUNT(*) FROM mv_post_file_gc')->fetchColumn();
 echo json_encode($stats,JSON_THROW_ON_ERROR).PHP_EOL;
}
