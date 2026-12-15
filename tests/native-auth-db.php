<?php
if(PHP_SAPI!=='cli'||getenv('CI')!=='true'||getenv('MV_NATIVE_TEST')!=='DISPOSABLE')throw new RuntimeException('Disposable CI only');
$db=new PDO('mysql:host=127.0.0.1;port=3306;dbname=mayuric_native_ci;charset=utf8mb4','root','ci_disposable_only',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
class NativeTestError extends RuntimeException {}
function err($m,$c=400){global $db;if($db->inTransaction())$db->rollBack();throw new NativeTestError($m,$c);}
function ok($v,$name){if(!$v)throw new RuntimeException('FAIL '.$name);echo "PASS $name\n";}
function fails($fn,$status,$name){try{$fn();}catch(NativeTestError $e){ok($e->getCode()===$status,$name);return;}throw new RuntimeException('Expected rejection '.$name);}
define('MAYURIC_AUTH',true);require dirname(__DIR__).'/auth_security.php';
define('MAYURIC_RATE_LIMIT',true);require dirname(__DIR__).'/rate_limit.php';
define('MAYURIC_NATIVE_INTERNAL',true);define('MAYURIC_NATIVE_AUTH',true);require dirname(__DIR__).'/native_auth.php';
$_SERVER['HTTPS']='on';$_SERVER['REMOTE_ADDR']='127.0.0.1';
q("CREATE TABLE users(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,username VARCHAR(20) NOT NULL UNIQUE,name VARCHAR(80) NOT NULL,pass VARCHAR(255) NOT NULL) ENGINE=InnoDB");
q("CREATE TABLE notifs(user_id INT UNSIGNED,type VARCHAR(12),created INT UNSIGNED) ENGINE=InnoDB");
$server=['HTTP_X_MAYURIC_NATIVE'=>'1','HTTP_X_REQ'=>'1','CONTENT_TYPE'=>'application/json'];
mv_native_guard('m_login',$server,true);fails(fn()=>mv_native_guard('m_login',$server,false),405,'no GET login');fails(fn()=>mv_native_guard('m_login',$server+['HTTP_COOKIE'=>'x'],true),403,'cookie isolation');fails(fn()=>mv_native_guard('m_login',$server+['HTTP_ORIGIN'=>'https://other.example'],true),403,'browser origin rejected');fails(fn()=>mv_native_guard('password',$server,true),403,'legacy mutation denied');
fails(fn()=>mv_native_login(['username'=>'unknown','password'=>'password'],false),401,'login never signs up');
ok((int)q('SELECT COUNT(*) FROM users')->fetchColumn()===0,'no implicit account creation');
$input=['username'=>'alice','name'=>'Alice','password'=>'password123'];
$a=mv_native_login($input,true);$uid=(int)$a['account_id'];$id=(string)$uid;
fails(fn()=>mv_native_login($input,true),409,'duplicate signup');
fails(fn()=>mv_native_login(['username'=>'alice','password'=>'wrong'],false),401,'incorrect password');
ok(mv_native_access('Bearer '.$a['access_token'],$id)===$uid,'native access authorized');
fails(fn()=>mv_native_access('Bearer '.$a['access_token'],'999'),409,'account isolation');
$anchor=q('SELECT anchor FROM mv_native_sessions WHERE user_id=?',[$uid])->fetchColumn();ok(mv_auth_token_user(mv_auth_token_hash($anchor))===0,'anchor not usable as browser cookie');
$b=mv_native_refresh($a['refresh_token'],$id);ok($a['refresh_token']!==$b['refresh_token'],'rotation');
fails(fn()=>mv_native_access('Bearer '.$a['access_token'],$id),401,'old access revoked');
fails(fn()=>mv_native_refresh('r.'.str_repeat('0',64),$id),401,'unknown refresh rejected');
ok(mv_native_access('Bearer '.$b['access_token'],$id)===$uid,'unknown refresh does not revoke session');
fails(fn()=>mv_native_refresh($a['refresh_token'],$id),401,'refresh replay revokes family');
fails(fn()=>mv_native_access('Bearer '.$b['access_token'],$id),401,'replayed family inaccessible');
$c=mv_native_login($input,false);$d=mv_native_login($input,false);
mv_native_refresh($c['refresh_token'],$id,true);fails(fn()=>mv_native_access('Bearer '.$c['access_token'],$id),401,'logout revokes one device');
ok(mv_native_access('Bearer '.$d['access_token'],$id)===$uid,'other device stays active');
$legacy=mv_auth_issue($uid);$new=mv_auth_change_password($uid,'password123','newpassword123',mv_auth_token_hash($legacy));
ok(mv_auth_token_user(mv_auth_token_hash($new))===$uid,'legacy password change remains functional');
fails(fn()=>mv_native_access('Bearer '.$d['access_token'],$id),401,'password change revokes native access');
fails(fn()=>mv_native_refresh($d['refresh_token'],$id),401,'password change revokes refresh');
$e=mv_native_login(['username'=>'alice','password'=>'newpassword123'],false);
q('UPDATE mv_native_sessions SET access_exp=UNIX_TIMESTAMP()-1 WHERE user_id=?',[$uid]);fails(fn()=>mv_native_access('Bearer '.$e['access_token'],$id),401,'access expires');
$e=mv_native_refresh($e['refresh_token'],$id);q('DELETE FROM users WHERE id=?',[$uid]);ok((int)q('SELECT COUNT(*) FROM mv_native_sessions')->fetchColumn()===0&&(int)q('SELECT COUNT(*) FROM mv_native_refresh')->fetchColumn()===0,'user deletion cascades native credentials');
fails(fn()=>mv_native_access('Bearer '.$e['access_token'],$id),401,'deleted account denied');
echo "PASS native authentication database regression\n";
