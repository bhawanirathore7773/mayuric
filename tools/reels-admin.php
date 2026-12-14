<?php
// CLI only; keep outside public_html. No web endpoint and no automatic deployment.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
$mode=$argv[1]??'';
if(!in_array($mode,['--daily','--storage','--storage-files','--reported','--qoe','--retention'],true))throw new RuntimeException('Usage: reels-admin.php --daily [days] | --storage [after_user_id] | --storage-files user_id [after_post_id] | --reported [days] | --qoe [days] | --retention [batches] [--apply]');
$root=getenv('MV_APP_DIR')?:dirname(__DIR__);require $root.'/config.php';
if(!defined('DB_NAME')||getenv('MV_EXPECT_DB')!==DB_NAME)throw new RuntimeException('Explicit database target required; no changes made');
$db=new PDO('mysql:host='.DB_HOST.';dbname='.DB_NAME.';charset=utf8mb4',DB_USER,DB_PASS,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
if($db->query('SELECT DATABASE()')->fetchColumn()!==DB_NAME)throw new RuntimeException('Database target mismatch');
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
function err($m,$code=400){throw new RuntimeException($m,$code);}
define('MAYURIC_POSTS',true);require $root.'/posts.php';
define('MAYURIC_RATE_LIMIT',true);require $root.'/rate_limit.php';
if(!p_migration_ready())throw new RuntimeException('Apply current Posts migration first');
function admin_num($raw,$min,$max){if(!is_string($raw)||!ctype_digit($raw)||strlen($raw)>18||(int)$raw<$min||(int)$raw>$max)throw new RuntimeException('Invalid numeric argument');return (int)$raw;}
function admin_out($data){echo json_encode($data,JSON_THROW_ON_ERROR|JSON_INVALID_UTF8_SUBSTITUTE).PHP_EOL;}
if($mode==='--retention'){
 $batches=admin_num($argv[2]??'1',1,10);$apply=($argv[3]??'')==='--apply';if(count($argv)>4||isset($argv[3])&&!$apply)throw new RuntimeException('Invalid retention options');
 if(!$apply){admin_out(['dry_run'=>true,'per_batch_candidates'=>p_reel_retention_run(false),'requested_batches'=>$batches]);exit;}
 for($i=0;$i<$batches;$i++){ $stats=p_reel_retention_run(true);admin_out(['dry_run'=>false,'busy'=>$stats===null,'deleted'=>$stats]);if($stats===null)break;}exit;
}
if($mode==='--storage-files'){
 if(count($argv)>4)throw new RuntimeException('Unexpected arguments');
 $owner=admin_num($argv[2]??'',1,PHP_INT_MAX);$after=admin_num($argv[3]??'0',0,PHP_INT_MAX);
 $rows=q('SELECT p.id,m.file,m.thumb,m.fullfile FROM mv_posts p JOIN mv_post_media m ON m.post_id=p.id AND m.pos=0 WHERE p.user_id=? AND p.id>?'.p_reel_filter().' ORDER BY p.id LIMIT 100',[$owner,$after])->fetchAll();
 $bytes=0;$variantBytes=0;$variantCount=0;$missing=0;$unique=[];$variantSeen=[];$next=$after;
 foreach($rows as $r){$next=(int)$r['id'];foreach(['file','thumb','fullfile'] as $k){$name=$r[$k];if(isset($unique[$name]))continue;$unique[$name]=true;try{$path=p_path($name);$size=is_file($path)?filesize($path):false;if($size===false)$missing++;else $bytes+=$size;}catch(Throwable $e){$missing++;}}
  if(!isset($variantSeen[$r['file']])){$variantSeen[$r['file']]=true;foreach(['low','medium'] as $quality){try{$path=p_reel_variant_available($r['file'],$quality);if($path){$size=filesize($path);if($size!==false){$variantBytes+=$size;$variantCount++;}}}catch(Throwable $e){$missing++;}}}
 }
 admin_out(['user_id'=>$owner,'reels_in_page'=>count($rows),'referenced_file_bytes'=>$bytes,'rendition_bytes'=>$variantBytes,'rendition_count'=>$variantCount,'total_referenced_bytes'=>$bytes+$variantBytes,'missing_or_invalid_files'=>$missing,'next_after_post_id'=>$next,'has_more'=>count($rows)===100,'scope'=>'Stored original videos, covers and existing low/medium renditions; excludes staged uploads and orphan files. Deduplicated within this page.']);exit;
}
if(count($argv)>3)throw new RuntimeException('Unexpected arguments');
if($mode==='--storage'){
 $after=admin_num($argv[2]??'0',0,PHP_INT_MAX);
 $rows=q('SELECT p.user_id,COUNT(*) reels,COALESCE(SUM(r.bytes),0) known_video_bytes,SUM(CASE WHEN r.post_id IS NULL THEN 1 ELSE 0 END) missing_metadata FROM mv_posts p LEFT JOIN mv_post_reel_meta r ON r.post_id=p.id WHERE p.user_id>?'.p_reel_filter().' GROUP BY p.user_id ORDER BY p.user_id LIMIT 51',[$after])->fetchAll();
 $more=count($rows)>50;if($more)array_pop($rows);$last=end($rows);admin_out(['rows'=>$rows,'next_after_user_id'=>$more?(int)$last['user_id']:null,'scope'=>'Stored video metadata only; includes archived and soft-deleted Reels until purged. Use --storage-files for original and cover bytes.']);exit;
}
$days=admin_num($argv[2]??'7',1,$mode==='--daily'?30:60);$day=intdiv((int)q('SELECT UNIX_TIMESTAMP()')->fetchColumn(),86400);$first=$day-$days+1;$start=$first*86400;$end=($day+1)*86400;
if($mode==='--daily'){
 $uploads=q('SELECT FLOOR(p.created/86400) day_no,COUNT(*) uploads FROM mv_posts p WHERE p.created>=? AND p.created<?'.p_reel_filter().' GROUP BY day_no',[$start,$end])->fetchAll();
 $plays=q('SELECT FLOOR(w.created/86400) day_no,COUNT(*) plays FROM mv_post_reel_watches w JOIN mv_posts p ON p.id=w.post_id WHERE w.created>=? AND w.created<? AND w.watch_ms>=250 AND w.user_id<>p.user_id GROUP BY day_no',[$start,$end])->fetchAll();
 $u=array_column($uploads,'uploads','day_no');$p=array_column($plays,'plays','day_no');$rows=[];for($i=$first;$i<=$day;$i++)$rows[]=['date'=>gmdate('Y-m-d',$i*86400),'uploads'=>(int)($u[$i]??0),'plays'=>(int)($p[$i]??0)];
 admin_out(['days'=>$days,'timezone'=>'UTC','rows'=>$rows,'scope'=>'Retained Reel posts and eligible recorded watch sessions, not lifetime public view counts.']);exit;
}
if($mode==='--reported'){
 $rows=q('SELECT p.pk,COUNT(*) reports,COUNT(DISTINCT CASE WHEN ru.act=1 THEN rp.reporter END) active_reporters,MAX(rp.created) latest_report,r.state review_state FROM mv_post_reports rp JOIN mv_posts p ON p.id=rp.target_id JOIN users ru ON ru.id=rp.reporter LEFT JOIN mv_post_review r ON r.target_type=0 AND r.target_id=p.id WHERE rp.target_type=0 AND rp.created>=? AND rp.created<? AND rp.reporter<>p.user_id'.p_reel_filter().' GROUP BY p.id,p.pk,r.state ORDER BY reports DESC,latest_report DESC,p.id DESC LIMIT 50',[$start,$end])->fetchAll();
 admin_out(['days'=>$days,'rows'=>$rows,'scope'=>'Operator-only report aggregates; no reporter identity or caption.']);exit;
}
$rows=q('SELECT quality,network,SUM(plays) plays,SUM(first_frames) first_frames,SUM(ttff_ms) ttff_ms,SUM(stalls) stalls,SUM(stall_ms) stall_ms,SUM(frames) frames,SUM(dropped) dropped FROM mv_post_reel_qoe WHERE day_no>=? AND day_no<=? GROUP BY quality,network ORDER BY quality,network',[$first,$day])->fetchAll();
foreach($rows as &$r){$r['avg_ttff_ms']=(int)$r['first_frames']?round($r['ttff_ms']/$r['first_frames'],1):null;$r['dropped_pct']=(int)$r['frames']?round(100*$r['dropped']/$r['frames'],2):null;$r['stalls_per_play']=(int)$r['plays']?round($r['stalls']/$r['plays'],3):null;}unset($r);
admin_out(['days'=>$days,'rows'=>$rows,'scope'=>'Aggregated client telemetry; not authoritative view counts.']);
