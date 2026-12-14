<?php
// Operator-only, bounded one-Reel job. Install outside public_html.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
$mode=$argv[1]??'';$arg=$argv[2]??'';if(!($mode==='--check-capabilities'&&count($argv)===2)&&(count($argv)!==3||!($mode==='--generate'&&preg_match('/^[A-Za-z0-9]{11}$/D',$arg)||$mode==='--run-batch'&&ctype_digit($arg)&&(int)$arg>=1&&(int)$arg<=3)))throw new RuntimeException('Usage: php reel-variants.php --generate REEL_PK | --run-batch 1..3 | --check-capabilities');
$root=getenv('MV_APP_DIR')?:dirname(__DIR__);require $root.'/config.php';
if(!defined('DB_NAME')||getenv('MV_EXPECT_DB')!==DB_NAME)throw new RuntimeException('Set MV_EXPECT_DB to the approved database');
$db=new PDO('mysql:host='.DB_HOST.';dbname='.DB_NAME.';charset=utf8mb4',DB_USER,DB_PASS,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
if($db->query('SELECT DATABASE()')->fetchColumn()!==DB_NAME)throw new RuntimeException('Database target mismatch');
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
function err($m,$c=400){throw new RuntimeException($m,$c);}
define('MAYURIC_POSTS',true);require $root.'/posts.php';
if(!p_migration_ready()||!p_reels_enabled())throw new RuntimeException('V18 and enabled Reels required');
if($mode==='--check-capabilities'){$result=p_reel_capabilities_cli();echo json_encode($result,JSON_THROW_ON_ERROR).PHP_EOL;exit($result['avc_aac']&&$result['faststart']?0:1);}
if($mode==='--generate'){echo json_encode(['qualities'=>p_reel_make_variants($arg)],JSON_THROW_ON_ERROR).PHP_EOL;exit;}
if(!p_reel_variants_enabled()||!p_reel_renderer())throw new RuntimeException('Variant generation unavailable');
$lock='mv_reel_batch_'.substr(hash('sha256',DB_NAME),0,32);
if((int)q('SELECT GET_LOCK(?,0)',[$lock])->fetchColumn()!==1){echo "{\"busy\":true}\n";exit;}
try{
 q("INSERT IGNORE INTO settings(k,v) VALUES('mv_reel_scan','0')");
 $cursor=q("SELECT v FROM settings WHERE k='mv_reel_scan'")->fetchColumn();if(!ctype_digit((string)$cursor))throw new RuntimeException('Invalid rendition cursor');
 // Scan a bounded primary-key window, including currently ineligible posts.
 // Repeat from zero to pick up newly public or newly scheduled posts.
 $rows=q('SELECT recent.id,p.pk,m.file,CASE WHEN a.priv=0 AND p.audience=0 AND p.sensitive=0 AND '.p_vis(0).p_reel_filter().' THEN 1 ELSE 0 END eligible FROM (SELECT id FROM mv_posts WHERE id>? ORDER BY id LIMIT 50) recent JOIN mv_posts p ON p.id=recent.id LEFT JOIN users a ON a.id=p.user_id LEFT JOIN mv_post_media m ON m.post_id=p.id AND m.pos=0 ORDER BY recent.id',[$cursor])->fetchAll();
 $jobs=0;$scanned=0;$failures=0;$last=$cursor;$deadline=microtime(true)+90;
 foreach($rows as $row){
  if($jobs>=(int)$arg||microtime(true)>$deadline)break;
  $scanned++;$last=(string)$row['id'];
  if(!(int)$row['eligible']||!is_string($row['file'])||!str_ends_with($row['file'],'.mp4'))continue;
  $done=p_reel_variant_done($row['file']);if($done&&is_file($done))continue;
  $jobs++;try{p_reel_make_variants($row['pk'],$deadline);}catch(Throwable $ex){$failures++;error_log('Reel batch item failed: '.$ex->getMessage());}
 }
 if($scanned===count($rows)&&count($rows)<50)$last='0';
 q("UPDATE settings SET v=? WHERE k='mv_reel_scan'",[$last]);
 echo json_encode(['scanned'=>$scanned,'jobs'=>$jobs,'failures'=>$failures,'cursor'=>$last],JSON_THROW_ON_ERROR).PHP_EOL;
}finally{q('SELECT RELEASE_LOCK(?)',[$lock]);}
exit($failures?1:0);
