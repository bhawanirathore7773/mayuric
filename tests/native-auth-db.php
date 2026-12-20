<?php
if(PHP_SAPI!=='cli'||getenv('CI')!=='true'||getenv('MV_NATIVE_TEST')!=='DISPOSABLE')throw new RuntimeException('Disposable CI only');
ob_start(); // Allow the final browser-session contract test to issue its CLI cookies.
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
q("CREATE TABLE notifs(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,user_id INT UNSIGNED,type VARCHAR(12),actor INT UNSIGNED NOT NULL DEFAULT 0,data VARCHAR(40) NOT NULL DEFAULT '',created INT UNSIGNED,read_at INT UNSIGNED NULL) ENGINE=InnoDB");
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
$legacy=mv_auth_issue($uid);$version=(int)q('SELECT sess_ver FROM users WHERE id=?',[$uid])->fetchColumn();
foreach(['password123','abcdefgh','alice12345','qwerty123'] as $weak)fails(fn()=>mv_auth_change_password($uid,'password123',$weak,mv_auth_token_hash($legacy)),400,'weak or unchanged new password refused');
ok(mv_auth_token_user(mv_auth_token_hash($legacy))===$uid,'failed password validation preserves session');
q('CREATE TABLE IF NOT EXISTS mv_chat_grants(token_hash CHAR(64) PRIMARY KEY,user_id INT UNSIGNED NOT NULL,expires INT UNSIGNED NOT NULL)');
q('INSERT INTO mv_chat_grants VALUES(?,?,UNIX_TIMESTAMP()+600)',[str_repeat('a',64),$uid]);
$new=mv_auth_change_password($uid,'password123','newpassword123',mv_auth_token_hash($legacy));
ok(!q('SELECT 1 FROM mv_chat_grants WHERE user_id=?',[$uid])->fetchColumn(),'credential rotation atomically revokes chat unlock grants');
ok(mv_auth_token_user(mv_auth_token_hash($new))===$uid,'legacy password change remains functional');
define('MV_AUTH_CONFIG_ADMIN_IDS',[$uid]);
fails(fn()=>mv_config_list($uid+999),404,'configuration non-admin denied');
$adminHash=mv_auth_token_hash($new);$setting=['key'=>'reserved_extra','value'=>['testreserved'],'revision'=>'0','password'=>'newpassword123'];
fails(fn()=>mv_config_update($uid,$adminHash,array_replace($setting,['password'=>'incorrect'])),403,'configuration step-up required');
fails(fn()=>mv_config_update($uid,$adminHash,array_replace($setting,['key'=>'otp_global_hour','value'=>1001])),400,'configuration ceiling enforced');
mv_config_update($uid,$adminHash,$setting);
ok(mv_auth_username_rule('testreserved')==='This username is reserved.','custom reserved name enforced');
fails(fn()=>mv_config_update($uid,$adminHash,$setting),409,'stale configuration revision rejected');
mv_config_update($uid,$adminHash,['key'=>'rename_enabled','value'=>false,'revision'=>'0','password'=>'newpassword123']);
fails(fn()=>mv_auth_rename($uid,'alice_new'),503,'rename kill switch enforced');
mv_config_update($uid,$adminHash,['key'=>'rename_enabled','value'=>true,'revision'=>'1','password'=>'newpassword123']);
ok(mv_config('rename_enabled')===true,'rename switch restored');
mv_config_update($uid,$adminHash,['key'=>'reset_enabled','value'=>false,'revision'=>'0','password'=>'newpassword123']);
fails(fn()=>mv_auth_otp_purpose('reset'),503,'reset kill switch enforced');
ok(mv_auth_otp_purpose('attach')==='attach','other OTP purposes remain available');
mv_config_update($uid,$adminHash,['key'=>'reset_enabled','value'=>true,'revision'=>'1','password'=>'newpassword123']);
mv_config_update($uid,$adminHash,['key'=>'otp_global_hour','value'=>10,'revision'=>'0','password'=>'newpassword123']);
ok(mv_config('otp_global_hour')===10,'SMS ceiling is configurable');
$cfgToken=$adminHash;$epoch=mv_auth_cache_epoch();$cfg=mv_config_snapshot(true)['reserved_extra'];
mv_config_update($uid,$cfgToken,['key'=>'reserved_extra','value'=>array_merge($cfg['value'],['newreserved']),'revision'=>$cfg['revision'],'password'=>'newpassword123']);
ok(mv_auth_cache_epoch()!==$epoch,'policy update invalidates username generation atomically');
ok(mv_auth_username_rule('newreserved')==='This username is reserved.','fresh reserved policy enforced');
ok(mv_audit_verify()['ok'],'audit chain remains valid after policy update');
ok(mv_audit_verify()['ok'],'configuration edits audited');ok((int)q('SELECT sess_ver FROM users WHERE id=?',[$uid])->fetchColumn()===$version+1,'password change increments session version');
fails(fn()=>mv_native_access('Bearer '.$d['access_token'],$id),401,'password change revokes native access');
fails(fn()=>mv_native_refresh($d['refresh_token'],$id),401,'password change revokes refresh');
$e=mv_native_login(['username'=>'alice','password'=>'newpassword123'],false);
$checkpoint=mv_audit_verify();ok($checkpoint['rows']>0,'audit chain verifies');
mv_account_set_status($uid,'restricted',time()+3600,['post'],'test_policy',1);
fails(fn()=>mv_account_guard($uid,'p_create'),403,'restricted post denied');ok(mv_account_guard($uid,'p_feed')['status']==='restricted','restricted feed allowed');
mv_account_set_status($uid,'suspended',time()+3600,[],'test_policy',1);
fails(fn()=>mv_native_access('Bearer '.$e['access_token'],$id),401,'suspension revokes native session');
fails(fn()=>mv_account_guard($uid,'p_feed'),403,'suspended feed denied');ok(mv_account_guard($uid,'me')['status']==='suspended','suspended status access allowed');
ok(mv_account_guard($uid,'system_notifs')['status']==='suspended','suspended system notices allowed');
$notices=mv_system_rows($uid);ok(count(array_filter($notices,fn($n)=>$n['type']==='act_susp'&&$n['system']['critical']))===1,'status notification recorded atomically');
ok(mv_system_notification(['type'=>'act_susp','actor'=>2])===null,'social actor cannot impersonate system');
ok(mv_system_notification(['type'=>'pw_chg','actor'=>0,'data'=>'private text'])['body']!=='private text','system copy ignores stored data');
ok(mv_system_rows($uid+999)===[],'system notices isolated by recipient');
$noticeId=$notices[0]['id'];
fails(fn()=>mv_system_ack($uid+999,['id'=>$noticeId]),404,'foreign system acknowledgement rejected');
fails(fn()=>mv_system_ack($uid,['id'=>$noticeId,'through'=>$noticeId]),400,'bulk system acknowledgement rejected');
ok(mv_account_guard($uid,'system_notif_read')['status']==='suspended','suspended acknowledgement allowed');
ok(mv_system_ack($uid,['id'=>$noticeId])['ok'],'owner acknowledges system notice');
ok(mv_system_ack($uid,['id'=>$noticeId])['ok'],'acknowledgement idempotent');
ok((bool)q('SELECT read_at FROM notifs WHERE id=?',[$noticeId])->fetchColumn(),'acknowledged notice retained');
for($i=0;$i<52;$i++)mv_system_insert($uid,'announce');
$page=mv_system_page($uid);ok(count($page['items'])===50&&is_string($page['cursor']),'system history bounded');
$older=mv_system_page($uid,$page['cursor']);ok(count($older['items'])>0&&!array_intersect(array_column($page['items'],'id'),array_column($older['items'],'id')),'system cursor no overlap');
fails(fn()=>mv_system_page($uid,'bad'),400,'invalid cursor rejected');
try{mv_system_insert($uid,'act_warn','https://untrusted.invalid');throw new LogicException('Unsafe ref accepted');}catch(InvalidArgumentException $refError){ok(true,'unsafe notification reference refused');}
q('UPDATE users SET status_until=UNIX_TIMESTAMP()-1 WHERE id=?',[$uid]);ok(mv_account_status($uid)['status']==='active','timed suspension expires');
$e=mv_native_login(['username'=>'alice','password'=>'newpassword123'],false);
ok(mv_audit_verify($checkpoint)['ok'],'status events chained and original external checkpoint retained');
try{mv_audit_verify(['rows'=>$checkpoint['rows'],'head'=>str_repeat('f',64)]);throw new LogicException('Invalid checkpoint accepted');}catch(RuntimeException $checkpointError){ok(str_contains($checkpointError->getMessage(),'checkpoint mismatch'),'invalid external checkpoint rejected');}
ok(!mv_account_feature_allowed(['status'=>'restricted','features'=>['message']],'message'),'background message restriction enforced');
ok(mv_account_feature_allowed(['status'=>'restricted','features'=>['post']],'message'),'unrelated restrictions preserve messaging');
ok(!mv_account_feature_allowed(['status'=>'suspended','features'=>[]],'message'),'suspended account cannot deliver messages');
ok(mv_account_action_feature('call_end')===null&&mv_account_action_feature('gc_leave')===null,'call cleanup is not blocked by feature restriction');
ok(mv_account_action_feature('s_highlight_cover')==='post'&&mv_account_action_feature('p_pin')==='post','remaining publication actions classified');
$originalAction=q('SELECT action FROM mv_auth_audit_log WHERE id=1')->fetchColumn();
q("UPDATE mv_auth_audit_log SET action='tampered' WHERE id=1");
try{mv_audit_verify();throw new LogicException('Tamper was not detected');}catch(RuntimeException $auditError){ok(str_contains($auditError->getMessage(),'Audit chain mismatch'),'audit detects committed row tampering');}
q('UPDATE mv_auth_audit_log SET action=? WHERE id=1',[$originalAction]);ok(mv_audit_verify()['ok'],'restored disposable audit fixture verifies');
q('UPDATE mv_native_sessions SET access_exp=UNIX_TIMESTAMP()-1 WHERE user_id=?',[$uid]);fails(fn()=>mv_native_access('Bearer '.$e['access_token'],$id),401,'access expires');
$e=mv_native_refresh($e['refresh_token'],$id);q('DELETE FROM users WHERE id=?',[$uid]);ok((int)q('SELECT COUNT(*) FROM mv_native_sessions')->fetchColumn()===0&&(int)q('SELECT COUNT(*) FROM mv_native_refresh')->fetchColumn()===0,'user deletion cascades native credentials');
fails(fn()=>mv_native_access('Bearer '.$e['access_token'],$id),401,'deleted account denied');
echo "PASS native authentication database regression\n";

