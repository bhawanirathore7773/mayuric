<?php
// CLI-only, read-only by default. Never install this utility under public_html.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
ini_set('display_errors','0');ini_set('log_errors','0');
function fail($label){fwrite(STDERR,$label.PHP_EOL);exit(1);}
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
function err($m,$c=400){throw new RuntimeException($m,$c);}
function inside($path,$root){return $path===$root||strpos($path,rtrim($root,DIRECTORY_SEPARATOR).DIRECTORY_SEPARATOR)===0;}
$mode=$argv[1]??'';
if(!in_array($mode,['--preflight','--check','--migrate'],true)||!isset($argv[2],$argv[3])||!preg_match('/^[A-Za-z0-9_-]{1,64}$/D',$argv[2])||($mode==='--migrate'?($argv[4]??'')!=='--confirm-maintenance':count($argv)!==4)||($mode==='--migrate'&&count($argv)!==5))fail('Usage: php posts-release.php --preflight|--check|--migrate EXPECTED_DB ABSOLUTE_WEBROOT [--confirm-maintenance for migrate]');
$root=realpath(getenv('MV_APP_DIR')?:dirname(__DIR__));$web=realpath($argv[3]);
if(!$root||!$web||$argv[3][0]!=='/'||!inside($root,$web))fail('Application directory must be inside the verified absolute webroot');
if(PHP_VERSION_ID<80100)fail('PHP 8.1+ required by release validation');
foreach(['pdo_mysql','mbstring','fileinfo','gd','openssl','curl'] as $ext)if(!extension_loaded($ext))fail('Missing PHP extension: '.$ext);
foreach(['api.php','r.php','index.html','auth-m1.js','auth-wizard.js','social.js','social.css','profile-qr.js','profile-scan.js','post-studio.js','auth-status.js','auth-admin.js','auth-recovery.js','auth-m1.css','profile-edit.css','posts.php','posts-schema.sql','posts.js','posts.css','reels.js','reels-studio.js','reels-viewer.js','reels.css','legacy_media.php','auth_security.php','db_retry.php','rate_limit.php','chat_privacy.php','chat_schedule.php','sw.js','manifest.json','.htaccess','config.php'] as $file)if(!is_readable($root.'/'.$file))fail('Missing release file: '.$file);
try{
 $level=ob_get_level();ob_start();try{require $root.'/config.php';}finally{while(ob_get_level()>$level)ob_end_clean();ini_set('display_errors','0');ini_set('log_errors','0');}
 foreach(['DB_HOST','DB_NAME','DB_USER','DB_PASS'] as $k)if(!defined($k)||!is_string(constant($k))||constant($k)==='')fail('Missing database configuration: '.$k);
 if(DB_NAME!==$argv[2]||DB_PASS==='CHANGE_ME')fail('Configured database does not match explicit target or setup incomplete');
 define('MAYURIC_POSTS',true);require $root.'/posts.php';
 foreach(['POST_PRIVATE_DIR'=>'posts','VOICE_PRIVATE_DIR'=>'voice'] as $constant=>$leaf){
  $dir=defined($constant)?constant($constant):dirname($root).'/mayuric-private/'.$leaf;
  if(!is_string($dir)||$dir===''||$dir[0]!=='/'||!is_dir($dir)||is_link($dir))fail('Provision a real absolute private directory: '.$constant);
  $real=realpath($dir);
  if(!$real||inside($real,$web)||inside($real,$root)||!is_readable($real)||!is_writable($real)||!is_executable($real))fail('Private directory boundary or permission failed: '.$constant);
  if((fileperms($real)&0077)!==0)fail('Private directory must not grant group/other permissions: '.$constant);
  $paths[$leaf]=$real;
 }
 if(inside($paths['posts'],$paths['voice'])||inside($paths['voice'],$paths['posts']))fail('Private posts and voice directories must be separate');
 if(!is_dir($root.'/uploads/chat')||!is_writable($root.'/uploads/chat')||!is_dir($root.'/uploads/stories')||!is_writable($root.'/uploads/stories'))fail('Legacy upload directories missing or not writable');
 $db=new PDO('mysql:host='.DB_HOST.';dbname='.DB_NAME.';charset=utf8mb4',DB_USER,DB_PASS,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
 if(q('SELECT DATABASE()')->fetchColumn()!==$argv[2])fail('Connected database does not match explicit target');
 $sqlMode=explode(',',(string)q('SELECT @@SESSION.sql_mode')->fetchColumn());
 if(in_array('ANSI_QUOTES',$sqlMode,true))fail('ANSI_QUOTES is incompatible with existing legacy SQL');
 $required=['settings'=>['k','v'],'users'=>['id','username','name','pass','bio','avatar','last_seen'],'follows'=>['follower_id','followee_id'],'messages'=>['id','sender_id','receiver_id','body','created_at']];
 $columns=[];foreach(q('SELECT table_name AS table_name,column_name AS column_name FROM information_schema.columns WHERE table_schema=DATABASE()')->fetchAll() as $c)$columns[$c['table_name']][$c['column_name']]=true;
 foreach($required as $table=>$cols)foreach($cols as $col)if(empty($columns[$table][$col]))fail('Missing legacy base column: '.$table.'.'.$col);
 foreach(['settings','users','follows','messages'] as $table)if(strtolower((string)q('SELECT engine FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name=?',[$table])->fetchColumn())!=='innodb')fail('Legacy table must use InnoDB: '.$table);
 $flag=q("SELECT v FROM settings WHERE k='mv_posts_enabled'")->fetchColumn();
 if($flag!==false&&!in_array($flag,['0','1'],true))fail('Invalid Posts feature flag');
 $reelFlag=q("SELECT v FROM settings WHERE k='mv_reels_enabled'")->fetchColumn();
 if($reelFlag!==false&&!in_array($reelFlag,['0','1'],true))fail('Invalid Reels feature flag');
 if(q("SELECT 1 FROM settings WHERE k REGEXP '^mv_posts_v[0-9]+$' AND CAST(SUBSTRING(k,11) AS UNSIGNED)>25 AND v='1' LIMIT 1")->fetchColumn())fail('Newer Posts schema marker present; refuse older release tooling');
 if($mode!=='--preflight'){
  $legacy=['users'=>['priv','act'],'follows'=>['status'],'messages'=>['reply_to','deleted','hid_s','hid_r','fwd','upd','client_key','client_digest'],'reactions'=>['msg_id','user_id','emoji'],'calls'=>['id','caller','callee','state'],'call_ice'=>['call_id','from_u','cand'],'notifs'=>['user_id','type','actor','data'],'blocks'=>['blocker','blocked'],'chat_req'=>['sender','target','state'],'threads'=>['tk','a','b'],'stories'=>['id','user_id','kind','file','text','bg','music','mt','created','exp','audience'],'story_views'=>['story_id','user_id','owner','t','liked'],'story_mentions'=>['story_id','user_id'],'story_layout'=>['story_id','layout'],'story_close_friends'=>['user_id','peer_id'],'story_close_recipients'=>['story_id','user_id'],'mv_story_archive'=>['story_id','user_id','retain_until'],'mv_story_gc'=>['name','next_try'],'mv_story_highlights'=>['id','user_id','title','cover','version','sort_pos'],'mv_story_highlight_items'=>['highlight_id','story_id','pos'],'mv_story_highlight_covers'=>['highlight_id','jpeg'],'mv_story_publish_receipts'=>['user_id','attempt','story_id','archive_status','created'],'mv_story_uploads'=>['id','user_id','attempt','slot','kind','total','digest','received','expires'],'mv_story_upload_chunks'=>['upload_id','part','digest','bytes'],'cgroups'=>['id','gk','owner'],'gmembers'=>['group_id','user_id','role'],'ginvites'=>['group_id','user_id','invited_by'],'gmsgs'=>['group_id','sender_id','body'],'gcalls'=>['id','group_id','active'],'gcall_p'=>['call_id','user_id','left_t'],'gsig'=>['call_id','from_u','to_u']];
  foreach($legacy as $table=>$cols)foreach($cols as $col)if(empty($columns[$table][$col]))fail('Missing upgraded legacy column: '.$table.'.'.$col);
  for($i=3;$i<=16;$i++)if(q('SELECT v FROM settings WHERE k=?',['v'.$i])->fetchColumn()!=='1')fail('Legacy migration marker missing: v'.$i);
  foreach(['stories','story_views','story_mentions','story_layout','story_close_friends','story_close_recipients','mv_story_archive','mv_story_gc','mv_story_highlights','mv_story_highlight_items','mv_story_highlight_covers','mv_story_publish_receipts','mv_story_uploads','mv_story_upload_chunks'] as $table)if(strtolower((string)q('SELECT engine FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name=?',[$table])->fetchColumn())!=='innodb')fail('Story table must use InnoDB: '.$table);
  // A readiness marker alone does not prove the constraints used by atomic retry and cleanup.
  $expectedIndexes=[
   'messages'=>['mv_direct_attempt'=>[0,'sender_id,client_key']],
   'story_close_friends'=>['PRIMARY'=>[0,'user_id,peer_id']],
   'story_close_recipients'=>['PRIMARY'=>[0,'story_id,user_id']],
   'story_layout'=>['PRIMARY'=>[0,'story_id']],
   'story_views'=>['PRIMARY'=>[0,'story_id,user_id']],
   'story_mentions'=>['PRIMARY'=>[0,'story_id,user_id']],
   'mv_story_archive'=>['PRIMARY'=>[0,'story_id'],'owner_retention'=>[1,'user_id,retain_until'],'archive_expiry'=>[1,'retain_until']],
   'mv_story_gc'=>['PRIMARY'=>[0,'name'],'gc_due'=>[1,'next_try,name']],
   'mv_story_highlights'=>['PRIMARY'=>[0,'id'],'owner_id'=>[1,'user_id,id']],
   'mv_story_highlight_items'=>['PRIMARY'=>[0,'highlight_id,story_id'],'item_order'=>[0,'highlight_id,pos'],'story_id'=>[1,'story_id']],
   'mv_story_highlight_covers'=>['PRIMARY'=>[0,'highlight_id']],
   'mv_story_publish_receipts'=>['PRIMARY'=>[0,'user_id,attempt'],'expiry'=>[1,'created']],
   'mv_story_uploads'=>['PRIMARY'=>[0,'id'],'owner_attempt'=>[0,'user_id,attempt,slot'],'expires_idx'=>[1,'expires,id']],
   'mv_story_upload_chunks'=>['PRIMARY'=>[0,'upload_id,part']]
  ];
  foreach($expectedIndexes as $table=>$indexes){
   $actual=[];foreach(q('SELECT index_name AS idx,non_unique AS nu,column_name AS col,sub_part AS prefix_len FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=? ORDER BY index_name,seq_in_index',[$table])->fetchAll() as $row){$key=$row['idx'];if(!isset($actual[$key]))$actual[$key]=[(int)$row['nu'],[]];$actual[$key][1][]=$row['prefix_len']===null?$row['col']:'!prefix';}
   foreach($indexes as $name=>$expected)if(!isset($actual[$name])||[$actual[$name][0],implode(',',$actual[$name][1])]!==$expected)fail('Missing or incompatible Story index: '.$table.'.'.$name);
  }
  foreach([['mv_story_highlight_items','highlight_id','mv_story_highlights'],['mv_story_highlight_covers','highlight_id','mv_story_highlights'],['mv_story_upload_chunks','upload_id','mv_story_uploads']] as [$table,$column,$parent]){
   $cascade=q("SELECT 1 FROM information_schema.key_column_usage k JOIN information_schema.referential_constraints r ON r.constraint_schema=k.constraint_schema AND r.constraint_name=k.constraint_name AND r.table_name=k.table_name WHERE k.table_schema=DATABASE() AND k.table_name=? AND k.column_name=? AND k.referenced_table_schema=DATABASE() AND k.referenced_table_name=? AND k.referenced_column_name='id' AND r.delete_rule='CASCADE' LIMIT 1",[$table,$column,$parent])->fetchColumn();
   if(!$cascade)fail('Missing Story cascade: '.$table.'.'.$column);
  }
  if(q("SELECT v FROM settings WHERE k='mv_story_up_lock'")->fetchColumn()!=='1')fail('Missing Story upload reservation lock');
  foreach(['mv_story_archive','mv_story_hl','mv_story_up'] as $key){$value=q('SELECT v FROM settings WHERE k=?',[$key])->fetchColumn();if($value!==false&&!in_array($value,['0','1'],true))fail('Invalid Story feature flag: '.$key);}
  if(q("SELECT v FROM settings WHERE k='mv_story_up'")->fetchColumn()==='1'&&$mode==='--migrate')fail('Disable resumable Story uploads before migration');
 }
 if($mode==='--migrate'){
  if($flag==='1'||$reelFlag==='1')fail('Disable Posts and Reels and quiesce writes before migration');
  posts_init(true);
 }
 if($mode!=='--preflight'){
  if(!p_migration_ready())fail('Posts V25 migration marker missing');
  $issues=p_migration_issues();if($issues){foreach($issues as $issue)fwrite(STDERR,$issue.PHP_EOL);exit(1);}
  for($i=1;$i<=25;$i++)if(q('SELECT v FROM settings WHERE k=?',['mv_posts_v'.$i])->fetchColumn()!=='1')fail('Missing historical migration marker: V'.$i);
 }
 $flag=q("SELECT v FROM settings WHERE k='mv_posts_enabled'")->fetchColumn();
 echo json_encode(['mode'=>$mode,'php'=>PHP_VERSION,'database_version'=>q('SELECT VERSION()')->fetchColumn(),'migration_ready'=>p_migration_ready(),'posts_enabled'=>$flag==='1','reels_flag'=>$reelFlag==='1','reels_enabled'=>p_reels_enabled(),'manual_migration'=>defined('POST_MANUAL_MIGRATION')&&POST_MANUAL_MIGRATION===true,'cli_upload_limit'=>p_limit(),'cli_memory_limit'=>ini_get('memory_limit'),'status'=>'passed'],JSON_THROW_ON_ERROR).PHP_EOL;
 echo "Verify web-SAPI limits, permissions, TLS, backup/restore and HTTP denial separately; CLI success is not production certification.\n";
}catch(Throwable $e){
 // Never dump database exception strings, configuration or stack traces to stdout.
 fail('Release validation failed ('.get_class($e).'). Inspect protected operator logs or reproduce in staging.');
}
