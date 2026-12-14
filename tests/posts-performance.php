<?php
// Disposable CI database ONLY, after posts-db-smoke.php. No external requests.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
$dsn=getenv('MV_TEST_DSN');
if(getenv('MV_STAGING_CONFIRM')!=='YES'||!$dsn||!preg_match('/(?:^|;)dbname=mayuric_ci(?:;|$)/',$dsn))throw new RuntimeException('Disposable mayuric_ci required');
$db=new PDO($dsn,getenv('MV_TEST_DB_USER')?:'root',getenv('MV_TEST_DB_PASS')?:'',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
$queries=0;$lastPlan=null;$reelPlans=[];
function q($s,$p=[]){global $db,$queries,$lastPlan,$reelPlans;$queries++;if(str_contains($s,'SELECT p.id,p.pk,p.user_id,p.publish_at,p.like_c')&&count($reelPlans)<8)$reelPlans[]=[$s,$p];if(strpos($s,' sort_value FROM mv_posts')!==false)$lastPlan=[$s,$p];$t=$db->prepare($s);$t->execute($p);return $t;}
function err($m,$code=400){throw new RuntimeException($m,$code);}
function check($v,$label){if(!$v)throw new RuntimeException($label);echo "PASS $label\n";}
define('MAYURIC_POSTS',true);require __DIR__.'/../posts.php';
posts_init();posts_init();
check(q("SELECT v FROM settings WHERE k='mv_posts_v13'")->fetchColumn()==='1','V13 performance migration');
check((int)q("SELECT COUNT(DISTINCT CONCAT(table_name,':',index_name)) FROM information_schema.statistics WHERE table_schema=DATABASE() AND ((table_name='mv_posts' AND index_name IN ('active_timeline','deleted_expiry','owner_created')) OR (table_name IN ('mv_post_media','mv_post_stage') AND index_name IN ('gc_file','gc_thumb','gc_fullfile')) OR (table_name='mv_post_comments' AND index_name='author_posts') OR (table_name='mv_post_views' AND index_name='viewer_posts') OR (table_name='mv_post_votes' AND index_name='voter_posts'))")->fetchColumn()===12,'all 12 additive performance indexes installed');
$viewer=10001;$a=10002;$b=10003;$private=10004;$blocked=10005;
foreach([$viewer,$a,$b,$private,$blocked] as $id)q('INSERT INTO users(id,username,name,avatar,priv) VALUES(?,?,?,?,?)',[$id,'bench'.$id,'Benchmark','',$id===$private?1:0]);
q('INSERT INTO follows VALUES(?,?,1),(?,?,1),(?,?,1)',[$viewer,$a,$viewer,$b,$viewer,$blocked]);q('INSERT INTO blocks VALUES(?,?)',[$blocked,$viewer]);
$now=time()-60;$n=(int)(getenv('MV_BENCH_POSTS')?:3000);if(!in_array($n,[3000,100000],true))throw new RuntimeException('Use 3000 or 100000 benchmark posts');
$db->beginTransaction();
try{
 for($i=0;$i<$n;$i+=500){
  $vals=[];$args=[];
  for($j=$i;$j<min($n,$i+500);$j++){
   $owner=[$a,$b,$private,$blocked][$j%4];$t=$now-intdiv($j,8);$vals[]='(?,?,?,?,?,?,?,?)';
   array_push($args,sprintf('B%010d',$j),$owner,bin2hex(random_bytes(16)),'Benchmark post '.$j,$t,$t,$j%11===0?1:0,$j%17===0?1:0);
  }
  q('INSERT INTO mv_posts(pk,user_id,client_key,caption,created,publish_at,audience,archived) VALUES '.implode(',',$vals),$args);
 }
 $top=q('SELECT id FROM mv_posts WHERE user_id IN (?,?) ORDER BY publish_at DESC,id DESC LIMIT 36',[$a,$b])->fetchAll(PDO::FETCH_COLUMN);
 foreach($top as $id){
  $file=bin2hex(random_bytes(16)).'.jpg';
  q('INSERT INTO mv_post_media(post_id,pos,kind,file,thumb,fullfile,w,h,alt) VALUES(?,0,0,?,?,?,1080,1080,?)',[$id,$file,$file,$file,'fixture photo']);
  q('INSERT INTO mv_post_options(post_id,pos,label,ends,votes) VALUES(?,0,?,UNIX_TIMESTAMP()+86400,1),(?,1,?,UNIX_TIMESTAMP()+86400,0)',[$id,'A',$id,'B']);
  q('INSERT INTO mv_post_reacts VALUES(?,?,1)',[$id,$viewer]);
  q('INSERT INTO mv_post_saves VALUES(?,?,UNIX_TIMESTAMP())',[$viewer,$id]);
  q('INSERT INTO mv_post_votes VALUES(?,?,0)',[$id,$viewer]);
  q('INSERT INTO mv_post_remix_prefs VALUES(?,1)',[$id]);
 }
 $db->commit();
}catch(Throwable $e){$db->rollBack();throw $e;}
function metric($action,$params,$viewer,$rounds=25){
 global $queries,$lastPlan,$n;
 $_GET=$params;$warm=p_feed_page($action,$viewer);$times=[];$counts=[];$bytes=0;
 for($i=0;$i<$rounds;$i++){
  $queries=0;$t=hrtime(true);$r=p_feed_page($action,$viewer);$times[]=(hrtime(true)-$t)/1e6;$counts[]=$queries;
  $bytes=max($bytes,strlen(json_encode($r,JSON_THROW_ON_ERROR)));if(count($r['items'])!==count($warm['items']))throw new RuntimeException('Unstable fixture page');
 }
 sort($times);$metrics=['action'=>$action,'posts'=>$n,'rounds'=>$rounds,'p50_ms'=>round($times[(int)ceil($rounds*.5)-1],3),'p95_ms'=>round($times[(int)ceil($rounds*.95)-1],3),'max_queries'=>max($counts),'max_json_bytes'=>$bytes,'peak_php_bytes'=>memory_get_peak_usage(true)];
 echo 'BENCH '.json_encode($metrics,JSON_THROW_ON_ERROR).PHP_EOL;
 if($lastPlan){[$sql,$args]=$lastPlan;$plan=q('EXPLAIN '.$sql,$args)->fetchAll();foreach($plan as $row)if(($row['table']??'')==='p')echo 'PLAN '.json_encode(['action'=>$action,'key'=>$row['key'],'rows'=>$row['rows'],'extra'=>$row['Extra']],JSON_THROW_ON_ERROR).PHP_EOL;}
 check(max($counts)<=10,'bounded feed query count '.$action);check($bytes<100000,'bounded fixture JSON '.$action);
 return $warm;
}
$first=metric('p_feed',[],$viewer);
check(count($first['items'])===12&&$first['cursor']!==null,'feed first page capped at twelve');
check(!array_filter($first['items'],fn($r)=>!in_array($r['username'],['bench10002','bench10003'],true)),'optimized following excludes blocked/private nonfollowers');
$second=metric('p_feed',['cursor'=>$first['cursor']],$viewer);
check(!array_intersect(array_column($first['items'],'pk'),array_column($second['items'],'pk')),'keyset pagination no overlap on tied timestamps');
$walk=$first;$keys=[];$walkStart=hrtime(true);$maxQueries=0;while(count($keys)<500&&$walk['items']){
 foreach($walk['items'] as $item){if(isset($keys[$item['pk']]))throw new RuntimeException('Repeated keyset row');$keys[$item['pk']]=true;}
 if(!$walk['cursor'])break;$_GET=['cursor'=>$walk['cursor']];$queries=0;$walk=p_feed_page('p_feed',$viewer);$maxQueries=max($maxQueries,$queries);
}
check(count($keys)>=500&&$maxQueries<=10,'500-post sequential walk with bounded queries');echo 'BENCH '.json_encode(['action'=>'following_walk','seed_posts'=>$n,'rows'=>count($keys),'elapsed_ms'=>round((hrtime(true)-$walkStart)/1e6,3),'max_queries'=>$maxQueries],JSON_THROW_ON_ERROR).PHP_EOL;
check(p_cursor($now.':Missing0001')===[$now,PHP_INT_MAX],'removed cursor preserves timestamp boundary for client deduplication');
$explore=metric('p_explore',[],$viewer);
check(!array_filter($explore['items'],fn($r)=>in_array($r['username'],['bench10004','bench10005'],true)||(int)$r['audience']!==0),'optimized explore retains public privacy');
metric('p_user',['u'=>'bench10002'],$viewer);
$saved=metric('p_saved',[],$viewer);
check(count($saved['items'])===12&&!array_filter($saved['items'],fn($r)=>!$r['saved']||$r['reaction']!==1||$r['vote']!==0),'batched hydration preserves viewer-specific save reaction and vote');
$pk=$saved['items'][0]['pk'];
$rows=q('SELECT '.p_select().' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.pk=? AND '.p_vis($viewer),[$pk])->fetchAll();
$queries=0;$mine=p_cards($rows,$viewer);$count=$queries;
$queries=0;$other=p_cards($rows,$b);
check($count===7&&$queries===7,'seven hydration queries independent of viewer');
check($mine[0]['saved']&&$mine[0]['vote']===0&&!$other[0]['saved']&&$other[0]['vote']===null,'batched metadata does not leak across accounts');
// Same direct function for a full page: query count is independent of row count.
$rows=q('SELECT '.p_select().' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE '.p_vis($viewer).' AND p.user_id IN (?,?) ORDER BY p.publish_at DESC,p.id DESC LIMIT 12',[$a,$b])->fetchAll();
$queries=0;p_cards($rows,$viewer);check($queries===7,'twelve-card hydration remains seven queries');
$orphan=99999;q('INSERT INTO mv_posts(pk,user_id,client_key,caption,created,publish_at) VALUES(?,?,?,?,?,?)',['Orphan00001',$orphan,bin2hex(random_bytes(16)),'orphan',$now,$now]);$oid=$db->lastInsertId();
q("INSERT INTO settings(k,v) VALUES('mv_gc_cursor',?) ON DUPLICATE KEY UPDATE v=VALUES(v)",[(string)((int)$oid-1)]);
$stats=p_cleanup(true);check($stats!==null&&$stats['scanned']<=100&&!q('SELECT 1 FROM mv_posts WHERE id=?',[$oid])->fetchColumn(),'scheduled bounded sweep removes missing-owner post');
check(q('SELECT 1 FROM mv_posts WHERE pk=?',[$pk])->fetchColumn(),'scheduled cleanup preserves valid post');
echo 'BENCH cleanup '.json_encode($stats,JSON_THROW_ON_ERROR).PHP_EOL;
// Benchmark the exact indexed authorization lookup, excluding API flags/rate limits.
$mediaPk='MediaBench1';
q('INSERT INTO mv_posts(pk,user_id,client_key,caption,created,publish_at) VALUES(?,?,?,?,?,?)',[$mediaPk,$a,bin2hex(random_bytes(16)),'Media lookup benchmark',$now,$now]);
$mid=$db->lastInsertId();$mp4=str_repeat('c',32).'.mp4';
q('INSERT INTO mv_post_media(post_id,pos,kind,file,thumb,fullfile,w,h,alt) VALUES(?,0,1,?,?,?,320,480,?)',[$mid,$mp4,$mp4,$mp4,'benchmark']);
foreach([false,true] as $variant){
 $sql=p_media_lookup_sql($viewer,true,$variant);$plan=q('EXPLAIN '.$sql,[$mediaPk,0])->fetchAll();$indexed=false;
 foreach($plan as $line)if(($line['table']??'')==='p'&&!empty($line['key'])&&(int)$line['rows']<=1)$indexed=true;
 check($indexed,'single-post indexed Reel media plan');$samples=[];
 for($i=0;$i<50;$i++){
  $queries=0;$t=hrtime(true);$row=q($sql,[$mediaPk,0])->fetch();$samples[]=(hrtime(true)-$t)/1e6;
  if($queries!==1||($row['file']??null)!==$mp4)throw new RuntimeException('Media authorization benchmark mismatch');
 }
 sort($samples);echo 'BENCH '.json_encode(['action'=>'reel_media_lookup','variant'=>$variant,'posts'=>$n,'rounds'=>50,'queries'=>1,'p50_ms'=>round($samples[24],3),'p95_ms'=>round($samples[47],3)],JSON_THROW_ON_ERROR).PHP_EOL;
}
q('UPDATE mv_posts SET audience=3 WHERE id=?',[$mid]);
check(!q(p_media_lookup_sql($viewer,true,true),[$mediaPk,0])->fetch(),'variant lookup denies private transition');
check(!q(p_media_lookup_sql($viewer,true,false),[$mediaPk,0])->fetch(),'original lookup denies private transition');

// Ranker benchmark: 10,000 single-video fixtures, no physical files or network.
$rn=10000;$rv=10011;$owners=range(10012,11010);
foreach(array_merge([$rv],$owners) as $id)q('INSERT INTO users(id,username,name,avatar,priv) VALUES(?,?,?,?,?)',[$id,'reelbench'.$id,'Reel benchmark','',$id===10018?1:0]);
q('INSERT INTO blocks VALUES(?,?)',[10019,$rv]);q('INSERT INTO follows VALUES(?,?,1)',[$rv,10012]);
$db->beginTransaction();try{
 for($start=0;$start<$rn;$start+=250){$values=[];$args=[];
  for($k=$start;$k<min($rn,$start+250);$k++){$owner=$k<100?10013:$owners[($k-100)%count($owners)];$at=$now-intdiv($k,3);$values[]='(?,?,?,?,?,?,?,?)';array_push($args,sprintf('R%010d',$k),$owner,bin2hex(random_bytes(16)),'Reel fixture',$at,$at,$k%19===0?1:0,$k%23===0?1:0);}
  q('INSERT INTO mv_posts(pk,user_id,client_key,caption,created,publish_at,audience,`sensitive`) VALUES '.implode(',',$values),$args);
 }
 $ids=q("SELECT id FROM mv_posts WHERE pk LIKE 'R%' AND user_id BETWEEN 10012 AND 11010 ORDER BY id")->fetchAll(PDO::FETCH_COLUMN);
 check(count($ids)===$rn,'10k Reel corpus seeded');
 foreach(array_chunk($ids,250) as $chunk){$media=[];$tags=[];$meta=[];$stats=[];$ma=[];$ta=[];$da=[];$sa=[];
  foreach($chunk as $id){$file=str_repeat('d',32).'.mp4';$media[]='(?,0,1,?,?,?,320,480,?)';array_push($ma,$id,$file,$file,$file,'benchmark');$tags[]='(?,?)';array_push($ta,$id,'topic'.((int)$id%10));$meta[]='(?,?,?,?,?,?,?)';array_push($da,$id,10000+((int)$id%6)*10000,320,480,1000,1,$now);$stats[]='(?,?,?,?,?,?,?)';array_push($sa,$id,80,40,20000000,20,4,$now);}
  q('INSERT INTO mv_post_media(post_id,pos,kind,file,thumb,fullfile,w,h,alt) VALUES '.implode(',',$media),$ma);
  q('INSERT INTO mv_post_tags(post_id,tag) VALUES '.implode(',',$tags),$ta);
  q('INSERT INTO mv_post_reel_meta(post_id,duration_ms,width,height,bytes,moov_first,created) VALUES '.implode(',',$meta),$da);
  q('INSERT INTO mv_post_reel_stats(post_id,impressions,plays,watch_ratio_ppm,completed,shares,updated) VALUES '.implode(',',$stats),$sa);
 }$db->commit();
}catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
// A deterministic 1,000-user / 200,000-event corpus, distributed across
// all 10k Reel IDs; synthetic timestamps and keys, no production data.
$db->beginTransaction();try{
 for($base=0;$base<200000;$base+=500){
  $values=[];$args=[];
  for($j=$base;$j<$base+500;$j++){
   $viewerId=$rv+($j%1000);$postId=$ids[($j*37+intdiv($j,1000)*13)%$rn];
   $values[]='(?,?,?,?,0,?,?,?)';
   array_push($args,$viewerId,sprintf('%032x',$j+1),$postId,sprintf('%032x',200001+$j),['impression','like','save','share','fast_skip'][$j%5],1,$now-($j%172800));
  }
  q('INSERT INTO mv_post_reel_events(user_id,event_key,post_id,session_key,generation,event_type,value,ts) VALUES '.implode(',',$values),$args);
 }
 $db->commit();
}catch(Throwable $e){$db->rollBack();throw $e;}
check((int)q('SELECT COUNT(*) FROM users WHERE id BETWEEN 10011 AND 11010')->fetchColumn()===1000,'1000 benchmark accounts');
check((int)q('SELECT COUNT(*) FROM mv_post_reel_events WHERE user_id BETWEEN 10011 AND 11010')->fetchColumn()===200000,'200k benchmark events');
$flags=['mv_reels_enabled','mv_reel_tabs_on','mv_reel_sources_on','mv_reel_events_on','mv_reel_stats_on','mv_reel_rank_on','mv_reel_session_on','mv_reel_explore_on','mv_reel_diverse_on','mv_reel_controls_on','mv_reel_meta_enabled'];
$previous=[];foreach($flags as $flag){$previous[$flag]=q('SELECT v FROM settings WHERE k=?',[$flag])->fetchColumn();q("INSERT INTO settings(k,v) VALUES(?,'1') ON DUPLICATE KEY UPDATE v='1'",[$flag]);}
try{
 $times=[];$counts=[];$reelPlans=[];$generation=p_reel_epoch($rv);
 for($round=0;$round<8;$round++){
  $queries=0;$start=hrtime(true);$profile=p_reel_rank_profile($rv,$generation,$now);p_reel_control_profile($profile,$rv);
  $pools=p_reel_candidate_sources($rv,$generation,$now,['topic1'],[],[]);$candidates=p_reel_merge_sources($pools);
  p_reel_rank_rows($candidates,$profile,p_reel_ranker_config(),$now);p_reel_explore_classify($candidates,$rv,$profile,$now);
  usort($candidates,fn($a,$b)=>($b['score']<=>$a['score'])?:((int)$b['id']<=>(int)$a['id']));
  $times[]=(hrtime(true)-$start)/1e6;$counts[]=$queries;
  check(count($candidates)>0&&count($candidates)<=1000,'Bounded ranked candidate pool');
  check(!array_filter($candidates,fn($r)=>in_array((int)$r['user_id'],[10018,10019],true)),'10k candidate privacy gate');
 }
 sort($times);$p95=$times[(int)ceil(count($times)*.95)-1];
 echo 'BENCH '.json_encode(['action'=>'reel_ranker_pipeline','reels'=>$rn,'rounds'=>8,'p50_ms'=>round($times[3],3),'p95_ms'=>round($p95,3),'max_queries'=>max($counts),'peak_php_bytes'=>memory_get_peak_usage(true)],JSON_THROW_ON_ERROR).PHP_EOL;
 check(max($counts)<=160,'Ranker query budget (includes feature flags)');check($p95<5000,'Ranker disposable CI p95 budget 5s');
 check(count($reelPlans)>=4,'Capture actual candidate queries for EXPLAIN');
 foreach($reelPlans as [$sql,$args]){echo 'PLAN reel_candidates '.json_encode(q('EXPLAIN '.$sql,$args)->fetchAll(),JSON_THROW_ON_ERROR).PHP_EOL;}
 $plan=q('EXPLAIN SELECT * FROM mv_post_reel_stats WHERE post_id IN (?,?)',[$ids[0],$ids[1]])->fetchAll();
 check((bool)array_filter($plan,fn($r)=>($r['key']??null)==='PRIMARY'),'Ranker stats lookup uses primary index');
 // Run actual dispatcher endpoints against the same seeded DB, using the
 // pinned previous source as baseline and current source as candidate.
 require __DIR__.'/reels-benchmark.php';
 // Logged outcome fixture for the offline evaluator, keyed by real watch session.
 $session=bin2hex(random_bytes(16));$event=bin2hex(random_bytes(16));$post=q('SELECT id FROM mv_posts WHERE user_id=10013 AND audience=0 AND `sensitive`=0 LIMIT 1')->fetchColumn();
 q('INSERT INTO mv_post_reel_watches(session_key,user_id,post_id,generation,duration_ms,watch_ms,created,updated) VALUES(?,?,?,?,?,?,?,?)',[$session,$rv,$post,$generation,10000,10000,$now,$now]);
 q('INSERT INTO mv_post_reel_events(user_id,event_key,post_id,session_key,generation,event_type,value,ts) VALUES(?,?,?,?,?,?,?,?)',[$rv,$event,$post,$session,$generation,'impression',2,$now]);
}finally{foreach($previous as $key=>$value){if($value===false)q('DELETE FROM settings WHERE k=?',[$key]);else q('UPDATE settings SET v=? WHERE k=?',[$value,$key]);}}