fails(fn()=>mv_native_guard('p_react',$server,true),403,'native Posts default off');
define('MAYURIC_NATIVE_POSTS',true);
$_GET=['a'=>'p_media','pk'=>'AbCd1234567','pos'=>'0','v'=>'thumb','account'=>'1'];
mv_native_guard('p_media',$server,false);
ok(mv_native_posts_enabled(),'native Posts explicitly enabled');
$_GET['v']='full';fails(fn()=>mv_native_guard('p_media',$server,false),400,'native media only bounded thumbs');
$_GET['v']='thumb';$_GET['path']='/private';fails(fn()=>mv_native_guard('p_media',$server,false),400,'arbitrary media parameters refused');
fails(fn()=>mv_native_guard('follow',$server,false),405,'follow requires POST');
mv_native_guard('follow',$server,true);
mv_native_post_input('follow',['id'=>1,'on'=>true]);
fails(fn()=>mv_native_post_input('follow',['id'=>1]),400,'follow explicit desired state');
fails(fn()=>mv_native_post_input('follow',['id'=>1,'on'=>'false']),400,'follow strict boolean');
mv_native_post_input('p_react',['pk'=>'AbCd1234567','emoji'=>1]);
fails(fn()=>mv_native_post_input('p_react',['pk'=>'AbCd1234567','emoji'=>'1']),400,'reaction strict integer');
fails(fn()=>mv_native_post_input('p_react',['pk'=>'AbCd1234567','emoji'=>1,'uid'=>1]),400,'unexpected mutation fields refused');
mv_native_post_input('p_cmt_add',['pk'=>'AbCd1234567','body'=>'test','client_key'=>str_repeat('a',32),'parent'=>0]);
fails(fn()=>mv_native_post_input('p_cmt_add',['pk'=>'AbCd1234567','body'=>'test','client_key'=>'bad','parent'=>0]),400,'comment attempt key required');
mv_native_post_input('p_cmt_add',['pk'=>'AbCd1234567','body'=>'test','client_key'=>str_repeat('a',32),'parent'=>'1']);
fails(fn()=>mv_native_post_input('p_cmt_add',['pk'=>'AbCd1234567','body'=>'test','client_key'=>str_repeat('a',32),'parent'=>'-1']),400,'invalid nested comment parent');

$z=mv_native_login(['username'=>'cleanup_test','name'=>'Cleanup','password'=>'password123'],true);$zu=(int)$z['account_id'];$live=mv_native_login(['username'=>'cleanup_test','password'=>'password123'],false);q('UPDATE mv_native_sessions SET exp=UNIX_TIMESTAMP()-1 WHERE access_h=?',[mv_native_hash($z['access_token'],'a')]);$dry=mv_native_cleanup(25,false);ok($dry['dry_run']&&$dry['candidates']>=1&&$dry['removed']===0,'native cleanup dry run');$applied=mv_native_cleanup(25,true);ok($applied['removed']>=1,'expired native session cleanup');ok(mv_native_access('Bearer '.$live['access_token'],(string)$zu)===$zu,'cleanup preserves live session');

