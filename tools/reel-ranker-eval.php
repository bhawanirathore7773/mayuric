<?php
// Offline observed-outcome proxy; never requests production credentials or writes data.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
function reel_eval($rows,$top=8){
 $groups=[];$seen=[];$all=0;$missing=0;
 foreach($rows as $r){
  $version=(int)$r['version'];if($version<2)continue;
  $key=$version.':'.$r['user_id'].':'.$r['generation'].':'.$r['day'];
  $session=$key.':'.$r['session_key'];if(isset($seen[$session]))continue;$seen[$session]=true;
  $all++;$groups[$key]=($groups[$key]??0)+1;if($groups[$key]>$top)continue;
  $m=&$metrics[$version];$m['impressions']=($m['impressions']??0)+1;
  $m['fast_skips']=($m['fast_skips']??0)+(!empty($r['fast_skip'])?1:0);
  $duration=(int)($r['duration_ms']??0);
  if($duration>0&&$r['watch_ms']!==null){$ratio=max(0,min(1,(int)$r['watch_ms']/$duration));$m['matched']=($m['matched']??0)+1;$m['ratio_sum']=($m['ratio_sum']??0)+$ratio;$m['completed']=($m['completed']??0)+($ratio>=.95?1:0);}
  else $missing++;
  unset($m);
 }
 $out=[];foreach($metrics??[] as $v=>$m){$n=$m['impressions'];$matched=$m['matched']??0;$out[]=['ranker_version'=>$v,'top_impressions'=>$n,'matched_watches'=>$matched,'watch_coverage'=>round($matched/$n,4),'avg_watch_ratio'=>$matched?round($m['ratio_sum']/$matched,4):null,'completion_rate'=>$matched?round($m['completed']/$matched,4):null,'logged_fast_skip_rate'=>round($m['fast_skips']/$n,4)];}
 return ['top_n'=>$top,'eligible_observations'=>$all,'unmatched_top_observations'=>$missing,'versions'=>$out,'interpretation'=>'Observed first N impressions per viewer/generation/UTC day/version; not exact feed sessions, counterfactual ranking, or causal lift. Unmatched watches excluded from watch denominator. Fast skip is logged-event lower bound.'];
}
if(($argv[1]??'')==='--self-test'){
 $r=['version'=>2,'user_id'=>1,'generation'=>0,'day'=>1,'session_key'=>'a','watch_ms'=>1000,'duration_ms'=>2000,'fast_skip'=>1];
 $b=$r;$b['session_key']='b';$b['watch_ms']=2000;$b['fast_skip']=0;
 $c=$r;$c['session_key']='c';$c['watch_ms']=null;$c['duration_ms']=null;$c['fast_skip']=0;
 $m=reel_eval([$r,$r,$b,$c],3)['versions'][0];
 if($m['top_impressions']!==3||$m['matched_watches']!==2||abs($m['avg_watch_ratio']-.75)>.0001||abs($m['completion_rate']-.5)>.0001||abs($m['logged_fast_skip_rate']-1/3)>.0001)throw new RuntimeException('Evaluator fixture mismatch');
 echo "PASS observed ranking evaluation fixture\n";exit;
}
$dsn=getenv('MV_TEST_DSN');
if(getenv('MV_STAGING_CONFIRM')!=='YES'||!$dsn||!preg_match('/(?:^|;)dbname=mayuric_ci(?:;|$)/',$dsn))throw new RuntimeException('Use disposable mayuric_ci or a sanitized snapshot restored into it');
$top=isset($argv[1])?(int)$argv[1]:8;if($top<1||$top>50)throw new RuntimeException('Top N must be 1..50');
$db=new PDO($dsn,getenv('MV_TEST_DB_USER')?:'root',getenv('MV_TEST_DB_PASS')?:'',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
$db->exec('SET TRANSACTION READ ONLY');$db->beginTransaction();
// Bound recent impressions before joining on exact account/post/generation/session.
$sql="SELECT e.user_id,e.generation,e.session_key,e.value version,FLOOR(e.ts/86400) day,w.watch_ms,w.duration_ms,EXISTS(SELECT 1 FROM mv_post_reel_events f WHERE f.user_id=e.user_id AND f.generation=e.generation AND f.post_id=e.post_id AND f.session_key=e.session_key AND f.event_type='fast_skip' AND f.ts>=e.ts) fast_skip FROM (SELECT user_id,generation,session_key,post_id,value,ts,event_key FROM mv_post_reel_events WHERE ts>=UNIX_TIMESTAMP()-2592000 AND event_type='impression' AND value>=2 ORDER BY ts DESC,user_id DESC,event_key DESC LIMIT 10000) e JOIN mv_posts p ON p.id=e.post_id JOIN users a ON a.id=p.user_id LEFT JOIN mv_post_reel_watches w ON w.session_key=e.session_key AND w.user_id=e.user_id AND w.post_id=e.post_id AND w.generation=e.generation WHERE p.audience=0 AND p.sensitive=0 AND p.archived=0 AND p.deleted_at IS NULL AND a.priv=0 AND a.act=1 AND p.publish_at<=UNIX_TIMESTAMP() AND (p.expires IS NULL OR p.expires>UNIX_TIMESTAMP()) AND NOT EXISTS(SELECT 1 FROM blocks b WHERE (b.blocker=e.user_id AND b.blocked=p.user_id) OR (b.blocker=p.user_id AND b.blocked=e.user_id)) ORDER BY e.ts,e.user_id,e.event_key";
$rows=$db->query($sql)->fetchAll();$db->commit();echo json_encode(reel_eval($rows,$top),JSON_PRETTY_PRINT|JSON_THROW_ON_ERROR).PHP_EOL;
