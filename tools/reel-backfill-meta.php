<?php
// Private operator CLI. Each invocation scans at most 50 posts; resume from next_after.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
ini_set('display_errors','0');ini_set('log_errors','0');
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
function err($m,$c=400){throw new RuntimeException('Operation failed',$c);}
$fast=($argv[1]??'')==='--faststart';$raw=$argv[$fast?2:1]??'';if(count($argv)!==($fast?3:2)||!preg_match('/^(?:0|[1-9][0-9]{0,18})$/D',$raw)||filter_var($raw,FILTER_VALIDATE_INT)===false){fwrite(STDERR,"Usage: php reel-backfill-meta.php [--faststart] AFTER_ID (start at 0)\n");exit(2);}
$level=ob_get_level();ob_start();
try{
 $root=realpath(getenv('MV_APP_DIR')?:dirname(__DIR__));if(!$root)throw new RuntimeException();
 require $root.'/config.php';
 if(!defined('DB_NAME')||getenv('MV_EXPECT_DB')!==DB_NAME)throw new RuntimeException();
 define('MAYURIC_POSTS',true);require $root.'/posts.php';
 while(ob_get_level()>$level)ob_end_clean();ini_set('display_errors','0');ini_set('log_errors','0');
 $db=new PDO('mysql:host='.DB_HOST.';dbname='.DB_NAME.';charset=utf8mb4',DB_USER,DB_PASS,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
 if(q('SELECT DATABASE()')->fetchColumn()!==DB_NAME||!p_migration_ready())throw new RuntimeException();
 $lock='mv_reel_meta_'.substr(hash('sha256',DB_NAME),0,32);if((int)q('SELECT GET_LOCK(?,0)',[$lock])->fetchColumn()!==1){echo "{\"busy\":true}\n";exit;}
 try{
  $ids=q('SELECT id FROM mv_posts WHERE id>? ORDER BY id LIMIT 50',[$raw])->fetchAll(PDO::FETCH_COLUMN);$last=$raw;$scanned=0;$written=0;$skipped=0;$rewritten=0;$already=0;$deadline=microtime(true)+10;
  foreach($ids as $id){if(microtime(true)>$deadline)break;
   $db->beginTransaction();
   try{$row=q('SELECT id FROM mv_posts WHERE id=? FOR UPDATE',[$id])->fetchColumn();$name=$row?q('SELECT m.file FROM mv_posts p JOIN mv_post_media m ON m.post_id=p.id AND m.pos=0 WHERE p.id=? AND p.deleted_at IS NULL '.($fast?'':' AND NOT EXISTS(SELECT 1 FROM mv_post_reel_meta r WHERE r.post_id=p.id)').p_reel_filter(),[$id])->fetchColumn():false;if(is_string($name)){if($fast){$result=p_reel_faststart(p_path($name),min(2.0,max(.1,$deadline-microtime(true))));if($result==='rewritten')$rewritten++;elseif($result==='already')$already++;else $skipped++;}if(p_reel_meta_store($id,$name))$written++;elseif(!$fast)$skipped++;}else $skipped++;$db->commit();}
   catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
   $last=(string)$id;$scanned++;
  }
  echo json_encode(['scanned'=>$scanned,'written'=>$written,'skipped'=>$skipped,'rewritten'=>$rewritten,'already'=>$already,'next_after'=>$last,'done'=>$scanned===count($ids)&&count($ids)<50],JSON_THROW_ON_ERROR).PHP_EOL;
 }finally{q('SELECT RELEASE_LOCK(?)',[$lock]);}
}catch(Throwable $e){while(ob_get_level()>$level)ob_end_clean();fwrite(STDERR,"Metadata backfill failed; verify target and rerun from last saved checkpoint.\n");exit(1);}