mv_native_post_input('p_create',['client_key'=>str_repeat('c',32),'caption'=>'Text','audience'=>1,'token'=>'']);
fails(fn()=>mv_native_post_input('p_create',['client_key'=>str_repeat('c',32),'caption'=>'','audience'=>1,'token'=>'']),400,'empty post denied');
fails(fn()=>mv_native_post_input('p_create',['client_key'=>str_repeat('c',32),'caption'=>'Text','audience'=>3,'token'=>'']),400,'unsupported audience denied');
fails(fn()=>mv_native_post_input('p_create',['client_key'=>str_repeat('c',32),'caption'=>'Text','audience'=>1,'token'=>'../file']),400,'arbitrary stage token denied');
fails(fn()=>mv_native_guard('p_up',$server,true),415,'native upload requires multipart');

fails(fn()=>mv_native_guard('p_chunk_start',$server,true),403,'native chunks default disabled');
fails(fn()=>mv_native_post_input('p_create',['client_key'=>str_repeat('b',32),'caption'=>'Test','audience'=>1,'tokens'=>str_repeat('a',32)]),403,'multi publish default disabled');
define('MAYURIC_NATIVE_GALLERY',true);
ok(mv_native_gallery_enabled(),'native gallery explicit opt in');
mv_native_gallery_input('p_chunk_start',['token'=>str_repeat('a',32),'total'=>24000000]);
fails(fn()=>mv_native_gallery_input('p_chunk_start',['token'=>str_repeat('a',32),'total'=>24000001]),413,'native video cap');
fails(fn()=>mv_native_gallery_input('p_chunk_put',['token'=>str_repeat('a',32),'offset'=>'-1']),400,'negative chunk offset');
fails(fn()=>mv_native_gallery_input('p_chunk_put',['token'=>str_repeat('a',32),'offset'=>'0','handle'=>'file']),400,'local handle never sent to PHP');
fails(fn()=>mv_native_multi_tokens(str_repeat('a',32).','.str_repeat('a',32)),400,'duplicate media token');
fails(fn()=>mv_native_multi_tokens('../private'),400,'invalid native media token');
ok(count(mv_native_multi_tokens(str_repeat('a',32).','.str_repeat('b',32)))===2,'ordered native media tokens');
mv_native_post_input('p_create',['client_key'=>str_repeat('c',32),'caption'=>'Mixed post','audience'=>1,'tokens'=>str_repeat('a',32).','.str_repeat('b',32)]);
$_GET=['a'=>'p_chunk_status','token'=>str_repeat('a',32)];mv_native_guard('p_chunk_status',$server,false);
$_GET['uid']='7';fails(fn()=>mv_native_guard('p_chunk_status',$server,false),400,'chunk query account override rejected');

// Lost-phone recovery: no actual provider call; create disposable verified OTP grants.
ok(!mv_recovery_enabled(),'recovery disabled without protected opt-in');
define('MV_AUTH_RECOVERY_ENABLED',true);define('MV_AUTH_PHONE_ENABLED',true);define('MV_AUTH_MASTER_KEY',hash('sha256','disposable recovery fixture'));define('APP_ENV','dev');define('MV_AUTH_SMS_LOG',sys_get_temp_dir().'/unused-mv-test-otp.log');
$ids=[];foreach(['reviewer_one','reviewer_two','recovery_target'] as $name){q('INSERT INTO users(username,name,pass) VALUES(?,?,?)',[$name,$name,password_hash('Disposable!123',PASSWORD_DEFAULT)]);$ids[]=(int)$db->lastInsertId();}
[$ra,$rb,$target]=$ids;define('MV_AUTH_RECOVERY_REVIEWER_IDS',[$ra,$rb]);
q("INSERT INTO app_config(config_key,config_value) VALUES('recovery_enabled','true')");mv_config_snapshot(true);
ok(mv_recovery_enabled(),'explicit recovery opt-in');
mv_auth_phone_schema();$oldPhone='+919876543210';$newPhone='+919876543211';
q('INSERT INTO mv_auth_phone_accounts(user_id,phone_blind_idx,phone_box,verified_at) VALUES(?,?,?,UNIX_TIMESTAMP())',[$target,mv_auth_phone_index($oldPhone),mv_auth_phone_box($oldPhone)]);
$oldToken=mv_auth_issue($target);$ha=mv_auth_token_hash(mv_auth_issue($ra));$hb=mv_auth_token_hash(mv_auth_issue($rb));
function recoveryFixtureGrant($phone){
 $id=bin2hex(random_bytes(16));$grant=bin2hex(random_bytes(32));q('INSERT INTO mv_auth_otp_requests(id,purpose,phone_blind_idx,code_hmac,device_hash,ip_hash,pow_hash,expires,created,delivery,verified_at,grant_hash,grant_expires) VALUES(?,?,?,?,?,?,?,UNIX_TIMESTAMP()+300,UNIX_TIMESTAMP(),1,UNIX_TIMESTAMP(),?,UNIX_TIMESTAMP()+900)',[$id,'recovery',mv_auth_phone_index($phone),str_repeat('a',64),mv_auth_device(),str_repeat('b',64),hash('sha256',$id),hash('sha256',$grant)]);return $grant;
}
$req=mv_recovery_create(['username'=>'recovery_target','phone'=>$newPhone,'grant'=>recoveryFixtureGrant($newPhone)]);
ok($req['state']==='pending','generic recovery receipt');
ok(mv_recovery_status($req)['state']==='pending','pending status tracked');
fails(fn()=>mv_recovery_status(array_replace($req,['ticket'=>str_repeat('a',64)])),404,'invalid receipt denied');
fails(fn()=>mv_recovery_queue($target),404,'non-reviewer queue denied');
ok(count(mv_recovery_queue($ra)['items'])===1,'reviewer queue scoped');
$decision=['request_id'=>$req['request_id'],'decision'=>'approve','evidence_ref'=>'private-case-one','independent_verified'=>true,'password'=>'Disposable!123'];
fails(fn()=>mv_recovery_decide($ra,$ha,array_replace($decision,['independent_verified'=>false])),400,'independent review attestation required');
fails(fn()=>mv_recovery_decide($ra,$ha,array_replace($decision,['password'=>'wrong'])),403,'reviewer step-up required');
ok(mv_recovery_decide($ra,$ha,$decision)['state']==='first_review','first review does not approve recovery');
fails(fn()=>mv_recovery_decide($ra,$ha,$decision),409,'same reviewer cannot approve twice');
fails(fn()=>mv_recovery_decide($rb,$hb,$decision),409,'same evidence reference rejected');
ok(mv_recovery_decide($rb,$hb,array_replace($decision,['evidence_ref'=>'private-case-two']))['state']==='approved','independent second review approves');
$redeem=$req+['phone'=>$newPhone,'grant'=>recoveryFixtureGrant($newPhone),'password'=>'NewSecret!456'];
fails(fn()=>mv_recovery_redeem($redeem),403,'security hold enforced');
q('UPDATE mv_auth_recovery SET approved_at=UNIX_TIMESTAMP()-90000 WHERE id=?',[$req['request_id']]);
q('UPDATE mv_auth_otp_requests SET created=UNIX_TIMESTAMP()-10000 WHERE grant_hash=?',[hash('sha256',$redeem['grant'])]);
fails(fn()=>mv_recovery_redeem($redeem),403,'stale pre-hold OTP rejected');
$redeem['grant']=recoveryFixtureGrant($newPhone);
ok(mv_recovery_redeem($redeem)['ok'],'approved recovery succeeds with fresh OTP');
ok(mv_auth_token_user(mv_auth_token_hash($oldToken))===0,'recovery revokes old session');
ok(password_verify('NewSecret!456',q('SELECT pass FROM users WHERE id=?',[$target])->fetchColumn()),'password rotated');
ok(q('SELECT phone_blind_idx FROM mv_auth_phone_accounts WHERE user_id=?',[$target])->fetchColumn()===mv_auth_phone_index($newPhone),'phone rotated');
fails(fn()=>mv_recovery_redeem($redeem),403,'recovery receipt cannot be redeemed again');
ok(mv_recovery_status($req)['state']==='completed','completed receipt tracking retained');
$targetToken=mv_auth_token_hash(mv_auth_issue($target));$cancelPhone='+919876543212';
$cancel=mv_recovery_create(['username'=>'recovery_target','phone'=>$cancelPhone,'grant'=>recoveryFixtureGrant($cancelPhone)]);
ok(count(mv_recovery_pending($target)['items'])===1,'owner can see pending recovery');
ok(mv_recovery_pending($ra)['items']===[],'pending recovery isolated by account');
fails(fn()=>mv_recovery_cancel($ra,$ha,['request_id'=>$cancel['request_id'],'password'=>'Disposable!123']),404,'foreign account cannot cancel recovery');
ok(mv_recovery_cancel($target,$targetToken,['request_id'=>$cancel['request_id'],'password'=>'NewSecret!456'])['ok'],'owner can cancel recovery');
ok(mv_recovery_status($cancel)['state']==='rejected','cancelled request is closed');
fails(fn()=>mv_recovery_decide($ra,$ha,array_replace($decision,['request_id'=>$cancel['request_id']])),404,'closed recovery cannot be approved');
$unknown=mv_recovery_create(['username'=>'unknown_recovery','phone'=>'+919876543213','grant'=>recoveryFixtureGrant('+919876543213')]);
ok($unknown['state']==='pending'&&mv_recovery_status($unknown)['state']==='pending','unknown account receives generic receipt');
ok(count(mv_recovery_queue($ra)['items'])===0,'unknown account excluded from reviewer queue');
ok(mv_audit_verify()['ok'],'recovery events preserve audit chain');

