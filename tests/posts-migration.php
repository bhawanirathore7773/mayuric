<?php
// Exact disposable CI databases only. Never point this at an installed app.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
if(getenv('CI')!=='true'||getenv('MV_STAGING_CONFIRM')!=='YES'||!preg_match('/(?:^|;)dbname=mayuric_ci(?:;|$)/',getenv('MV_TEST_DSN')?:''))throw new RuntimeException('Disposable CI required');
$db=new PDO(getenv('MV_TEST_DSN'),getenv('MV_TEST_DB_USER'),getenv('MV_TEST_DB_PASS'),[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
function check($v,$label){if(!$v)throw new RuntimeException($label);echo "PASS $label\n";}
function err($m,$c=400){throw new RuntimeException($m,$c);}
define('MAYURIC_POSTS',true);define('POST_MANUAL_MIGRATION',true);require __DIR__.'/../posts.php';
$mode=$argv[1]??'';
if($mode==='--worker'){q('USE mayuric_rehearsal');posts_init(true);check(p_migration_ready(),'concurrent migration worker ready');exit;}
if($mode==='--verify-restore'){
 q('USE mayuric_rehearsal_restore');
 check(p_migration_ready()&&!p_migration_issues(),'restored schema passes V25 preflight');
 check(q("SELECT caption FROM mv_posts WHERE pk='Rehearsal01'")->fetchColumn()==='Preserve this post','backup restores post');
 check(q('SELECT name FROM users WHERE id=1')->fetchColumn()==='Legacy sentinel','backup restores legacy account');
 check((int)q('SELECT COUNT(*) FROM mv_post_review')->fetchColumn()===1,'backup restores moderation backfill');
 check((int)q('SELECT COUNT(*) FROM mv_post_reacts')->fetchColumn()===1,'backup restores interaction');
 check(q('SELECT file FROM mv_post_media WHERE post_id=1')->fetchColumn()===str_repeat('c',32).'.jpg','backup restores media reference');
 check(!p_enabled()&&!p_reels_enabled(),'restored backup remains feature-disabled');
 check(q("SELECT file FROM mv_post_media WHERE post_id=2")->fetchColumn()===str_repeat('d',32).'.mp4','backup restores Reel media reference');
 check((int)q('SELECT duration_ms FROM mv_post_reel_meta WHERE post_id=2')->fetchColumn()===2000,'backup restores Reel metadata');
 check((int)q('SELECT watch_ms FROM mv_post_reel_watches WHERE post_id=2')->fetchColumn()===1200,'backup restores Reel watch');
 check((int)q('SELECT impressions FROM mv_post_reel_stats WHERE post_id=2')->fetchColumn()===1,'backup restores Reel stats');
 check(q('SELECT event_type FROM mv_post_reel_events WHERE post_id=2')->fetchColumn()==='impression','backup restores Reel event');
 check((int)q('SELECT reuse_enabled FROM mv_post_audio WHERE post_id=2')->fetchColumn()===0,'backup restores audio reuse denial');
 check((int)q('SELECT extra_count FROM mv_post_reel_view_counts WHERE post_id=2')->fetchColumn()===1,'backup restores view counter');
 exit;
}
if($mode!=='--upgrade')throw new RuntimeException('Expected --upgrade or --verify-restore');
// Reconstruct additive table prefixes from the cumulative checked-in DDL and
// documented version boundaries. Not a claim of historical schema equality.
$ddl=array_values(array_filter(array_map('trim',explode(';',p_migration_sql()))));
$counts=[1=>17,2=>20,3=>21,4=>23,5=>24,6=>27,7=>28,8=>30,9=>34,10=>35,11=>36,12=>37,13=>37,14=>38,15=>40,16=>43,17=>45,18=>46,19=>47,20=>48,21=>50,22=>51,23=>53,24=>54,25=>55];
check(count($ddl)===55,'cumulative table inventory matches version rehearsal map');
foreach($counts as $version=>$count){
 q('DROP DATABASE IF EXISTS mayuric_rehearsal');
 q('CREATE DATABASE mayuric_rehearsal CHARACTER SET utf8mb4');q('USE mayuric_rehearsal');
 q('CREATE TABLE settings(k VARCHAR(20) PRIMARY KEY,v TEXT NOT NULL) ENGINE=InnoDB');
 q('CREATE TABLE users(id INT UNSIGNED PRIMARY KEY,name VARCHAR(80) NOT NULL) ENGINE=InnoDB');q("INSERT INTO users VALUES(1,'Legacy sentinel')");
 foreach(array_slice($ddl,0,$count) as $sql)q($sql);
 if($version>=18&&$version<24)q('ALTER TABLE mv_post_reel_meta DROP INDEX content_hash, DROP COLUMN content_sha256');
 q("INSERT INTO settings VALUES('mv_posts_enabled','0')");
 for($i=1;$i<=$version;$i++)q('INSERT INTO settings VALUES(?,?)',['mv_posts_v'.$i,'1']);
 q("INSERT INTO mv_posts(pk,user_id,client_key,caption,created,publish_at) VALUES('Rehearsal01',1,?,'Preserve this post',1,1)",[str_repeat('a',32)]);
 q('INSERT INTO mv_post_reacts VALUES(1,2,1)');
 $file=str_repeat('c',32).'.jpg';q('INSERT INTO mv_post_media(post_id,pos,kind,file,thumb,fullfile,w,h,alt) VALUES(1,0,0,?,?,?,64,64,?)',[$file,$file,$file,'fixture']);
 q("INSERT INTO mv_post_reports VALUES(2,0,1,'spam',1)");
 if($version>=9)q("INSERT INTO mv_post_review VALUES(0,1,?,0,1)",[str_repeat('b',32)]);
 if($version>=13){foreach(p_index_definitions() as $table=>$defs){if(($table==='mv_post_reel_view_counts'&&$version<24)||($table==='mv_post_reel_meta'&&$version<24)||($table==='mv_post_reel_watches'&&$version<15)||($table==='mv_post_media_tags'&&$version<16)||($table==='mv_post_media_tag_details'&&$version<17)||($table==='mv_post_reel_events'&&$version<20))continue;foreach($defs as $name=>$cols)if(!p_index_columns($table,$name))q("ALTER TABLE $table ADD INDEX $name ($cols)");}}
 if($version===1){
  try{posts_init();throw new LogicException('automatic migration unexpectedly allowed');}
  catch(RuntimeException $e){check($e->getMessage()==='Posts migration required'&&!p_migration_ready(),'manual mode refuses automatic migration');}
  q('ALTER TABLE mv_posts ADD INDEX active_timeline (id)');
  try{posts_init(true);throw new LogicException('incompatible migration unexpectedly allowed');}
  catch(RuntimeException $e){check(strpos($e->getMessage(),'Incompatible index')!==false&&!p_migration_ready(),'failed DDL leaves readiness marker unset');}
  q('ALTER TABLE mv_posts DROP INDEX active_timeline');
  $workers=[];for($i=0;$i<2;$i++){$proc=proc_open([PHP_BINARY,__FILE__,'--worker'],[['pipe','r'],['pipe','w'],['pipe','w']],$pipes);if(!is_resource($proc))throw new RuntimeException('Cannot start worker');fclose($pipes[0]);$workers[]=[$proc,$pipes];}
  foreach($workers as [$proc,$pipes]){$out=stream_get_contents($pipes[1]);$stderr=stream_get_contents($pipes[2]);fclose($pipes[1]);fclose($pipes[2]);check(proc_close($proc)===0&&$stderr===''&&strpos($out,'PASS concurrent migration worker ready')!==false,'parallel migration worker completes safely');}
 }
 posts_init(true);posts_init(true);
 check(p_migration_ready()&&!p_migration_issues()&&!p_enabled()&&q("SELECT caption FROM mv_posts WHERE pk='Rehearsal01'")->fetchColumn()==='Preserve this post'&&q('SELECT name FROM users WHERE id=1')->fetchColumn()==='Legacy sentinel'&&(int)q('SELECT COUNT(*) FROM mv_post_review')->fetchColumn()===1&&(int)q('SELECT COUNT(*) FROM mv_post_reacts')->fetchColumn()===1,'V'.$version.' to V25 preserves fixture and disabled flag on repeated migration');
}
q("UPDATE settings SET v='1' WHERE k='mv_posts_enabled'");posts_init(true);check(p_enabled(),'already enabled flag preserved by idempotent initialization');
q("UPDATE settings SET v='0' WHERE k='mv_posts_enabled'");check(!p_enabled(),'disable preserves database data');
q('ALTER TABLE mv_posts ADD INDEX release_probe (id)');
q('ALTER TABLE mv_posts DROP INDEX active_timeline');
check(in_array('Missing or incompatible index: mv_posts.active_timeline',p_migration_issues(),true),'read-only preflight detects drift even with readiness marker');
q('ALTER TABLE mv_posts DROP INDEX release_probe');p_performance_indexes();
check(!p_migration_issues(),'rehearsal schema restored to expected contract');
 // Add representative V25 Reel records to the final disposable backup corpus.
 q("INSERT INTO mv_posts(pk,user_id,client_key,caption,created,publish_at) VALUES('Rehearsal02',1,?,'Preserve this Reel',2,2)",[str_repeat('d',32)]);
 $video=str_repeat('d',32).'.mp4';$poster=str_repeat('c',32).'.jpg';
 q('INSERT INTO mv_post_media(post_id,pos,kind,file,thumb,fullfile,w,h,alt) VALUES(2,0,1,?,?,?,64,64,?)',[$video,$poster,$video,'Reel fixture']);
 q('INSERT INTO mv_post_reel_meta(post_id,duration_ms,width,height,bytes,moov_first,created) VALUES(2,2000,64,64,100,1,2)');
 q('INSERT INTO mv_post_reel_watches(session_key,user_id,post_id,generation,duration_ms,watch_ms,seq,created,updated) VALUES(?,2,2,0,2000,1200,1,2,2)',[str_repeat('e',32)]);
 q('INSERT INTO mv_post_reel_stats(post_id,impressions,plays,watch_ms,updated) VALUES(2,1,1,1200,2)');
 q('INSERT INTO mv_post_reel_events(user_id,event_key,post_id,session_key,generation,event_type,value,ts) VALUES(2,?,2,?,0,?,1,2)',[str_repeat('f',32),str_repeat('e',32),'impression']);
 q('INSERT INTO mv_post_audio(post_id,reuse_enabled,duration_ms,created) VALUES(2,0,2000,2)');
 q('INSERT INTO mv_post_reel_view_counts(post_id,user_id,last_day,extra_count) VALUES(2,2,1,1)');
 q("INSERT INTO settings(k,v) VALUES('mv_reels_enabled','0') ON DUPLICATE KEY UPDATE v='0'");
 check(!p_enabled()&&!p_reels_enabled(),'V25 backup corpus includes disabled Reel and privacy/analytics state');
