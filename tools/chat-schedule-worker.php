<?php
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
if(($argv[1]??'')!=='--run'||count($argv)!==2){fwrite(STDERR,"Usage: chat-schedule-worker.php --run\n");exit(1);}
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
function err($m,$code=400){throw new RuntimeException($m,$code);}
try{
 $root=realpath(getenv('MV_APP_DIR')?:'');if(!$root||!is_file($root.'/config.php'))throw new RuntimeException('Set MV_APP_DIR');
 require $root.'/config.php';if(!defined('DB_NAME')||getenv('MV_EXPECT_DB')!==DB_NAME)throw new RuntimeException('Database target mismatch');
 if(!defined('MV_CHAT_SCHEDULE_ENABLED')||MV_CHAT_SCHEDULE_ENABLED!==true)throw new RuntimeException('Scheduler disabled');
 $db=new PDO('mysql:host='.DB_HOST.';dbname='.DB_NAME.';charset=utf8mb4',DB_USER,DB_PASS,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
 if(q('SELECT DATABASE()')->fetchColumn()!==DB_NAME)throw new RuntimeException('Database target mismatch');
 define('MAYURIC_AUTH',true);require $root.'/auth_security.php';mv_security_schema();
 define('MAYURIC_DB_RETRY',true);require $root.'/db_retry.php';
 define('MAYURIC_CHAT_SCHEDULE',true);require $root.'/chat_schedule.php';mv_sched_init();
 $lock='mv_sched_'.substr(hash('sha256',DB_NAME),0,32);
 if((int)q('SELECT GET_LOCK(?,0)',[$lock])->fetchColumn()!==1)exit(0);
 try{
  foreach(['users','messages','blocks','follows','chat_req','mv_chat_prefs'] as $table)q('SELECT 1 FROM '.$table.' LIMIT 0');
  $stats=['sent'=>0,'failed'=>0,'removed'=>0,'skipped'=>0];
  foreach(q("SELECT id,sender_id,peer_id FROM mv_chat_schedule WHERE state='pending' AND send_at<=UNIX_TIMESTAMP() ORDER BY send_at,id LIMIT 100")->fetchAll() as $r){$result=mv_sched_deliver($r['id'],(int)$r['sender_id'],(int)$r['peer_id']);$stats[$result]++;}
  q("DELETE FROM mv_chat_schedule WHERE NOT EXISTS(SELECT 1 FROM users WHERE users.id=mv_chat_schedule.sender_id) LIMIT 500");
  q("DELETE FROM mv_chat_schedule WHERE state IN ('sent','cancelled') AND updated<UNIX_TIMESTAMP()-604800 LIMIT 500");
  q("DELETE FROM mv_chat_schedule WHERE state='failed' AND updated<UNIX_TIMESTAMP()-2592000 LIMIT 500");
  q("INSERT INTO settings(k,v) VALUES('mv_sched_beat',UNIX_TIMESTAMP()) ON DUPLICATE KEY UPDATE v=VALUES(v)");
  echo json_encode($stats,JSON_THROW_ON_ERROR).PHP_EOL;
 }finally{q('SELECT RELEASE_LOCK(?)',[$lock]);}
}catch(Throwable $e){fwrite(STDERR,"Scheduled delivery failed (".get_class($e)."). Check private operator logs.\n");exit(1);}