// Legacy ciphertext compatibility, key rotation, bound integrity and retention.
$legacyBox=q('SELECT phone_box FROM mv_auth_phone_accounts WHERE user_id=?',[$target])->fetchColumn();
$stableIndex=mv_auth_phone_index($newPhone);
ok(mv_auth_phone_open($legacyBox,$stableIndex)===$newPhone,'legacy encrypted phone opens');
define('MV_AUTH_BOX_KEYS',['k1'=>hash('sha256','disposable old box key'),'k2'=>hash('sha256','disposable new box key')]);define('MV_AUTH_BOX_ACTIVE','k2');
$box=mv_auth_phone_box($newPhone);ok(str_starts_with($box,'v2:k2:')&&mv_auth_phone_open($box,$stableIndex)===$newPhone,'versioned ciphertext roundtrip');
ok(mv_auth_phone_box($newPhone)!==$box,'random nonce per encryption');
ok(mv_auth_phone_index($newPhone)===$stableIndex,'blind index stable across box rotation');
try{mv_auth_phone_open($box,str_repeat('f',64));throw new LogicException('Wrong blind index accepted');}catch(RuntimeException $cryptoError){ok(true,'phone box bound to blind index');}
try{mv_auth_phone_open(str_replace('v2:k2:','v2:k9:',$box),$stableIndex);throw new LogicException('Unknown key accepted');}catch(RuntimeException $cryptoError){ok(true,'unknown key rejected');}
$dry=mv_auth_rewrap_batch(0,500);ok($dry['eligible']>=1&&$dry['rewrapped']===0,'rewrap dry run read-only');
ok(q('SELECT phone_box FROM mv_auth_phone_accounts WHERE user_id=?',[$target])->fetchColumn()===$legacyBox,'dry run preserves stored ciphertext');
ok(mv_auth_rewrap_batch(0,500,true)['rewrapped']>=1,'legacy ciphertext rewrapped');
ok(mv_auth_phone_open(q('SELECT phone_box FROM mv_auth_phone_accounts WHERE user_id=?',[$target])->fetchColumn(),$stableIndex)===$newPhone,'rewrapped ciphertext preserves phone');
ok(mv_auth_rewrap_batch(0,500,true)['eligible']===0,'rewrap idempotent');
ok((int)mv_auth_login_row($newPhone)['id']===$target,'phone login lookup preserved');
$epoch=mv_auth_cache_epoch();$cacheKey=mv_auth_cache_key('alice',$epoch);
$db->beginTransaction();mv_auth_cache_bump();$db->rollBack();ok(mv_auth_cache_epoch()===$epoch,'cache epoch rollback');
$db->beginTransaction();mv_auth_cache_bump();$db->commit();ok(mv_auth_cache_key('alice',mv_auth_cache_epoch())!==$cacheKey,'committed mutation invalidates old generation');
ok(mv_auth_cache_unpack(['key'=>$cacheKey,'value'=>false,'expires'=>time()+3],$cacheKey)===false,'cache false preserved');
ok(mv_auth_cache_unpack(['key'=>$cacheKey,'value'=>true,'expires'=>time()-1],$cacheKey)===null,'expired cache ignored');
ok(mv_auth_cache_unpack(['key'=>$cacheKey,'value'=>true,'expires'=>time()+3],mv_auth_cache_key('alice',mv_auth_cache_epoch()))===null,'stale generation ignored');
q('UPDATE mv_auth_recovery SET expires=UNIX_TIMESTAMP()-2592001 WHERE id=?',[$unknown['request_id']]);
$dry=mv_auth_retention(500);ok($dry['counts']['mv_auth_recovery']>=1,'retention preview includes aged recovery');
ok((bool)q('SELECT 1 FROM mv_auth_recovery WHERE id=?',[$unknown['request_id']])->fetchColumn(),'retention preview does not delete');
mv_auth_retention(500,true);
ok(!q('SELECT 1 FROM mv_auth_recovery WHERE id=?',[$unknown['request_id']])->fetchColumn(),'aged recovery removed');
ok((bool)q('SELECT 1 FROM mv_auth_recovery WHERE id=?',[$req['request_id']])->fetchColumn(),'recent completed receipt retained');
ok(mv_audit_verify()['ok'],'retention preserves audit chain');

