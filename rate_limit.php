<?php
if(!defined('MAYURIC_RATE_LIMIT')){http_response_code(404);exit;}
if(!defined('MAYURIC_DB_RETRY')){define('MAYURIC_DB_RETRY',true);require __DIR__.'/db_retry.php';}

// One bounded row per hashed key/window, serialized by InnoDB.
// No rejected event is appended. Time comes from MySQL, not the PHP host.
function mv_rate_init(){
 static $ready=false;if($ready)return;
 try{q('SELECT bucket FROM mv_rate_windows LIMIT 0');}
 catch(PDOException $e){
   if($e->getCode()!=='42S02')throw $e;
   q('CREATE TABLE IF NOT EXISTS mv_rate_windows(bucket CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,events TEXT NOT NULL,expires BIGINT UNSIGNED NOT NULL,KEY rate_expiry(expires)) ENGINE=InnoDB');
 }
 $ready=true;
}
function mv_rate_take($key,$max,$sec){
 global $db;
 if(!is_int($max)||$max<1||$max>1000||!is_int($sec)||$sec<1||$sec>86400)throw new InvalidArgumentException('Invalid rate policy');
 if($db->inTransaction())throw new LogicException('Rate checks must precede application transactions');
 mv_rate_init();
 // Cleanup is separate from the bucket lock and capped per request.
 if(random_int(1,20)===1){try{mv_rate_prune();}catch(PDOException $e){if(!mv_db_contention($e))throw $e;}}
 $bucket=hash('sha256',$sec.':'.$key);
 return mv_db_transaction(function()use($bucket,$max,$sec){
   q("INSERT INTO mv_rate_windows(bucket,events,expires) VALUES(?,'[]',0) ON DUPLICATE KEY UPDATE bucket=bucket",[$bucket]);
   $row=q('SELECT events FROM mv_rate_windows WHERE bucket=? FOR UPDATE',[$bucket])->fetch();
   $now=(int)q('SELECT UNIX_TIMESTAMP()')->fetchColumn();
   $events=json_decode($row['events'],true,512,JSON_THROW_ON_ERROR);
   if(!is_array($events))throw new RuntimeException('Invalid rate state');
   $events=array_values(array_filter($events,fn($t)=>is_int($t)&&$t>$now-$sec));
   if(count($events)>=$max){
     $retry=max(1,$events[count($events)-$max]+$sec-$now);
     return $retry;
   }
   $events[]=$now;
   q('UPDATE mv_rate_windows SET events=?,expires=? WHERE bucket=?',[json_encode($events,JSON_THROW_ON_ERROR),$now+$sec,$bucket]);
   return 0;
 });
}
function mv_rate_prune(){
 return q('DELETE FROM mv_rate_windows WHERE expires<=UNIX_TIMESTAMP() ORDER BY expires LIMIT 500')->rowCount();
}
function rl($k,$max,$sec){
 try{$retry=mv_rate_take($k,$max,$sec);}
 catch(Throwable $e){error_log('Mayuric rate limiter unavailable: '.$e->getMessage());err('Request limiting temporarily unavailable',503);return;}
 if($retry){if(!headers_sent())header('Retry-After: '.$retry);err('Too many requests. Please slow down.',429);}
}
