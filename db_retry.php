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

// Stable pair order prevents inverse relationship requests locking users in opposite order.
function mv_lock_accounts(...$ids){
 global $db;if(!$db->inTransaction())throw new LogicException('Account locks require transaction');
 $ids=array_values(array_unique(array_map('intval',$ids)));sort($ids,SORT_NUMERIC);
 foreach($ids as $id)if($id<1||!q('SELECT id FROM users WHERE id=? FOR UPDATE',[$id])->fetchColumn())err('Account unavailable',404);
}