ok(mv_auth_otp_device('attach',$ra)!==mv_auth_otp_device('attach',$rb),'attach OTP scoped to account as well as device');
ok(mv_auth_otp_device('recovery',$ra)===mv_auth_device(),'anonymous recovery device remains compatible');
fails(fn()=>mv_auth_otp_device('attach',0),401,'anonymous attach proof denied');
$attachPhone='+919876543214';$attachId=bin2hex(random_bytes(16));$attachGrant=bin2hex(random_bytes(32));
q('INSERT INTO mv_auth_otp_requests(id,purpose,phone_blind_idx,code_hmac,device_hash,ip_hash,pow_hash,expires,created,delivery,verified_at,grant_hash,grant_expires) VALUES(?,?,?,?,?,?,?,UNIX_TIMESTAMP()+300,UNIX_TIMESTAMP(),1,UNIX_TIMESTAMP(),?,UNIX_TIMESTAMP()+900)',[$attachId,'attach',mv_auth_phone_index($attachPhone),str_repeat('a',64),mv_auth_otp_device('attach',$ra),str_repeat('b',64),hash('sha256',$attachId),hash('sha256',$attachGrant)]);
$db->beginTransaction();fails(fn()=>mv_auth_grant_lock($attachGrant,$attachPhone,'attach',$rb),403,'attach grant cannot cross accounts');
$db->beginTransaction();ok(mv_auth_grant_lock($attachGrant,$attachPhone,'attach',$ra)['id']===$attachId,'attach grant usable by intended account');$db->rollBack();
ok(mv_config_valid('otp_ttl_seconds',120)&&!mv_config_valid('otp_ttl_seconds',301),'OTP lifetime bounded');
ok(mv_config_valid('otp_max_attempts',3)&&!mv_config_valid('otp_max_attempts',6),'OTP attempts bounded');

// Key usage, retention minimization and configuration generation consistency.
$inventory=mv_auth_rewrap_batch(0,500);
ok($inventory['active_key']==='k2'&&($inventory['key_usage']['k2']??0)>=1,'verified inventory counts versioned ciphertext');
$legacyKey=mv_auth_box_key('k1');$nonce=random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);
$oldVersion='v2:k1:'.base64_encode($nonce.sodium_crypto_secretbox($newPhone,$nonce,$legacyKey));sodium_memzero($legacyKey);
ok(mv_auth_phone_open($oldVersion,$stableIndex)===$newPhone,'previous versioned key decrypts');
$raw=base64_decode(explode(':',$box,3)[2],true);$raw[strlen($raw)-1]=chr(ord($raw[strlen($raw)-1])^1);
try{mv_auth_phone_open('v2:k2:'.base64_encode($raw),$stableIndex);throw new LogicException('Tampered box accepted');}catch(RuntimeException $cryptoError){ok(true,'tampered ciphertext denied');}
foreach([$req,$cancel] as $closed){$row=q('SELECT old_phone_hash,new_phone_hash,sess_ver,first_ref,second_ref FROM mv_auth_recovery WHERE id=?',[$closed['request_id']])->fetch();ok($row['old_phone_hash']===null&&$row['new_phone_hash']===str_repeat('0',64)&&$row['sess_ver']===null&&$row['first_ref']===null&&$row['second_ref']===null,'terminal recovery metadata minimized');}
$epoch=mv_auth_cache_epoch();ok(mv_auth_cache_invalidate()['epoch']===$epoch&&mv_auth_cache_epoch()===$epoch,'cache invalidation preview is read-only');
ok(mv_auth_cache_invalidate(true)['epoch']!==$epoch,'operator invalidates generation');


foreach(['аdmin','admіn','Ａdmin','adｍin','a'.chr(0).'bc','ad'."\u{200D}".'min','12.34','123_4'] as $invalid)ok(mv_auth_username_rule($invalid)!==null,'non-ASCII or letterless username rejected');
foreach(['4dm1n','5upp0rt','rnayuric','mayuric_support','mayur1c.0fficial','s3cur1ty'] as $reserved)ok(mv_auth_username_rule($reserved)==='This username is reserved.','reserved confusable rejected');
ok(mv_auth_username_rule('rathore_123')===null,'ordinary ASCII username accepted');


// MSG91 default widget contract: no provider credentials or network calls in CI.
define('MV_AUTH_SMS_PROVIDER','msg91_widget');define('MV_AUTH_MSG91_KEY','disposable-widget-authkey');define('MV_AUTH_MSG91_WIDGET_ID','disposable_widget_id');
ok(mv_auth_phone_enabled(),'widget enables phone verification without custom template');
// Pure HTTP request regression: fixture credentials only; no calls to MSG91.
$wireKey='fixture-server-authkey';
$wire=mv_auth_widget_http_request('verifyAccessToken',['access-token'=>'fixture.payload.signature'],$wireKey);
ok($wire['url']==='https://api.msg91.com/api/v5/widget/verifyAccessToken','widget access-token verification uses documented API host');
ok(in_array('authkey: '.$wireKey,$wire['headers'],true)&&in_array('content-type: application/json',$wire['headers'],true),'server Authkey is sent as an HTTP header');
ok(json_decode($wire['body'],true)===['access-token'=>'fixture.payload.signature']&&!str_contains($wire['body'],$wireKey),'verification JSON body contains only the access token');
foreach(['sendOtp','verifyOtp'] as $op){
 $request=mv_auth_widget_http_request($op,['widgetId'=>'fixture-widget'],$wireKey);
 ok($request['url']==='https://api.msg91.com/api/v5/widget/'.$op&&in_array('authkey: '.$wireKey,$request['headers'],true),'existing server OTP operations retain API host and header');
}
ok(mv_auth_widget_http_request('unknownOperation',[],$wireKey)===null,'unknown widget operations refused');
$webWire=mv_auth_widget_http_request('verifyAccessToken',['access-token'=>'fixture.payload.signature'],$wireKey,true);
ok($webWire['url']==='https://control.msg91.com/api/v5/widget/verifyAccessToken','web proof uses the requested playbook endpoint');
ok(!in_array('authkey: '.$wireKey,$webWire['headers'],true),'web proof does not send its Authkey as a header');
ok(json_decode($webWire['body'],true)===['authkey'=>$wireKey,'access-token'=>'fixture.payload.signature'],'web proof sends only server Authkey and token');
ok(mv_auth_widget_http_request('sendOtp',['access-token'=>'fixture.payload.signature'],$wireKey,true)===null,'web proof transport accepts verification only');
ok(mv_auth_widget_http_request('verifyAccessToken',['authkey'=>'caller-value','access-token'=>'fixture.payload.signature'],$wireKey,true)===null,'caller cannot supply an Authkey');
// Both string and exact integer success identifiers are lossless and remain
// subject to the original blind-index match. Never accept an error response.
ok(mv_auth_widget_verified_phone(['type'=>'success','message'=>'919876543210'])==='919876543210','string verified number');
ok(mv_auth_widget_verified_phone(['type'=>'success','message'=>919876543210])==='919876543210','exact integer verified number');
foreach([['type'=>'error','message'=>919876543210],['type'=>'success','message'=>919876543210.0],['type'=>'success','message'=>['identifier'=>'919876543210']],['type'=>'success','message'=>'9876543210']] as $bad)ok(mv_auth_widget_verified_phone($bad)===null,'unverified or ambiguous phone response refused');
foreach([
 ['ip_not_whitelisted',['type'=>'error','code'=>418,'message'=>'fixture private data']],
 ['invalid_authkey',['type'=>'error','code'=>207]],
 ['authkey_rejected',['type'=>'error','message'=>'Invalid Authkey']],
 ['access_token_replayed',['type'=>'error','message'=>'Access Token Already Verified']],
 ['access_token_rejected',['type'=>'error','message'=>'Invalid Access Token']],
 ['unexpected_success_shape',['type'=>'success','message'=>['secret'=>'fixture']]],
 ['provider_rejected',['type'=>'error','message'=>'unknown private response']],
 ['success',['type'=>'success','message'=>919876543210]]
] as [$kind,$data])ok(mv_auth_widget_response_kind($data,'verifyAccessToken')===$kind,'provider status reduced to fixed category');

