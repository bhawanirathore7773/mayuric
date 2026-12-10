<?php
if(!defined('MAYURIC_DB_RETRY')){http_response_code(404);exit;}
function mv_db_contention($e){
 return $e instanceof PDOException && (in_array((int)($e->errorInfo[1]??0),[1205,1213],true)||(string)$e->getCode()==='40001');
}
// Only call with database-only work that has no external side effects.
// Never retry an ambiguous commit/network failure.
function mv_db_transaction($work,$attempts=3){
 global $db;
 if($db->inTransaction())throw new LogicException('Nested transaction not supported');
 for($i=0;;$i++){
  $db->beginTransaction();
  try{$result=$work();$db->commit();return $result;}
  catch(Throwable $e){
   if($db->inTransaction())$db->rollBack();
   if(!mv_db_contention($e)||$i+1>=$attempts)throw $e;
   usleep(random_int(10000,30000)*($i+1));
  }
 }
}
