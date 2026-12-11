<?php
// CLI-only, read-only by default. Never install this utility under public_html.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
ini_set('display_errors','0');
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
foreach(['api.php','index.html','posts.php','posts-schema.sql','posts.js','posts.css','legacy_media.php','auth_security.php','db_retry.php','rate_limit.php','chat_privacy.php','sw.js','manifest.json','.htaccess','config.php'] as $file)if(!is_readable($root.'/'.$file))fail('Missing release file: '.$file);
try{
 require $root.'/config.php';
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
 if($mode!=='--preflight'){
  $legacy=['users'=>['priv','act'],'follows'=>['status'],'messages'=>['reply_to','deleted','hid_s','hid_r','fwd','upd'],'reactions'=>['msg_id','user_id','emoji'],'calls'=>['id','caller','callee','state'],'call_ice'=>['call_id','from_u','cand'],'notifs'=>['user_id','type','actor','data'],'blocks'=>['blocker','blocked'],'chat_req'=>['sender','target','state'],'threads'=>['tk','a','b'],'stories'=>['id','user_id','file','exp'],'story_views'=>['story_id','user_id','liked'],'story_mentions'=>['story_id','user_id'],'cgroups'=>['id','gk','owner'],'gmembers'=>['group_id','user_id','role'],'ginvites'=>['group_id','user_id','invited_by'],'gmsgs'=>['group_id','sender_id','body'],'gcalls'=>['id','group_id','active'],'gcall_p'=>['call_id','user_id','left_t'],'gsig'=>['call_id','from_u','to_u']];
  foreach($legacy as $table=>$cols)foreach($cols as $col)if(empty($columns[$table][$col]))fail('Missing upgraded legacy column: '.$table.'.'.$col);
  for($i=3;$i<=8;$i++)if(q('SELECT v FROM settings WHERE k=?',['v'.$i])->fetchColumn()!=='1')fail('Legacy migration marker missing: v'.$i);
 }
 if($mode==='--migrate'){
  if($flag==='1')fail('Disable Posts and quiesce writes before migration');
  posts_init(true);
 }
 if($mode!=='--preflight'){
  if(!p_migration_ready())fail('Posts V16 migration marker missing');
  $issues=p_migration_issues();if($issues){foreach($issues as $issue)fwrite(STDERR,$issue.PHP_EOL);exit(1);}
  for($i=1;$i<=16;$i++)if(q('SELECT v FROM settings WHERE k=?',['mv_posts_v'.$i])->fetchColumn()!=='1')fail('Missing historical migration marker: V'.$i);
 }
 $flag=q("SELECT v FROM settings WHERE k='mv_posts_enabled'")->fetchColumn();
 echo json_encode(['mode'=>$mode,'php'=>PHP_VERSION,'database_version'=>q('SELECT VERSION()')->fetchColumn(),'migration_ready'=>p_migration_ready(),'posts_enabled'=>$flag==='1','manual_migration'=>defined('POST_MANUAL_MIGRATION')&&POST_MANUAL_MIGRATION===true,'cli_upload_limit'=>p_limit(),'cli_memory_limit'=>ini_get('memory_limit'),'status'=>'passed'],JSON_THROW_ON_ERROR).PHP_EOL;
 echo "Verify web-SAPI limits, permissions, TLS, backup/restore and HTTP denial separately; CLI success is not production certification.\n";
}catch(Throwable $e){
 // Never dump database exception strings, configuration or stack traces to stdout.
 fail('Release validation failed ('.get_class($e).'). Inspect protected operator logs or reproduce in staging.');
}