ok(mv_auth_widget_http_request('verifyAccessToken',['authkey'=>$wireKey],$wireKey)===null,'Authkey never accepted in widget JSON body');
ok(mv_auth_widget_http_request('verifyAccessToken',[],"bad\r\nheader")===null,'invalid header credentials refused');

mv_auth_phone_require();
function widgetFixture($phone,$purpose='signup',$uid=0,$delivered=true,$expiry=300){
 $id=bin2hex(random_bytes(16));$device=mv_auth_otp_device($purpose,$uid);
 q('INSERT INTO mv_auth_otp_requests(id,purpose,phone_blind_idx,code_hmac,device_hash,ip_hash,pow_hash,expires,created,delivery) VALUES(?,?,?,?,?,?,?,UNIX_TIMESTAMP()+?,UNIX_TIMESTAMP(),?)',[$id,$purpose,mv_auth_phone_index($phone),mv_auth_widget_marker(),$device,str_repeat('b',64),hash('sha256',$id),$expiry,(int)$delivered]);
 return $id;
}
$wphone='+919876543299';$wid=widgetFixture($wphone);
$send=function($op,$data)use($wphone){ok($op==='sendOtp'&&$data===['widgetId'=>MV_AUTH_MSG91_WIDGET_ID,'identifier'=>substr($wphone,1)],'widget send uses server-selected widget and international number');return ['type'=>'success','message'=>'fixture-provider-req'];};
ok(mv_auth_widget_send($wid,$wphone,$send),'provider request linked');
$valid=function($op,$data)use($wphone){
 if($op==='verifyOtp'){ok($data===['widgetId'=>MV_AUTH_MSG91_WIDGET_ID,'reqId'=>'fixture-provider-req','otp'=>'123456'],'verify uses stored provider request');return ['type'=>'success','message'=>'fixture.payload.signature'];}
 ok($op==='verifyAccessToken'&&$data===['access-token'=>'fixture.payload.signature'],'token validated server-side');return ['type'=>'success','message'=>substr($wphone,1)];
};
$verify=['purpose'=>'signup','request_id'=>$wid,'code'=>'123456'];
$never=function(){throw new LogicException('Unexpected provider call');};
fails(fn()=>mv_auth_otp_verify(array_replace($verify,['purpose'=>'reset']),0,$never),400,'widget purpose mismatch rejected before provider');
fails(fn()=>mv_auth_otp_verify($verify,0,fn()=>['type'=>'error','message'=>'Invalid OTP']),400,'HTTP success alone cannot verify code');
fails(fn()=>mv_auth_otp_verify($verify,0,fn($op)=>$op==='verifyOtp'?['type'=>'success','message'=>'fixture.payload.signature']:['type'=>'success','message'=>'919876543298']),400,'provider verified number must match blind index');
fails(fn()=>mv_auth_otp_verify($verify,0,fn($op)=>$op==='verifyOtp'?['type'=>'success','message'=>'fixture.payload.signature']:['type'=>'error','message'=>'Access Token Already Verified']),400,'provider token replay not trusted');
ok((int)q('SELECT attempts FROM mv_auth_otp_requests WHERE id=?',[$wid])->fetchColumn()===3,'widget failures consume local attempt budget');
$wgrant=mv_auth_otp_verify($verify,0,$valid);
ok(preg_match('/^[a-f0-9]{64}$/D',$wgrant['grant'])===1&&!isset($wgrant['token']),'only local opaque grant returned');
fails(fn()=>mv_auth_otp_verify($verify,0,$never),400,'widget OTP cannot issue second grant');
$db->beginTransaction();$locked=mv_auth_grant_lock($wgrant['grant'],$wphone,'signup');ok($locked['id']===$wid,'existing grant validation accepts verified widget request');$db->rollBack();
$missing=widgetFixture($wphone);fails(fn()=>mv_auth_otp_verify(array_replace($verify,['request_id'=>$missing]),0,$never),400,'missing provider mapping fails closed');
$expired=widgetFixture($wphone,'signup',0,true,-1);fails(fn()=>mv_auth_otp_verify(array_replace($verify,['request_id'=>$expired]),0,$never),400,'local expiry enforced before provider');
$foreign=widgetFixture($wphone);q('UPDATE mv_auth_otp_requests SET device_hash=? WHERE id=?',[str_repeat('c',64),$foreign]);fails(fn()=>mv_auth_otp_verify(array_replace($verify,['request_id'=>$foreign]),0,$never),400,'widget device binding enforced');
$limited=widgetFixture($wphone);q('UPDATE mv_auth_otp_requests SET attempts=max_attempts WHERE id=?',[$limited]);fails(fn()=>mv_auth_otp_verify(array_replace($verify,['request_id'=>$limited]),0,$never),400,'widget attempt limit enforced');
$duplicate=widgetFixture($wphone);try{mv_auth_widget_send($duplicate,$wphone,$send);throw new LogicException('Duplicate provider request accepted');}catch(PDOException $e){ok((int)($e->errorInfo[1]??0)===1062,'provider request cannot bind to two local requests');}
q('DELETE FROM mv_auth_otp_requests WHERE id=?',[$wid]);ok(!q('SELECT 1 FROM mv_auth_widget_requests WHERE otp_id=?',[$wid])->fetchColumn(),'provider reference removed with OTP retention');
// Exercise the actual send entry point with its proof-of-work and local rate limits.
function widgetSendInput($phone,$purpose){
 $challenge=mv_auth_otp_challenge($purpose)['challenge'];$nonce=0;
 while(!preg_match('/^000[0-3]/D',hash('sha256',$challenge.':'.$nonce)))$nonce++;
 return ['phone'=>$phone,'purpose'=>$purpose,'challenge'=>$challenge,'nonce'=>(string)$nonce,'website'=>''];
}
$actualPhone='+919876543297';$actualInput=widgetSendInput($actualPhone,'signup');$providerCalls=0;
$actualSend=function($op,$data)use(&$providerCalls,$actualPhone){$providerCalls++;ok($op==='sendOtp'&&$data['identifier']===substr($actualPhone,1),'actual send calls widget');return ['type'=>'success','message'=>'fixture-real-send'];};
$actual=mv_auth_otp_send($actualInput,0,$actualSend);
ok($providerCalls===1&&isset($actual['request_id'])&&!isset($actual['reqId'])&&!isset($actual['token']),'actual send exposes only local request');
$row=q('SELECT * FROM mv_auth_otp_requests WHERE id=?',[$actual['request_id']])->fetch();
ok($row['code_hmac']===mv_auth_widget_marker()&&(int)$row['delivery']===1&&$row['phone_blind_idx']===mv_auth_phone_index($actualPhone),'actual send records bound widget OTP');
fails(fn()=>mv_auth_otp_send($actualInput,0,$actualSend),400,'proof of work cannot be replayed');
ok($providerCalls===1,'proof replay never sends second SMS');
$unknownPhone='+919876543296';$unexpected=0;
$unknownSend=mv_auth_otp_send(widgetSendInput($unknownPhone,'reset'),0,function()use(&$unexpected){$unexpected++;return ['type'=>'success','message'=>'must-not-send'];});
ok($unexpected===0&&$unknownSend['message']==="If an account matches, we've sent a code.",'unknown reset does not send or enumerate account');
$unknownRow=q('SELECT delivery FROM mv_auth_otp_requests WHERE id=?',[$unknownSend['request_id']])->fetchColumn();
ok((int)$unknownRow===0,'unknown reset cannot verify');
ok(mv_audit_verify()['ok'],'widget verification audit chain valid');


