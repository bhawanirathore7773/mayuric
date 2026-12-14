<?php
// Included only by the guarded disposable performance runner.
if(PHP_SAPI!=='cli'||getenv('MV_STAGING_CONFIRM')!=='YES'||q('SELECT DATABASE()')->fetchColumn()!=='mayuric_ci')throw new RuntimeException('Disposable benchmark only');
function rb_call($req){
 $proc=proc_open([PHP_BINARY,__DIR__.'/reels-benchmark-worker.php'],[['pipe','r'],['pipe','w'],['pipe','w']],$pipes);
 if(!is_resource($proc))throw new RuntimeException('Benchmark worker unavailable');
 fwrite($pipes[0],json_encode($req,JSON_THROW_ON_ERROR));fclose($pipes[0]);
 $raw=stream_get_contents($pipes[1]);fclose($pipes[1]);$stderr=stream_get_contents($pipes[2]);fclose($pipes[2]);$exit=proc_close($proc);
 if($exit!==0||$stderr!=='')throw new RuntimeException('Benchmark worker failed: '.$stderr);
 $result=json_decode($raw,true,512,JSON_THROW_ON_ERROR);if($result['status']!==($req['expected']??200))throw new RuntimeException($req['action'].' benchmark status '.$result['status'].' '.json_encode($result['data']));
 return $result;
}
function rb_report($label,$version,$samples){
 $times=array_column($samples,'ms');sort($times);$n=count($times);
 $result=['action'=>$label,'version'=>$version,'rounds'=>$n,'p50_ms'=>round($times[(int)ceil($n*.5)-1],3),'p95_ms'=>round($times[(int)ceil($n*.95)-1],3),'max_queries'=>max(array_column($samples,'queries')),'peak_php_bytes'=>max(array_column($samples,'peak_bytes'))];
 echo 'BENCH_REELS '.json_encode($result,JSON_THROW_ON_ERROR).PHP_EOL;
 foreach($samples[0]['plans'] as $plan)echo 'PLAN_REELS '.json_encode(['action'=>$label,'version'=>$version]+$plan,JSON_THROW_ON_ERROR).PHP_EOL;
 return $result;
}
$baseline=getenv('MV_REEL_BENCH_BASELINE');$versions=$baseline?['before','after']:['after'];
$benchOwner=10013;$benchPost=q('SELECT id,pk FROM mv_posts WHERE user_id=? AND audience=0 AND `sensitive`=0 ORDER BY id LIMIT 1',[$benchOwner])->fetch();
$mediaDir=sys_get_temp_dir().'/mv-reels-bench-'.bin2hex(random_bytes(12));if(!mkdir($mediaDir,0700))throw new RuntimeException('Benchmark temp dir unavailable');
$mediaFile=$mediaDir.'/'.str_repeat('d',32).'.mp4';
$blob=str_repeat('0123456789abcdef',524288);if(file_put_contents($mediaFile,$blob)!==strlen($blob))throw new RuntimeException('Benchmark file unavailable');unset($blob);
$summaries=[];$baselineStats=q('SELECT impressions,plays,watch_ms,watch_ratio_ppm,completed,replay_sessions,replays,updated FROM mv_post_reel_stats WHERE post_id=?',[$benchPost['id']])->fetch();
try{
 foreach($versions as $version){
  $results=[];$benchUid=10011;
  // Each version gets the same legitimate 10-start/12-per-minute budget.
  // Reset only this synthetic viewer's discovery rate bucket between versions.
  q('DELETE FROM mv_rate_windows WHERE bucket=?',[hash('sha256','60:postdiscovery:'.$benchUid)]);
  q('DELETE FROM mv_post_discovery WHERE user_id=?',[$benchUid]);
  // Warm up one read; samples are server-side dispatcher timings, including rate checks.
  rb_call(['version'=>$version,'uid'=>$benchUid,'action'=>'p_user','query'=>['u'=>'reelbench10013','kind'=>'reels']]);
  for($round=0;$round<5;$round++){
   $common=['version'=>$version,'uid'=>$benchUid,'plan'=>$round===0];
   $feed=rb_call($common+['action'=>'p_reels_start','body'=>[]]);$results['feed_start'][]=$feed;
   $page=rb_call($common+['action'=>'p_reels','query'=>['cursor'=>$feed['data']['cursor']]]);$results['feed_page'][]=$page;
   check(count($page['data']['items'])>0&&count($page['data']['items'])<=12,'Benchmark feed page bounded and nonempty');
   $grid=rb_call($common+['action'=>'p_user','query'=>['u'=>'reelbench10013','kind'=>'reels']]);$results['profile_grid'][]=$grid;
   check(count($grid['data']['items'])===12,'Benchmark profile page contains 12 Reels');
   $explore=rb_call($common+['action'=>'p_reel_explore_start','body'=>[]]);$results['explore_start'][]=$explore;
   $ep=rb_call($common+['action'=>'p_reel_explore','query'=>['cursor'=>$explore['data']['cursor']]]);$results['explore_grid'][]=$ep;
   check(count($ep['data']['items'])>0&&count($ep['data']['items'])<=12,'Benchmark Explore page bounded');
   $eventSession=bin2hex(random_bytes(16));$rows=[];
   for($i=0;$i<20;$i++)$rows[]=['pk'=>$benchPost['pk'],'type'=>'impression','key'=>bin2hex(random_bytes(16)),'session'=>$eventSession];
   $eventReq=$common+['action'=>'p_reel_events','body'=>['generation'=>0,'session'=>$eventSession,'rows'=>$rows]];
   $prior=(int)q('SELECT impressions FROM mv_post_reel_stats WHERE post_id=?',[$benchPost['id']])->fetchColumn();
   $event=rb_call($eventReq);$results['event_batch_20'][]=$event;
   check($event['data']['accepted']===20&&(int)q('SELECT impressions FROM mv_post_reel_stats WHERE post_id=?',[$benchPost['id']])->fetchColumn()===$prior+20,'Twenty fresh events credit exactly twenty impressions');
   rb_call(array_replace($eventReq,['plan'=>false]));
   check((int)q('SELECT impressions FROM mv_post_reel_stats WHERE post_id=?',[$benchPost['id']])->fetchColumn()===$prior+20,'Retry credits no duplicate impressions');
   $session=bin2hex(random_bytes(16));q('INSERT INTO mv_post_reel_watches(session_key,user_id,post_id,generation,duration_ms,created,updated) VALUES(?,?,?,0,10000,UNIX_TIMESTAMP()-2,UNIX_TIMESTAMP()-2)',[$session,$benchUid,$benchPost['id']]);
   $watch=rb_call($common+['action'=>'p_reel_watch','body'=>['session'=>$session,'generation'=>0,'seq'=>1,'watch_ms'=>1000]]);$results['watch_ingest'][]=$watch;
   check($watch['data']['watch_ms']===1000,'Watch sample persisted');
   $range=rb_call($common+['action'=>'p_media','query'=>['pk'=>$benchPost['pk'],'pos'=>'0','v'=>'feed','account'=>(string)$benchUid,'reel'=>'1'],'private'=>$mediaDir,'range'=>'bytes=0-65535','expected'=>206]);$results['range_64k'][]=$range;
   check($range['data']['bytes']===65536&&$range['data']['sha256']===hash('sha256',str_repeat('0123456789abcdef',4096)),'Actual Range handler returns exact bytes');
   // Restore sample-only rows and counters so the next round/version sees the same corpus.
   $eventKeys=array_column($rows,'key');$placeholders=implode(',',array_fill(0,count($eventKeys),'?'));
   q('DELETE FROM mv_post_reel_events WHERE user_id=? AND event_key IN ('.$placeholders.')',array_merge([$benchUid],$eventKeys));
   q('DELETE FROM mv_post_reel_watches WHERE session_key=? AND user_id=?',[$session,$benchUid]);
   q('UPDATE mv_post_reel_stats SET impressions=?,plays=?,watch_ms=?,watch_ratio_ppm=?,completed=?,replay_sessions=?,replays=?,updated=? WHERE post_id=?',array_merge(array_values($baselineStats),[$benchPost['id']]));
  }
  foreach($results as $label=>$samples)$summaries[$version][$label]=rb_report($label,$version,$samples);
  check($summaries[$version]['profile_grid']['max_queries']<=35,'Profile hydration query budget');
  check($summaries[$version]['explore_grid']['max_queries']<=60,'Explore hydration query budget');
  check($summaries[$version]['range_64k']['max_queries']<=20,'Range handler query budget');
 }
 if(isset($summaries['before'])){
  $saved=$summaries['before']['event_batch_20']['max_queries']-$summaries['after']['event_batch_20']['max_queries'];
  check($saved>=35,'Eliminate repeated event stats flag reads without changing idempotency');
  echo 'BENCH_REELS_COMPARE '.json_encode(['event_batch_query_reduction'=>$saved,'before'=>$summaries['before'],'after'=>$summaries['after']],JSON_THROW_ON_ERROR).PHP_EOL;
 }
}finally{@unlink($mediaFile);@rmdir($mediaDir);}
