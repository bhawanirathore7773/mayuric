<?php
function err($m,$code=400){throw new InvalidArgumentException($m,$code);}
define('MAYURIC_CHAT_SCHEDULE',true);require __DIR__.'/../chat_schedule.php';
function ck($v){if(!$v)throw new RuntimeException('Assertion failed');}
function rejects($f){try{$f();}catch(InvalidArgumentException $e){return;}throw new RuntimeException('Expected rejection');}
$now=1800000000;ck(mv_sched_time($now+60,$now)===$now+60);
rejects(fn()=>mv_sched_time($now,$now));rejects(fn()=>mv_sched_time($now+61,$now));rejects(fn()=>mv_sched_time((string)($now+60),$now));rejects(fn()=>mv_sched_time($now+367*86400,$now));
ck(mv_sched_body('  Happy birthday 🎉  ')==='Happy birthday 🎉');rejects(fn()=>mv_sched_body(''));rejects(fn()=>mv_sched_body('[[img:unsafe]]'));rejects(fn()=>mv_sched_body(str_repeat('x',2001)));
echo "PASS schedule input validation\n";