// Browser default UI contract. Public widget token is distinct from the server-only key.
ok(mv_auth_widget_web_config()===null,'web widget disabled until env vars configured');
putenv('MSG91_AUTHKEY=disposable-web-server-key');putenv('MSG91_TOKEN_AUTH=disposable-web-public-token');
define('MV_AUTH_MSG91_WEB_WIDGET_ID','disposable_web_widget');define('MV_AUTH_WEB_OTP_LOGIN',true);
putenv('MSG91_WEB_WIDGET_ID=disposable_web_override');
ok(mv_auth_widget_web_config()['widgetId']==='disposable_web_override','web environment chooses the active widget');
putenv('MSG91_WEB_WIDGET_ID');
$webConfig=mv_auth_widget_web_config();
ok($webConfig===['widgetId'=>'disposable_web_widget','tokenAuth'=>'disposable-web-public-token','login_enabled'=>true],'browser config contains only public widget values');
putenv('MSG91_TOKEN_AUTH=disposable-web-server-key');ok(mv_auth_widget_web_config()===null,'server authkey cannot be served as widget token');putenv('MSG91_TOKEN_AUTH=disposable-web-public-token');
fails(fn()=>mv_auth_otp_purpose('login'),400,'native/server OTP cannot request passwordless web login');
fails(fn()=>mv_auth_otp_send(['purpose'=>'reset','widget_web'=>true],0,$never,true),400,'unknown reset privacy does not use browser widget');
fails(fn()=>mv_auth_otp_send(['purpose'=>'signup','widget_web'=>true],0,$never,false),400,'non-browser callers cannot create web widget flow');
mv_auth_widget_web_schema();
function webWidgetFixture($phone,$purpose='signup',$uid=0,$expiry=300){
 $id=widgetFixture($phone,$purpose,$uid,true,$expiry);
 q('UPDATE mv_auth_otp_requests SET code_hmac=? WHERE id=?',[mv_auth_widget_web_marker(),$id]);
 q('INSERT INTO mv_auth_widget_requests(otp_id,widget_hash,provider_req) VALUES(?,?,?)',[$id,hash('sha256',mv_auth_widget_web_config()['widgetId']),'web-local-'.$id]);return $id;
}
function webFixtureToken($iat,$tag='valid',$widget='disposable_web_widget'){
 $claims=rtrim(strtr(base64_encode(json_encode(['iat'=>$iat,'exp'=>time()+300,'widgetId'=>$widget,'jti'=>$tag])),'+/','-_'),'=');
 return 'header.'.$claims.'.signature';
}
$webPhone='+919876543295';
$webSend=mv_auth_otp_send(widgetSendInput($webPhone,'signup')+['widget_web'=>true],0,$never,true);
$wr=$webSend['request_id'];$prepared=q('SELECT * FROM mv_auth_otp_requests WHERE id=?',[$wr])->fetch();
ok($prepared['code_hmac']===mv_auth_widget_web_marker()&&(int)$prepared['delivery']===1&&$prepared['phone_blind_idx']===mv_auth_phone_index($webPhone),'web prepare uses existing rate/proof path without sending server OTP');
$webToken=webFixtureToken(time());
$webInput=['purpose'=>'signup','request_id'=>$wr,'access_token'=>$webToken];
$webCalls=0;$webCheck=function($op,$body)use(&$webCalls,$webToken,$webPhone){$webCalls++;ok($op==='verifyAccessToken'&&$body===['access-token'=>$webToken],'web proof calls token validation only');return ['type'=>'success','message'=>(int)substr($webPhone,1)];};
fails(fn()=>mv_auth_otp_verify($webInput,0,$never,false),400,'native callers cannot redeem web widget token');
fails(fn()=>mv_auth_otp_verify($webInput+['code'=>'123456'],0,$never,true),400,'token and six-digit code mutually exclusive');
fails(fn()=>mv_auth_otp_verify(array_replace($webInput,['purpose'=>'attach']),0,$never,true),401,'web phone attachment requires account');
fails(fn()=>mv_auth_otp_verify(array_replace($webInput,['access_token'=>'forged']),0,$never,true),400,'malformed JWT rejected');
fails(fn()=>mv_auth_otp_verify($webInput,0,fn()=>['type'=>'error','message'=>'Access Token Already Verified'],true),400,'provider rejection cannot grant');
fails(fn()=>mv_auth_otp_verify($webInput,0,fn()=>['type'=>'success','message'=>'919876543294'],true),400,'verified identifier must match expected phone');
$staleInput=array_replace($webInput,['access_token'=>webFixtureToken(time()-600,'stale')]);
fails(fn()=>mv_auth_otp_verify($staleInput,0,fn()=>['type'=>'success','message'=>substr($webPhone,1)],true),400,'provider-verified but old JWT denied');
$wrongWidgetInput=array_replace($webInput,['access_token'=>webFixtureToken(time(),'wrong-widget','other_widget')]);
fails(fn()=>mv_auth_otp_verify($wrongWidgetInput,0,fn()=>['type'=>'success','message'=>substr($webPhone,1)],true),400,'different signed widget claim denied');
$webGrant=mv_auth_otp_verify($webInput,0,$webCheck,true);
ok($webCalls===1&&isset($webGrant['grant'])&&!isset($webGrant['access_token']),'verified phone receives only Mayuric grant');
ok(q('SELECT token_hash FROM mv_auth_web_widget_proofs WHERE otp_id=?',[$wr])->fetchColumn()===hash('sha256',$webToken),'only hashed provider token stored');
fails(fn()=>mv_auth_otp_verify($webInput,0,$never,true),400,'same request cannot be redeemed twice');
$wr2=webWidgetFixture($webPhone);fails(fn()=>mv_auth_otp_verify(array_replace($webInput,['request_id'=>$wr2]),0,$never,true),400,'same token cannot redeem another request');
$changedWidget=webWidgetFixture($webPhone);q('UPDATE mv_auth_widget_requests SET widget_hash=? WHERE otp_id=?',[str_repeat('a',64),$changedWidget]);fails(fn()=>mv_auth_otp_verify(array_replace($webInput,['request_id'=>$changedWidget]),0,$never,true),400,'changing the configured widget invalidates outstanding web request');
$expiredWeb=webWidgetFixture($webPhone,'signup',0,-1);fails(fn()=>mv_auth_otp_verify(array_replace($webInput,['request_id'=>$expiredWeb]),0,$never,true),400,'expired local web request rejected');
$foreignWeb=webWidgetFixture($webPhone);q('UPDATE mv_auth_otp_requests SET device_hash=? WHERE id=?',[str_repeat('d',64),$foreignWeb]);fails(fn()=>mv_auth_otp_verify(array_replace($webInput,['request_id'=>$foreignWeb]),0,$never,true),400,'web request cannot be redeemed on another device');
$codeWeb=webWidgetFixture($webPhone);fails(fn()=>mv_auth_otp_verify(['purpose'=>'signup','request_id'=>$codeWeb,'code'=>'123456'],0,$never,true),400,'web request cannot fall back to local code');
$db->beginTransaction();$locked=mv_auth_grant_lock($webGrant['grant'],$webPhone,'signup');ok($locked['id']===$wr,'web grant uses existing signup binding');$db->rollBack();
$db->beginTransaction();fails(fn()=>mv_auth_grant_lock($webGrant['grant'],$webPhone,'login'),403,'signup grant cannot authorize OTP login');
$loginRow=webWidgetFixture($webPhone,'login');$loginToken=webFixtureToken(time(),'login');
$loginGrant=mv_auth_otp_verify(['purpose'=>'login','request_id'=>$loginRow,'access_token'=>$loginToken],0,fn()=>['type'=>'success','message'=>substr($webPhone,1)],true);
ok($loginGrant['expires_in']===300,'OTP login grant expires quickly');
fails(fn()=>mv_auth_widget_login(['phone'=>$webPhone,'grant'=>$loginGrant['grant']],0),403,'OTP login does not create an unknown account');
fails(fn()=>mv_auth_widget_login(['phone'=>$webPhone,'grant'=>$loginGrant['grant']],1),403,'OTP login cannot switch existing session');
q('DELETE FROM mv_auth_otp_requests WHERE id=?',[$wr]);ok(!q('SELECT 1 FROM mv_auth_web_widget_proofs WHERE otp_id=?',[$wr])->fetchColumn(),'proof hash cascades with local OTP retention');
// Successful login issues the same revocable browser token and consumes the grant atomically.
$knownLogin=webWidgetFixture($newPhone,'login');$knownToken=webFixtureToken(time(),'known-login');
$knownGrant=mv_auth_otp_verify(['purpose'=>'login','request_id'=>$knownLogin,'access_token'=>$knownToken],0,fn()=>['type'=>'success','message'=>substr($newPhone,1)],true);
session_start();
ok(mv_auth_widget_login(['phone'=>$newPhone,'grant'=>$knownGrant['grant']],0)['ok'],'verified existing phone creates browser session');
ok((int)$_SESSION['uid']===$target&&mv_auth_token_user($_SESSION['device_hash'])===$target,'OTP login binds revocable Mayuric session');
ok(q('SELECT consumed_at FROM mv_auth_otp_requests WHERE id=?',[$knownLogin])->fetchColumn()!==null,'login grant consumed');
fails(fn()=>mv_auth_widget_login(['phone'=>$newPhone,'grant'=>$knownGrant['grant']],0),403,'OTP login grant replay denied');
session_destroy();
putenv('MSG91_AUTHKEY');putenv('MSG91_TOKEN_AUTH');
ok(mv_auth_widget_web_config()===null&&mv_auth_phone_enabled(),'disabling browser widget preserves existing server mode');
// A server-verified web lookup can disclose a name or absence only after possession.
// Start this independent test with a fresh verification window on the disposable DB.
q('DELETE FROM mv_rate_windows WHERE bucket=?',[hash('sha256','600:otp-verify-device:'.mv_auth_device())]);
foreach([[$newPhone,true],['+919876543254',false]] as [$lookupPhone,$known]){
 $reqId=bin2hex(random_bytes(12));
 $sendLookup=fn($op)=>['type'=>'success','message'=>$reqId];
 if($known){
  $lookup=['request_id'=>widgetFixture($lookupPhone,'reset')];
  ok(mv_auth_widget_send($lookup['request_id'],$lookupPhone,$sendLookup),'linked reset has a provider request');
 }else $lookup=mv_auth_otp_send(widgetSendInput($lookupPhone,'reset')+['identify'=>true],0,$sendLookup,true);
 ok(!isset($lookup['account'])&&!isset($lookup['grant']),'lookup never reveals identity when sending');
 $proof=['request_id'=>$lookup['request_id'],'purpose'=>'reset','code'=>'123456'];
 fails(fn()=>mv_auth_otp_verify($proof,0,fn()=>['type'=>'error','message'=>'invalid'],true),400,'invalid codes do not reveal a match');
 $checkLookup=fn($op)=>['type'=>'success','message'=>$op==='verifyOtp'?'fixture.payload.signature':substr($lookupPhone,1)];
 if($known){
  $result=mv_auth_otp_verify($proof,0,$checkLookup,true);
  ok($result['account']['username']==='recovery_target'&&isset($result['grant']),'confirmed phone identifies reset target');
 }else{
  fails(fn()=>mv_auth_otp_verify($proof,0,$checkLookup,true),404,'confirmed unlinked phone receives useful error');
  ok(!q('SELECT 1 FROM mv_auth_otp_requests WHERE id=? AND grant_hash IS NOT NULL',[$proof['request_id']])->fetchColumn(),'no grant for unlinked phone');
 }
 fails(fn()=>mv_auth_otp_verify($proof,0,$checkLookup,true),400,'lookup result cannot be replayed');
}
ok(mv_audit_verify()['ok'],'web proof audit chain valid');
