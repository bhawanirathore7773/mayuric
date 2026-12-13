<?php
// Operator-only read-only capability report. Install outside every webroot.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
ini_set('display_errors','0');ini_set('log_errors','0');
function rc_ini($name){
 $v=ini_get($name);return is_string($v)&&preg_match('/^-?\d+[KMG]?$/iD',$v)?$v:null;
}
function rc_executable($name,$constant){
 $configured=defined($constant)?constant($constant):null;
 $usable=is_string($configured)&&str_starts_with($configured,'/')&&is_file($configured)&&is_executable($configured);
 $found=false;
 foreach(array_slice(explode(PATH_SEPARATOR,(string)getenv('PATH')),0,64) as $dir){
  if($dir!==''&&str_starts_with($dir,'/')&&is_file($dir.'/'.$name)&&is_executable($dir.'/'.$name)){$found=true;break;}
 }
 return ['on_path'=>$found,'configured_executable'=>$usable];
}
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
function err($m,$c=400){throw new RuntimeException('Capability check failed',$c);}
function rc_report($local){
 global $db;
 $r=['scope'=>'cli','php_version'=>PHP_VERSION,'proc_open'=>function_exists('proc_open'),
  'extensions'=>array_fill_keys(['fileinfo','gd','imagick','pdo_mysql'],false),
  'limits'=>[],'ffmpeg'=>null,'ffprobe'=>null,'renderer_available'=>null,'mysql_version'=>null,
  'schema_marker'=>null,'mv_reels_enabled'=>null,'p_config'=>null,'tier'=>null,'errors'=>[]];
 foreach($r['extensions'] as $name=>$_)$r['extensions'][$name]=extension_loaded($name);
 foreach(['upload_max_filesize','post_max_size','memory_limit','max_execution_time'] as $name)$r['limits'][$name]=rc_ini($name);
 $r['ffmpeg']=rc_executable('ffmpeg','MV_REEL_FFMPEG');$r['ffprobe']=rc_executable('ffprobe','MV_REEL_FFPROBE');
 if($local)return $r;
 $root=realpath(getenv('MV_APP_DIR')?:dirname(__DIR__));
 if(!$root||!is_file($root.'/config.php')||!is_file($root.'/posts.php')){$r['errors'][]='Application files unavailable';return $r;}
 // Do not echo configuration output or exception text; they may contain secrets.
 $level=ob_get_level();ob_start();
 try{require $root.'/config.php';define('MAYURIC_POSTS',true);require $root.'/posts.php';}
 catch(Throwable $e){$r['errors'][]='Application configuration could not be loaded';return $r;}
 finally{while(ob_get_level()>$level)ob_end_clean();ini_set('display_errors','0');ini_set('log_errors','0');}
 $r['ffmpeg']=rc_executable('ffmpeg','MV_REEL_FFMPEG');$r['ffprobe']=rc_executable('ffprobe','MV_REEL_FFPROBE');
 $r['renderer_available']=p_reel_renderer()&&$r['ffmpeg']['configured_executable']&&$r['ffprobe']['configured_executable'];
 $r['tier']=$r['renderer_available']?'B':'A';
 if(!defined('DB_NAME')||getenv('MV_EXPECT_DB')!==DB_NAME){$r['errors'][]='Explicit database target mismatch';return $r;}
 if(!$r['extensions']['pdo_mysql']){$r['errors'][]='PDO MySQL unavailable';return $r;}
 try{
  $db=new PDO('mysql:host='.DB_HOST.';dbname='.DB_NAME.';charset=utf8mb4',DB_USER,DB_PASS,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false,PDO::ATTR_TIMEOUT=>5]);
  if(q('SELECT DATABASE()')->fetchColumn()!==DB_NAME){$r['errors'][]='Database target mismatch';return $r;}
  $db->exec('SET TRANSACTION READ ONLY');$db->beginTransaction();
  $version=(string)q('SELECT VERSION()')->fetchColumn();
  if(preg_match('/^(\d+\.\d+\.\d+)/D',$version,$m))$r['mysql_version']=$m[1].(stripos($version,'MariaDB')!==false?' MariaDB':'');
  $marker=q("SELECT k FROM settings WHERE k REGEXP '^mv_posts_v[0-9]{1,6}$' AND v='1' ORDER BY CAST(SUBSTRING(k,11) AS UNSIGNED) DESC LIMIT 1")->fetchColumn();
  $r['schema_marker']=is_string($marker)&&preg_match('/^mv_posts_v[0-9]{1,6}$/D',$marker)?$marker:null;
  $r['mv_reels_enabled']=(string)q("SELECT v FROM settings WHERE k='mv_reels_enabled'")->fetchColumn()==='1';
  // Match the actual p_config gate, not just the raw settings flag.
  $reels=p_reels_enabled();
  $r['p_config']=['enabled'=>p_enabled(),'reels'=>$reels,'reel_editor'=>$reels&&p_reel_renderer(),'reel_variants'=>$reels&&p_reel_variants_enabled(),'reel_captions'=>$reels&&p_reel_caption_font(),'reel_asr'=>$reels&&p_reel_asr(),'max_bytes'=>p_limit(),'video_bytes'=>max(p_limit(),p_video_limit()),'video_seconds'=>120];
 }catch(Throwable $e){$r['errors'][]='Database capability query failed';}
 finally{if(isset($db)&&$db->inTransaction())$db->rollBack();}
 return $r;
}
$args=array_slice($argv,1);
if(in_array('--help',$args,true)&&count($args)===1){echo "Usage: php reel-capabilities.php [--json] [--local-only]\nSet MV_APP_DIR and MV_EXPECT_DB for the full report.\n";exit(0);}
if(count($args)!==count(array_unique($args))||array_diff($args,['--json','--local-only'])){fwrite(STDERR,"Invalid arguments; use --help\n");exit(2);}
try{$r=rc_report(in_array('--local-only',$args,true));}catch(Throwable $e){fwrite(STDERR,"Capability report failed\n");exit(1);}
if(in_array('--json',$args,true))echo json_encode($r,JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES).PHP_EOL;
else foreach($r as $k=>$v)echo $k.': '.(is_string($v)?$v:json_encode($v,JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES)).PHP_EOL;
exit($r['errors']?1:0);
