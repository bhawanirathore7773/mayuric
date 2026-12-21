<?php
if(!defined('MAYURIC_AUTH')){http_response_code(404);exit;}
function mv_auth_guard($action,$method,$header,$site){
 if(!in_array($method,['GET','POST'],true))err('Method not allowed',405);
 if(in_array($site,['cross-site','same-site'],true))err('Cross-origin request denied',403);
 if(in_array($action,['login','signup','logout','password','push_sub','push_unsub','notif_read','set_act','chat_accept','chat_decline','react','unsend','hide','profile_save','typing','g_unsend','g_invite','g_accept','g_decline','g_join','g_leave','g_role','g_kick','gc_start','gc_sig','gc_leave','call_start','call_answer','call_ice','call_hold','call_end'],true)&&$method!=='POST')err('POST required',405);
 if($method==='POST'&&$header!=='1')err('Bad request',403);
}
function mv_auth_secure(){return isset($_SERVER['HTTPS'])&&!in_array(strtolower((string)$_SERVER['HTTPS']),['','off','0'],true);}
function mv_auth_cookie($name,$value,$expiry,$strict=false){
 return setcookie($name,$value,['expires'=>$expiry,'path'=>'/','httponly'=>true,'samesite'=>$strict?'Strict':'Lax','secure'=>mv_auth_secure()]);
}
function mv_auth_token_hash($value){return is_string($value)&&preg_match('/^[a-f0-9]{64}$/D',$value)?hash('sha256',$value):null;}
function mv_auth_tokens_init(){
 static $ready=false;if($ready)return;
 try{q('SELECT h FROM tokens LIMIT 0');}
 catch(PDOException $e){if($e->getCode()!=='42S02')throw $e;q('CREATE TABLE IF NOT EXISTS tokens(h CHAR(64) PRIMARY KEY,user_id INT UNSIGNED NOT NULL,exp INT UNSIGNED NOT NULL,KEY(user_id)) ENGINE=InnoDB');}
 try{q('SELECT sess_ver FROM users LIMIT 0');}catch(PDOException $e){if($e->getCode()!=='42S22')throw $e;mv_auth_add_version('users');}
 try{q('SELECT sess_ver FROM tokens LIMIT 0');}catch(PDOException $e){if($e->getCode()!=='42S22')throw $e;mv_auth_add_version('tokens');}
 try{q('SELECT token_hash FROM mv_auth_sessions LIMIT 0');}catch(PDOException $e){if($e->getCode()!=='42S02')throw $e;
 $idType=strtolower((string)q("SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users' AND COLUMN_NAME='id'")->fetchColumn());
 if(!preg_match('/^(?:tinyint|smallint|mediumint|int|bigint)(?:\([0-9]{1,3}\))?(?: unsigned)?$/D',$idType))throw new RuntimeException('Unsupported users.id type for session metadata');
 q('CREATE TABLE IF NOT EXISTS mv_auth_sessions(token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,session_ref CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,user_id '.$idType.' NOT NULL,device_label VARCHAR(80) NOT NULL,device_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,created BIGINT UNSIGNED NOT NULL,last_seen BIGINT UNSIGNED NOT NULL,KEY user_seen(user_id,last_seen),KEY device_lookup(user_id,device_hash),CONSTRAINT mv_auth_sessions_user_fk FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE) ENGINE=InnoDB');}
 // Device recognition is notification metadata only. It can never authorize a login.
 try{q('SELECT known_until FROM mv_signin_devices LIMIT 0');}
 catch(PDOException $e){
  if($e->getCode()!=='42S02')throw $e;
  $idType=strtolower((string)q("SELECT COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users' AND COLUMN_NAME='id'")->fetchColumn());
  if(!preg_match('/^(?:tinyint|smallint|mediumint|int|bigint)(?:\([0-9]+\))?(?: unsigned)?$/D',$idType))throw new RuntimeException('Unsupported users.id type');
  q('CREATE TABLE IF NOT EXISTS mv_signin_devices(user_id '.$idType.' NOT NULL,device_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,sess_ver BIGINT UNSIGNED NOT NULL,known_until BIGINT UNSIGNED NOT NULL,PRIMARY KEY(user_id,device_hash),KEY(known_until),FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE) ENGINE=InnoDB');
 }
 mv_security_schema();$ready=true;
}
function mv_auth_add_version($table){
 if(!in_array($table,['users','tokens'],true))throw new LogicException('Invalid version table');
 try{q('ALTER TABLE '.$table.' ADD COLUMN sess_ver BIGINT UNSIGNED NOT NULL DEFAULT 0');}catch(PDOException $e){if((int)($e->errorInfo[1]??0)!==1060)throw $e;}
}
function mv_auth_token_user($hash){
 if(!is_string($hash)||!preg_match('/^[a-f0-9]{64}$/D',$hash))return 0;
 mv_auth_tokens_init();return (int)q('SELECT t.user_id FROM tokens t JOIN users u ON u.id=t.user_id WHERE t.h=? AND t.exp>UNIX_TIMESTAMP() AND t.sess_ver=u.sess_ver',[$hash])->fetchColumn();
}
// A bound PHP session is valid only while its device token is valid.
function mv_auth_resolve($session,$cookie){
 $id=(int)($session['uid']??0);$bound=$session['device_hash']??null;$hash=mv_auth_token_hash($cookie);
 if($id&&$bound!==null){
   if(($hash!==null&&!hash_equals((string)$bound,$hash))||mv_auth_token_user($bound)!==$id)return null;
   return ['uid'=>$id,'hash'=>$bound,'regenerate'=>false];
 }
 $owner=mv_auth_token_user($hash);
 if(!$owner||($id&&$owner!==$id))return null;
 return ['uid'=>$owner,'hash'=>$hash,'regenerate'=>true];
}
function mv_auth_password($value,$new=false){
 if(!is_string($value)||strlen($value)>4096||strpos($value,"\0")!==false)err('Invalid password');
 if($new&&(strlen($value)<8||strlen($value)>72))err('Password must be 8–72 bytes');
 return $value;
}
function mv_auth_device_label($native=false){
 $ua=substr((string)($_SERVER['HTTP_USER_AGENT']??''),0,512);
 $os=preg_match('/iPhone|iPad|iPod/i',$ua)?'iOS':(stripos($ua,'Android')!==false?'Android':(stripos($ua,'Windows')!==false?'Windows':(stripos($ua,'Macintosh')!==false?'macOS':(stripos($ua,'Linux')!==false?'Linux':'Unknown device'))));
 if($native)return $os==='Unknown device'?'Mayuric app':'Mayuric app · '.$os;
 $browser=preg_match('/Edg\//i',$ua)?'Edge':(preg_match('/Firefox|FxiOS/i',$ua)?'Firefox':(preg_match('/Chrome|CriOS/i',$ua)?'Chrome':(stripos($ua,'Safari')!==false?'Safari':'Browser')));
 return $browser.' · '.$os;
}
function mv_auth_record_session($uid,$hash,$native=false,$device=null){
 q('INSERT INTO mv_auth_sessions(token_hash,session_ref,user_id,device_label,device_hash,created,last_seen) VALUES(?,?,?,?,?,UNIX_TIMESTAMP(),UNIX_TIMESTAMP()) ON DUPLICATE KEY UPDATE last_seen=IF(last_seen<UNIX_TIMESTAMP()-60,UNIX_TIMESTAMP(),last_seen)',[$hash,bin2hex(random_bytes(16)),$uid,mv_auth_device_label($native),$device]);
}
function mv_auth_issue_anchor($uid,$hash,$lifetime,$native=false,$device=null){
 q('INSERT INTO tokens(h,user_id,exp,sess_ver) SELECT ?,id,UNIX_TIMESTAMP()+?,sess_ver FROM users WHERE id=?',[$hash,$lifetime,$uid]);
 mv_auth_record_session($uid,$hash,$native,$device);
 if($device!==null){
  q('DELETE FROM mv_signin_devices WHERE user_id=? AND known_until<=UNIX_TIMESTAMP()',[$uid]);
  q('INSERT INTO mv_signin_devices(user_id,device_hash,sess_ver,known_until) SELECT id,?,sess_ver,UNIX_TIMESTAMP()+7776000 FROM users WHERE id=? ON DUPLICATE KEY UPDATE sess_ver=VALUES(sess_ver),known_until=VALUES(known_until)',[$device,$uid]);
 }
}
function mv_auth_issue($uid){
 mv_auth_tokens_init();$token=bin2hex(random_bytes(32));mv_auth_issue_anchor($uid,hash('sha256',$token),7776000,false,mv_auth_device());return $token;
}
function mv_auth_track_session($uid,$hash){
 if(!is_string($hash))return;
 // Legacy tokens receive metadata on first use. Limit writes to once per minute.
 $s=q('SELECT last_seen FROM mv_auth_sessions WHERE token_hash=? AND user_id=?',[$hash,$uid])->fetchColumn();
 if($s===false)mv_auth_record_session($uid,$hash,false,mv_auth_device());
 elseif((int)$s<time()-60)q('UPDATE mv_auth_sessions SET last_seen=UNIX_TIMESTAMP() WHERE token_hash=? AND user_id=? AND last_seen<UNIX_TIMESTAMP()-60',[$hash,$uid]);
}
function mv_auth_rotate_all($uid){
 q('UPDATE users SET sess_ver=sess_ver+1 WHERE id=?',[$uid]);
 q('DELETE FROM tokens WHERE user_id=?',[$uid]);
 q('DELETE FROM mv_auth_sessions WHERE user_id=?',[$uid]);
 // Chat unlock grants must not survive a credential/security-version change.
 try{q('DELETE FROM mv_chat_grants WHERE user_id=?',[$uid]);}catch(PDOException $e){if($e->getCode()!=='42S02')throw $e;}
}
function mv_auth_session_list($uid,$current){
 // Backfill old active token anchors without assigning today's UA or inventing last activity.
 q('INSERT IGNORE INTO mv_auth_sessions(token_hash,session_ref,user_id,device_label,created,last_seen) SELECT t.h,LOWER(HEX(RANDOM_BYTES(16))),t.user_id,"Previous session",0,0 FROM tokens t JOIN users u ON u.id=t.user_id LEFT JOIN mv_auth_sessions s ON s.token_hash=t.h WHERE t.user_id=? AND t.exp>UNIX_TIMESTAMP() AND t.sess_ver=u.sess_ver AND s.token_hash IS NULL LIMIT 100',[$uid]);
 $rows=q('SELECT s.session_ref id,s.device_label label,s.created,s.last_seen,(s.token_hash=?) current_device FROM mv_auth_sessions s JOIN tokens t ON t.h=s.token_hash AND t.user_id=s.user_id JOIN users u ON u.id=t.user_id WHERE s.user_id=? AND t.exp>UNIX_TIMESTAMP() AND t.sess_ver=u.sess_ver ORDER BY current_device DESC,s.last_seen DESC LIMIT 100',[$current,$uid])->fetchAll();
 foreach($rows as &$r)$r['current_device']=(bool)$r['current_device'];unset($r);return ['items'=>$rows,'limit'=>100];
}
function mv_auth_session_revoke($uid,$current,$ref){
 global $db;if(!is_string($ref)||!preg_match('/^[a-f0-9]{32}$/D',$ref))err('Session not found',404);
 $db->beginTransaction();q('SELECT id FROM users WHERE id=? FOR UPDATE',[$uid]);
 if(mv_auth_token_user($current)!==(int)$uid)err('Please log in',401);
 $hash=q('SELECT token_hash FROM mv_auth_sessions WHERE session_ref=? AND user_id=? FOR UPDATE',[$ref,$uid])->fetchColumn();
 if(!$hash)err('Session not found',404);if(hash_equals($hash,$current))err('Use Log out for this device.',409);
 q('DELETE FROM tokens WHERE h=? AND user_id=?',[$hash,$uid]);q('DELETE FROM mv_auth_sessions WHERE token_hash=? AND user_id=?',[$hash,$uid]);mv_audit_append('user',$uid,'session_revoke',$uid);$db->commit();return ['ok'=>1];
}
function mv_auth_session_revoke_all($uid,$current,$password){
 global $db;$password=mv_auth_password($password);$db->beginTransaction();
 $row=q('SELECT pass FROM users WHERE id=? FOR UPDATE',[$uid])->fetch();
 if(!$row||!password_verify($password,$row['pass']))err('Current password is incorrect.',403);
 if(mv_auth_token_user($current)!==(int)$uid)err('Please log in',401);
 mv_auth_rotate_all($uid);mv_audit_append('user',$uid,'sessions_revoke_all',$uid);$db->commit();return ['ok'=>1];
}
// F4: fixed templates. References are opaque identifiers, never message text or routes.
function mv_system_templates(){
 return [
 'login_new'=>['New sign-in','A new sign-in was recorded. Review your logged-in devices.','security',true,'#/edit/devices'],
 'pw_chg'=>['Password changed','Your password was changed. Secure your account if this was not you.','security',true,'#/edit/devices'],
 'sec_alert'=>['Account security alert','Review your account security.','security',true,'#/edit/devices'],
 'act_warn'=>['Account warning','Review your account status for more information.','status',true,'#/edit/status'],
 'act_rest'=>['Account restricted','Some account features are temporarily or permanently unavailable.','status',true,'#/edit/status'],
 'act_susp'=>['Account suspended','Your account access is limited. Review your account status.','status',true,'#/edit/status'],
 'act_ban'=>['Account banned','Your account access has been limited. Review your account status.','status',true,'#/edit/status'],
 'act_lift'=>['Account access updated','Your account status has been updated.','status',true,'#/edit/status'],
 'cont_rm'=>['Content moderation update','A moderation decision has been recorded for your content.','status',true,'#/edit/status'],
 'apl_upd'=>['Appeal update','There is an update to your appeal.','support',true,'#/alerts'],
 'rep_ack'=>['Report received','Your report has been received.','support',false,'#/alerts'],
 'rep_upd'=>['Report update','There is an update to your report.','support',false,'#/alerts'],
 'ver_upd'=>['Verification update','There is an update to your verification request.','support',true,'#/alerts'],
 'tkt_rep'=>['Support reply','Support has replied to your request.','support',false,'#/alerts'],
 'tkt_upd'=>['Support update','There is an update to your support request.','support',false,'#/alerts'],
 'rec_upd'=>['Recovery update','There is an update to your account recovery request.','security',true,'#/edit/status'],
 'announce'=>['Mayuric announcement','There is an update from Mayuric.','general',false,'#/alerts']
 ];
}
function mv_system_types_sql($criticalOnly=false){
 $types=[];foreach(mv_system_templates() as $type=>$t)if(!$criticalOnly||$t[3])$types[]="'".$type."'";
 return implode(',',$types);
}
function mv_system_notification($row){
 $t=mv_system_templates()[$row['type']??'']??null;if(!$t||(int)($row['actor']??-1)!==0)return null;
 return ['title'=>$t[0],'body'=>$t[1],'category'=>$t[2],'critical'=>$t[3],'route'=>$t[4]];
}
function mv_system_insert($uid,$type,$ref=''){
 if(!isset(mv_system_templates()[$type])||!is_string($ref)||!preg_match('/^(?:[a-f0-9]{32}|[1-9][0-9]{0,18})?$/D',$ref))throw new InvalidArgumentException('Invalid system notification');
 q('INSERT INTO notifs(user_id,type,actor,data,created) VALUES(?,?,0,?,UNIX_TIMESTAMP())',[$uid,$type,$ref]);
}
function mv_system_id($v){
 if((!is_int($v)&&!is_string($v))||!preg_match('/^[1-9][0-9]{0,18}$/D',(string)$v)||filter_var($v,FILTER_VALIDATE_INT)===false)err('Invalid notification identifier');
 return (int)$v;
}
function mv_system_rows($uid,$before=null,$limit=50){
 $limit=max(1,min(51,(int)$limit));$params=[$uid];$cursor='';
 if($before!==null){$cursor=' AND id<?';$params[]=mv_system_id($before);}
 $rows=q('SELECT id,type,actor,created t,read_at r FROM notifs WHERE user_id=? AND actor=0 AND type IN('.mv_system_types_sql().')'.$cursor.' ORDER BY id DESC LIMIT '.$limit,$params)->fetchAll();
 foreach($rows as &$r){$r['id']=(string)$r['id'];$r['system']=mv_system_notification($r);}unset($r);return $rows;
}
function mv_system_page($uid,$before=null){
 $rows=mv_system_rows($uid,$before,51);$more=count($rows)>50;
 if($more)array_pop($rows);
 return ['items'=>$rows,'cursor'=>$more?$rows[count($rows)-1]['id']:null];
}
function mv_system_ack($uid,$in){
 if(!is_array($in)||count($in)!==1||!array_key_exists('id',$in))err('Invalid notification acknowledgement');
 $id=mv_system_id($in['id']);
 $row=q('SELECT id FROM notifs WHERE user_id=? AND id=? AND actor=0 AND type IN('.mv_system_types_sql().')',[$uid,$id])->fetchColumn();
 if(!$row)err('Notification unavailable',404);
 q('UPDATE notifs SET read_at=UNIX_TIMESTAMP() WHERE user_id=? AND id=? AND actor=0 AND type IN('.mv_system_types_sql().') AND read_at IS NULL',[$uid,$id]);
 return ['ok'=>true];
}
function mv_auth_security_notice($uid,$type){
 if(!isset(mv_system_templates()[$type]))return;
 // Legacy deployments may not have notifications initialized. Never fail login after commit.
 try{mv_system_insert($uid,$type);}catch(Throwable $e){error_log('Mayuric security notification unavailable');return;}
 if(function_exists('push_to')){try{push_to($uid);}catch(Throwable $e){error_log('Mayuric security push unavailable');}}
}
function mv_auth_known_device($uid,$device){
 if(!$device)return false;
 return (bool)q('SELECT 1 FROM mv_signin_devices d JOIN users u ON u.id=d.user_id AND u.sess_ver=d.sess_ver WHERE d.user_id=? AND d.device_hash=? AND d.known_until>UNIX_TIMESTAMP()',[$uid,$device])->fetchColumn()
  ||(bool)q('SELECT 1 FROM mv_auth_sessions s JOIN tokens t ON t.h=s.token_hash JOIN users u ON u.id=s.user_id AND u.sess_ver=t.sess_ver WHERE s.user_id=? AND s.device_hash=? AND t.exp>UNIX_TIMESTAMP() LIMIT 1',[$uid,$device])->fetchColumn();
}
function mv_auth_revoke_device($uid,$sessionHash,$cookie){
 $hash=mv_auth_token_hash($cookie);
 foreach(array_unique(array_filter([$sessionHash,$hash],fn($v)=>is_string($v)&&preg_match('/^[a-f0-9]{64}$/D',$v))) as $h){
   if($uid){q('DELETE FROM tokens WHERE h=? AND user_id=?',[$h,$uid]);q('DELETE FROM mv_auth_sessions WHERE token_hash=? AND user_id=?',[$h,$uid]);}else{q('DELETE FROM tokens WHERE h=?',[$h]);q('DELETE FROM mv_auth_sessions WHERE token_hash=?',[$h]);}
 }
}
function mv_auth_bind($uid,$token){
 if(!session_regenerate_id(true))throw new RuntimeException('Session renewal failed');
 $_SESSION=['uid'=>(int)$uid,'device_hash'=>hash('sha256',$token)];
 mv_auth_cookie('gs_rt',$token,time()+7776000);
}
function mv_auth_clear_session(){
 $_SESSION=[];if(session_status()===PHP_SESSION_ACTIVE)session_destroy();
 mv_auth_cookie(session_name(),'',1);mv_auth_cookie('gs_rt','',1);mv_auth_cookie('mv_chat_grant','',1,true);
}
function mv_auth_change_password($uid,$old,$new,$deviceHash){
 global $db;
 $old=mv_auth_password($old);$new=mv_auth_password($new,true);mv_auth_tokens_init();
 $db->beginTransaction();
 try{
   $row=q('SELECT username,pass FROM users WHERE id=? FOR UPDATE',[$uid])->fetch();
   if(!$row||!password_verify($old,$row['pass']))err('Current password is wrong');
   if(mv_auth_token_user($deviceHash)!==(int)$uid)err('Please log in',401);
   $new=mv_auth_new_password($new,$row['username']);
   if(password_verify($new,$row['pass']))err('Choose a password different from your current password.');
   // Check any embedded Indian phone number against the blind index without decrypting PII.
   if(mv_auth_phone_crypto_ready()&&preg_match_all('/(?=([6-9][0-9]{9}))/',$new,$matches)){
    try{$idx=q('SELECT phone_blind_idx FROM mv_auth_phone_accounts WHERE user_id=?',[$uid])->fetchColumn();}catch(PDOException $e){if($e->getCode()!=='42S02')throw $e;$idx=false;}
    if(is_string($idx))foreach($matches[1] as $digits)if(hash_equals($idx,mv_auth_phone_index('+91'.$digits)))err('Password must not contain your username or phone number.');
   }
   q('UPDATE users SET pass=? WHERE id=?',[password_hash($new,PASSWORD_DEFAULT),$uid]);
   mv_auth_rotate_all($uid);$token=mv_auth_issue($uid);mv_audit_append('user',$uid,'password_change',$uid);$db->commit();mv_auth_security_notice($uid,'pw_chg');return $token;
 }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
}

// M1: shared login and username policy. Never create accounts from authentication.
const MV_AUTH_DUMMY_HASH='$2y$12$zwC38BkVjPjqIrMvyA4uMOhqFnKIR.gNCiaH3EOPSjsydavYzuBEa';
function mv_auth_verify_login($row,$pw,$bucket=null){
 $start=hrtime(true);
 $valid=password_verify($pw,is_array($row)&&is_string($row['pass']??null)?$row['pass']:MV_AUTH_DUMMY_HASH);
 if(!$row||!$valid){mv_security_schema();mv_audit_append('anonymous',0,'login_failure',0,['outcome'=>'denied']);$extra=$bucket!==null?mv_auth_login_failure($bucket):0;$elapsed=(hrtime(true)-$start)/1000;usleep((int)max(0,300000+$extra-$elapsed));err('Incorrect username or password.',401);}
}
function mv_auth_reserved(){
 return array_merge(['admin','administrator','mayuric','support','help','security','official','verified','moderator','staff','team','root','system','null','undefined','api','www','login','signup','settings','instagram','whatsapp','facebook','meta'],mv_config('reserved_extra'));
}
function mv_auth_confusable($s){return strtr(str_replace(['rn','vv','cl'],['m','w','d'],$s),['l'=>'i','1'=>'i','0'=>'o','3'=>'e','4'=>'a','5'=>'s','7'=>'t','_'=>'','.'=>'']);}
function mv_auth_name_format($name){
 if(!is_string($name)||!preg_match('/^[a-z0-9_.]{3,20}$/D',$name))return 'Use 3–20 ASCII letters (a–z), numbers, underscores or periods.';
 if(preg_match('/^[_.]|[_.]$|[_.]{2}/D',$name))return 'Separators cannot be first, last or consecutive.';
 if(!preg_match('/[a-z]/D',$name))return 'Username must contain at least one letter.';
 return null;
}
function mv_auth_username_rule($name){
 if(($reason=mv_auth_name_format($name))!==null)return $reason;
 $norm=mv_auth_confusable($name);
 foreach(mv_auth_reserved() as $r)if($norm===mv_auth_confusable($r))return 'This username is reserved.';
 // Reserve misleading service identities, not arbitrary names containing common words.
 foreach(['mayuric','officialmayuric','mayuricofficial','mayuricadmin','mayuricsupport','mayuricsecurity','mayurichelp','mayuricteam','mayuricstaff','supportmayuric'] as $r)if($norm===mv_auth_confusable($r))return 'This username is reserved.';
 if(preg_match('/(?:fuck|shit|bitch|cunt)/i',$name))return 'Choose a different username.';
 return null;
}
// Username reservations and advisory serialization for signup/rename. Reads never create schema.
function mv_auth_name_schema(){
 q('CREATE TABLE IF NOT EXISTS mv_auth_username_history(username VARCHAR(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci PRIMARY KEY,owner_id BIGINT UNSIGNED NOT NULL,released_at BIGINT UNSIGNED NOT NULL,expires BIGINT UNSIGNED NOT NULL,KEY owner_release(owner_id,released_at),KEY expiry(expires)) ENGINE=InnoDB');
}
function mv_auth_name_lock(){ $key='mv_names_'.substr(hash('sha256',(string)q('SELECT DATABASE()')->fetchColumn()),0,32);if((int)q('SELECT GET_LOCK(?,3)',[$key])->fetchColumn()!==1)err('Username service is busy. Please retry.',503);return $key; }
function mv_auth_name_unlock($key){q('SELECT RELEASE_LOCK(?)',[$key]);}
function mv_auth_name_history($name){
 try{return q('SELECT owner_id,expires FROM mv_auth_username_history WHERE username=? AND expires>UNIX_TIMESTAMP()',[$name])->fetch();}
 catch(PDOException $e){if($e->getCode()==='42S02')return false;throw $e;}
}
function mv_auth_name_cooldown($uid){
 try{$last=(int)q('SELECT COALESCE(MAX(released_at),0) FROM mv_auth_username_history WHERE owner_id=?',[$uid])->fetchColumn();return $last?max(0,$last+14*86400-time()):0;}
 catch(PDOException $e){if($e->getCode()==='42S02')return 0;throw $e;}
}
// Cache only public username availability; authoritative writes never trust it.
function mv_auth_cache_schema(){
 q('CREATE TABLE IF NOT EXISTS mv_auth_cache_epoch(id TINYINT UNSIGNED PRIMARY KEY,epoch BIGINT UNSIGNED NOT NULL) ENGINE=InnoDB');
 q('INSERT IGNORE INTO mv_auth_cache_epoch(id,epoch) VALUES(1,1)');
}
function mv_auth_cache_epoch(){
 try{$v=q('SELECT epoch FROM mv_auth_cache_epoch WHERE id=1')->fetchColumn();return $v===false?null:(string)$v;}
 catch(PDOException $e){if($e->getCode()==='42S02')return null;throw $e;}
}
function mv_auth_cache_bump(){global $db;if(!$db->inTransaction())throw new LogicException('Cache epoch must be updated with mutation');if(q('UPDATE mv_auth_cache_epoch SET epoch=epoch+1 WHERE id=1')->rowCount()!==1)throw new RuntimeException('Cache epoch unavailable');}
function mv_auth_cache_key($name,$epoch=null){
 $scope=defined('DB_NAME')?DB_NAME:'default';$host=defined('DB_HOST')?DB_HOST:'local';
 return hash('sha256','mv-auth-name-v2|'.__DIR__.'|'.$host.'|'.$scope.'|'.$epoch.'|'.$name);
}
function mv_auth_cache_slot($key){return 'mv-auth-v2:'.substr($key,0,3);}
function mv_auth_cache_path($key){
 if(!defined('MV_AUTH_CACHE_DIR')||!is_string(MV_AUTH_CACHE_DIR))return null;
 $dir=realpath(MV_AUTH_CACHE_DIR);$root=realpath(__DIR__);$web=realpath($_SERVER['DOCUMENT_ROOT']??__DIR__)?:$root;
 if(!$dir||!$root||!$web||$dir===$root||$dir===$web||str_starts_with($dir,$root.DIRECTORY_SEPARATOR)||str_starts_with($dir,$web.DIRECTORY_SEPARATOR)||!is_writable($dir)||((fileperms($dir)&0077)!==0))return null;
 return $dir.'/name-v2-'.substr($key,0,3).'.json';
}
function mv_auth_cache_unpack($entry,$key){
 return is_array($entry)&&($entry['key']??null)===$key&&is_int($entry['expires']??null)&&$entry['expires']>time()&&is_bool($entry['value']??null)?$entry['value']:null;
}
function mv_auth_cache_get($key){
 if(function_exists('apcu_enabled')&&apcu_enabled()){$ok=false;$v=apcu_fetch(mv_auth_cache_slot($key),$ok);return $ok?mv_auth_cache_unpack($v,$key):null;}
 $path=mv_auth_cache_path($key);if(!$path||is_link($path)||!is_file($path)||((fileperms($path)&0077)!==0))return null;$raw=@file_get_contents($path,false,null,0,1024);return mv_auth_cache_unpack(is_string($raw)?json_decode($raw,true):null,$key);
}
function mv_auth_cache_set($key,$v){
 $entry=['key'=>$key,'value'=>(bool)$v,'expires'=>time()+3];
 if(function_exists('apcu_enabled')&&apcu_enabled()){apcu_store(mv_auth_cache_slot($key),$entry,3);return;}
 $path=mv_auth_cache_path($key);if(!$path||is_link($path))return;$tmp=@tempnam(dirname($path),'mv-auth-');if(!$tmp)return;
 try{if(!@chmod($tmp,0600))return;if(@file_put_contents($tmp,json_encode($entry,JSON_THROW_ON_ERROR))!==false)@rename($tmp,$path);}finally{if(is_file($tmp))@unlink($tmp);}
}
function mv_auth_name_taken($name,$owner=0,$cache=false){
 global $db;$epoch=$cache&&!$owner&&!$db->inTransaction()&&mv_config('name_cache_enabled')?mv_auth_cache_epoch():null;
 $key=$epoch!==null?mv_auth_cache_key($name,$epoch):null;if($key!==null){$v=mv_auth_cache_get($key);if($v!==null)return $v;}
 $taken=(bool)q('SELECT 1 FROM users WHERE username=? AND id<>? LIMIT 1',[$name,$owner])->fetchColumn();
 if(!$taken){$history=mv_auth_name_history($name);$taken=$history&&(int)$history['owner_id']!==$owner;}
 if($key!==null)mv_auth_cache_set($key,(bool)$taken);return (bool)$taken;
}
function mv_auth_username_check($name,$suggest=true,$owner=0){
 $reason=mv_auth_username_rule($name);if($reason!==null)return ['ok'=>true,'available'=>false,'reason'=>$reason,'suggestions'=>[]];
 if(!mv_auth_name_taken($name,$owner,true))return ['ok'=>true,'available'=>true,'suggestions'=>[]];
 $choices=[];if($suggest){$base=rtrim(substr($name,0,15),'_.');foreach(['.k','_01','_02','.me','_007'] as $suffix){$s=$base.$suffix;if($s!==$name&&mv_auth_username_rule($s)===null)$choices[]=$s;}
 if($choices){$place=implode(',',array_fill(0,count($choices),'?'));$used=q('SELECT username FROM users WHERE username IN ('.$place.')',$choices)->fetchAll(PDO::FETCH_COLUMN);
 try{$reserved=q('SELECT username FROM mv_auth_username_history WHERE username IN ('.$place.') AND expires>UNIX_TIMESTAMP() AND owner_id<>?',array_merge($choices,[$owner]))->fetchAll(PDO::FETCH_COLUMN);$used=array_merge($used,$reserved);}catch(PDOException $e){if($e->getCode()!=='42S02')throw $e;}
 $choices=array_slice(array_values(array_diff($choices,array_map('strtolower',$used))),0,3);}}
 return ['ok'=>true,'available'=>false,'reason'=>'This username is already taken.','suggestions'=>$choices];
}
function mv_auth_rename($uid,$un){
 if(!mv_config('rename_enabled'))err('Username changes are temporarily unavailable.',503);
 global $db;if(($reason=mv_auth_username_rule($un))!==null)err($reason);if(!mv_auth_unique_username())err('Username changes temporarily unavailable',503);
 mv_security_schema();mv_auth_name_schema();mv_auth_cache_schema();$lock=mv_auth_name_lock();
 try{$db->beginTransaction();mv_config_snapshot(true);
 if(!mv_config('rename_enabled'))err('Username changes are temporarily unavailable.',503);
 if(($reason=mv_auth_username_rule($un))!==null)err($reason);
 $old=q('SELECT username FROM users WHERE id=? FOR UPDATE',[$uid])->fetchColumn();
 if(!is_string($old))err('Please log in',401);
 if($old===$un){$db->commit();return ['username'=>$un];}
 $remaining=mv_auth_name_cooldown($uid);if($remaining)err('You can change your username again in '.max(1,(int)ceil($remaining/86400)).' days.',409);
 if(mv_auth_name_taken($un,$uid,false))err('Username already taken',409);
 q('UPDATE users SET username=? WHERE id=?',[$un,$uid]);
 q('DELETE FROM mv_auth_username_history WHERE username=? AND owner_id=?',[$un,$uid]);
 q('INSERT INTO mv_auth_username_history(username,owner_id,released_at,expires) VALUES(?,?,UNIX_TIMESTAMP(),UNIX_TIMESTAMP()+2592000) ON DUPLICATE KEY UPDATE owner_id=VALUES(owner_id),released_at=VALUES(released_at),expires=VALUES(expires)',[strtolower($old),$uid]);
 mv_auth_cache_bump();mv_audit_append('user',$uid,'username_change',$uid);$db->commit();
 return ['username'=>$un,'cooldown_seconds'=>14*86400];
 }catch(PDOException $e){if($db->inTransaction())$db->rollBack();if((int)($e->errorInfo[1]??0)===1062)err('Username already taken',409);throw $e;}finally{mv_auth_name_unlock($lock);}
}
function mv_auth_device(){
 static $memo=null;if($memo!==null)return $memo;$value=$_COOKIE['mv_auth_device']??null;
 if(!is_string($value)||!preg_match('/^[a-f0-9]{64}$/D',$value)){$value=bin2hex(random_bytes(32));if(PHP_SAPI!=='cli')mv_auth_cookie('mv_auth_device',$value,time()+31536000,true);}
 return $memo=hash('sha256',$value);
}

// M1 phone verification. Keys and provider credentials are supplied only by protected config.php.
function mv_auth_phone_crypto_ready(){return defined('MV_AUTH_MASTER_KEY')&&is_string(MV_AUTH_MASTER_KEY)&&preg_match('/^[a-f0-9]{64}$/D',MV_AUTH_MASTER_KEY)&&function_exists('sodium_crypto_secretbox');}
function mv_auth_phone_enabled(){
 if(!defined('MV_AUTH_PHONE_ENABLED')||MV_AUTH_PHONE_ENABLED!==true||!mv_auth_phone_crypto_ready()||!mv_config('otp_enabled'))return false;
 if(mv_auth_widget_selected())return mv_auth_widget_ready();
 if(defined('APP_ENV')&&APP_ENV==='dev'&&defined('MV_AUTH_SMS_LOG'))return true;
 return defined('MV_AUTH_SMS_PROVIDER')&&MV_AUTH_SMS_PROVIDER==='msg91'&&defined('MV_AUTH_MSG91_KEY')&&is_string(MV_AUTH_MSG91_KEY)&&MV_AUTH_MSG91_KEY!==''&&defined('MV_AUTH_MSG91_TEMPLATE')&&is_string(MV_AUTH_MSG91_TEMPLATE)&&MV_AUTH_MSG91_TEMPLATE!==''&&function_exists('curl_init');
}
function mv_auth_policy(){
 $urls=[];foreach(['terms'=>'MV_AUTH_TERMS_URL','privacy'=>'MV_AUTH_PRIVACY_URL','guidelines'=>'MV_AUTH_GUIDELINES_URL'] as $k=>$c){$v=defined($c)?constant($c):'';$urls[$k]=is_string($v)&&filter_var($v,FILTER_VALIDATE_URL)&&strtolower((string)parse_url($v,PHP_URL_SCHEME))==='https'?$v:'';}
 $version=defined('MV_AUTH_CONSENT_VERSION')&&is_string(MV_AUTH_CONSENT_VERSION)&&preg_match('/^[a-zA-Z0-9_.-]{1,40}$/D',MV_AUTH_CONSENT_VERSION)?MV_AUTH_CONSENT_VERSION:'';
 $age=defined('MIN_AGE')?max(18,min(120,(int)MIN_AGE)):18;
 return ['phone_enabled'=>mv_auth_phone_enabled(),'signup_enabled'=>mv_config('signup_enabled')&&mv_auth_phone_enabled()&&$version!==''&&!in_array('', $urls,true),'reset_enabled'=>mv_config('reset_enabled'),'attach_enabled'=>mv_config('attach_enabled'),'recovery_enabled'=>mv_recovery_enabled(),'consent_version'=>$version,'urls'=>$urls,'min_age'=>$age,'countries'=>['+91']];
}
function mv_auth_key($context){return hash_hmac('sha256','mayuric-auth-v1:'.$context,hex2bin(MV_AUTH_MASTER_KEY),true);}
function mv_auth_digest($context,$value){return hash_hmac('sha256',$value,mv_auth_key($context));}
function mv_auth_phone($v){if(!is_string($v)||!preg_match('/^\+91[6-9][0-9]{9}$/D',$v))err('Enter a valid 10-digit Indian mobile number.');return $v;}
function mv_auth_phone_index($v){return mv_auth_digest('phone-index',$v);}
function mv_auth_box_keyring(){
 $keys=defined('MV_AUTH_BOX_KEYS')?MV_AUTH_BOX_KEYS:[];$active=defined('MV_AUTH_BOX_ACTIVE')?MV_AUTH_BOX_ACTIVE:'legacy';
 if(!is_array($keys)||count($keys)>8||!is_string($active))throw new RuntimeException('Invalid encryption keyring');
 foreach($keys as $id=>$key)if(!is_string($id)||!preg_match('/^[a-z][a-z0-9_-]{0,15}$/D',$id)||$id==='legacy'||!is_string($key)||!preg_match('/^[a-f0-9]{64}$/D',$key)||$key===MV_AUTH_MASTER_KEY)throw new RuntimeException('Invalid encryption keyring');
 if(count(array_unique($keys))!==count($keys)||($active!=='legacy'&&!isset($keys[$active])))throw new RuntimeException('Invalid active encryption key');
 return [$active,$keys];
}
function mv_auth_box_key($id){
 if($id==='legacy')return mv_auth_key('phone-encryption');
 [, $keys]=mv_auth_box_keyring();if(!isset($keys[$id]))throw new RuntimeException('Encryption key unavailable');
 return hash_hmac('sha256','mayuric-auth-v2:phone-encryption',hex2bin($keys[$id]),true);
}
function mv_auth_phone_box($v){
 if(!is_string($v)||!preg_match('/^\+91[6-9][0-9]{9}$/D',$v))throw new InvalidArgumentException('Invalid phone plaintext');
 [$id]=mv_auth_box_keyring();$nonce=random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);$key=mv_auth_box_key($id);
 try{$box=base64_encode($nonce.sodium_crypto_secretbox($v,$nonce,$key));return $id==='legacy'?$box:'v2:'.$id.':'.$box;}finally{sodium_memzero($key);}
}
function mv_auth_box_parts($box){
 if(!is_string($box)||strlen($box)>256)throw new RuntimeException('Invalid encrypted phone');
 $id='legacy';if(str_starts_with($box,'v2:')){if(!preg_match('/^v2:([a-z][a-z0-9_-]{0,15}):([A-Za-z0-9+\/=]+)$/D',$box,$m)||$m[1]==='legacy')throw new RuntimeException('Invalid encrypted phone');$id=$m[1];$box=$m[2];}
 $raw=base64_decode($box,true);
 if($raw===false||strlen($raw)!==SODIUM_CRYPTO_SECRETBOX_NONCEBYTES+SODIUM_CRYPTO_SECRETBOX_MACBYTES+13||base64_encode($raw)!==$box)throw new RuntimeException('Invalid encrypted phone');
 return [$id,$raw];
}
function mv_auth_phone_open($box,$expectedIndex){
 [$id,$raw]=mv_auth_box_parts($box);$key=mv_auth_box_key($id);
 try{$phone=sodium_crypto_secretbox_open(substr($raw,SODIUM_CRYPTO_SECRETBOX_NONCEBYTES),substr($raw,0,SODIUM_CRYPTO_SECRETBOX_NONCEBYTES),$key);}finally{sodium_memzero($key);}
 if($phone===false||!preg_match('/^\+91[6-9][0-9]{9}$/D',$phone)||!is_string($expectedIndex)||!hash_equals($expectedIndex,mv_auth_phone_index($phone)))throw new RuntimeException('Encrypted phone integrity check failed');
 return $phone;
}
// Read-only dry run or bounded compare-and-swap rewrap. No plaintext or key output.
function mv_auth_rewrap_batch($after,$limit,$apply=false){
 if(!mv_auth_phone_crypto_ready()||!is_int($after)||$after<0||!is_int($limit)||$limit<1||$limit>500)throw new InvalidArgumentException('Invalid rewrap request');
 [$active]=mv_auth_box_keyring();if($apply&&$active==='legacy')throw new RuntimeException('Select a versioned active encryption key');
 $rows=q('SELECT user_id,phone_blind_idx,phone_box FROM mv_auth_phone_accounts WHERE user_id>? ORDER BY user_id LIMIT '.$limit,[$after])->fetchAll();
 $r=['scanned'=>0,'eligible'=>0,'rewrapped'=>0,'changed_concurrently'=>0,'after'=>$after,'done'=>count($rows)<$limit,'active_key'=>$active,'key_usage'=>[]];
 foreach($rows as $row){
  $r['scanned']++;$r['after']=(int)$row['user_id'];[$id]=mv_auth_box_parts($row['phone_box']);$phone=mv_auth_phone_open($row['phone_box'],$row['phone_blind_idx']);$r['key_usage'][$id]=($r['key_usage'][$id]??0)+1;
  try{if($id===$active)continue;$r['eligible']++;if($apply){$new=mv_auth_phone_box($phone);$n=q('UPDATE mv_auth_phone_accounts SET phone_box=? WHERE user_id=? AND phone_blind_idx=? AND phone_box=?',[$new,$row['user_id'],$row['phone_blind_idx'],$row['phone_box']])->rowCount();$r[$n?'rewrapped':'changed_concurrently']++;}}finally{sodium_memzero($phone);}
 }
 return $r;
}
function mv_auth_phone_schema(){
 static $ready=false;if($ready)return;
 try{q('SELECT grant_hash FROM mv_auth_otp_requests LIMIT 0');q('SELECT phone_blind_idx FROM mv_auth_phone_accounts LIMIT 0');q('SELECT consent_version FROM mv_auth_consents LIMIT 0');}
 catch(PDOException $e){if($e->getCode()!=='42S02')throw $e;
 q('CREATE TABLE IF NOT EXISTS mv_auth_otp_requests(id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,purpose VARCHAR(12) NOT NULL,phone_blind_idx CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,code_hmac CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,device_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,ip_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,pow_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,max_attempts TINYINT UNSIGNED NOT NULL DEFAULT 5,expires BIGINT UNSIGNED NOT NULL,created BIGINT UNSIGNED NOT NULL,delivery TINYINT UNSIGNED NOT NULL DEFAULT 0,verified_at BIGINT UNSIGNED NULL,consumed_at BIGINT UNSIGNED NULL,grant_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL UNIQUE,grant_expires BIGINT UNSIGNED NULL,KEY phone_created(phone_blind_idx,created),KEY expiry(expires)) ENGINE=InnoDB');
 q('CREATE TABLE IF NOT EXISTS mv_auth_phone_accounts(user_id BIGINT UNSIGNED PRIMARY KEY,phone_blind_idx CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,phone_box VARBINARY(256) NOT NULL,dob DATE NULL,verified_at BIGINT UNSIGNED NOT NULL) ENGINE=InnoDB');
 q('CREATE TABLE IF NOT EXISTS mv_auth_consents(id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,user_id BIGINT UNSIGNED NOT NULL,consent_version VARCHAR(40) NOT NULL,created BIGINT UNSIGNED NOT NULL,ip_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,KEY user_id(user_id)) ENGINE=InnoDB');
 }
 $ready=true;
}
function mv_auth_phone_require(){if(!mv_auth_phone_enabled())err('Phone verification is temporarily unavailable. Please try again later.',503);mv_auth_box_keyring();mv_auth_phone_schema();if(mv_auth_widget_selected())mv_auth_widget_schema();}
function mv_auth_login_row($identifier){
 if(preg_match('/^[a-z0-9_.]{3,20}$/D',$identifier)){$r=q('SELECT id,pass FROM users WHERE username=?',[$identifier])->fetch();if($r)return $r;}
 if(preg_match('/^[6-9][0-9]{9}$/D',$identifier))$identifier='+91'.$identifier;
 if(preg_match('/^\+91[6-9][0-9]{9}$/D',$identifier)&&mv_auth_phone_crypto_ready()){mv_auth_phone_schema();return q('SELECT u.id,u.pass FROM mv_auth_phone_accounts p JOIN users u ON u.id=p.user_id WHERE p.phone_blind_idx=?',[mv_auth_phone_index($identifier)])->fetch();}
 return false;
}
function mv_auth_widget_selected(){return defined('MV_AUTH_SMS_PROVIDER')&&MV_AUTH_SMS_PROVIDER==='msg91_widget';}
function mv_auth_msg91_key($envOnly=false){
 $key=getenv('MSG91_AUTHKEY');
 if(!$envOnly&&($key===false||$key==='')&&defined('MV_AUTH_MSG91_KEY'))$key=MV_AUTH_MSG91_KEY;
 return is_string($key)&&preg_match('/^[\x21-\x7e]{8,256}$/D',$key)?$key:null;
}
function mv_auth_widget_ready(){
 return mv_auth_widget_selected()&&mv_auth_msg91_key()!==null&&defined('MV_AUTH_MSG91_WIDGET_ID')&&is_string(MV_AUTH_MSG91_WIDGET_ID)&&preg_match('/^[A-Za-z0-9_-]{8,128}$/D',MV_AUTH_MSG91_WIDGET_ID)&&function_exists('curl_init');
}
// The browser SDK is opt-in; the legacy server widget remains authoritative for reset/recovery/native.
function mv_auth_widget_web_config(){
 $token=getenv('MSG91_TOKEN_AUTH');
 $widget=getenv('MSG91_WEB_WIDGET_ID');
 if($widget===false||$widget===''){
  $widget=defined('MV_AUTH_MSG91_WEB_WIDGET_ID')?MV_AUTH_MSG91_WEB_WIDGET_ID:(defined('MV_AUTH_MSG91_WIDGET_ID')?MV_AUTH_MSG91_WIDGET_ID:null);
 }
 if(!is_string($widget)||!preg_match('/^[A-Za-z0-9_-]{8,128}$/D',$widget)||!mv_auth_widget_ready()||mv_auth_msg91_key(true)===null||!is_string($token)||!preg_match('/^[A-Za-z0-9_.~-]{8,512}$/D',$token)||hash_equals(mv_auth_msg91_key(true),$token)||(defined('MV_AUTH_MSG91_KEY')&&is_string(MV_AUTH_MSG91_KEY)&&hash_equals(MV_AUTH_MSG91_KEY,$token)))return null;
 return ['widgetId'=>$widget,'tokenAuth'=>$token,'login_enabled'=>defined('MV_AUTH_WEB_OTP_LOGIN')&&MV_AUTH_WEB_OTP_LOGIN===true];
}
function mv_auth_widget_web_allowed($purpose){
 $config=mv_auth_widget_web_config();
 return $config!==null&&(in_array($purpose,['signup','attach'],true)||$purpose==='login'&&$config['login_enabled']);
}
function mv_auth_widget_web_marker(){return str_repeat('1',64);}
function mv_auth_widget_web_schema(){
 static $ready=false;if($ready)return;
 global $db;if($db->inTransaction())throw new LogicException('Initialize web widget schema outside transaction');
 q('CREATE TABLE IF NOT EXISTS mv_auth_web_widget_proofs(token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,otp_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,CONSTRAINT mv_web_widget_otp_fk FOREIGN KEY(otp_id) REFERENCES mv_auth_otp_requests(id) ON DELETE CASCADE) ENGINE=InnoDB');
 $ready=true;
}
function mv_auth_widget_schema(){
 static $ready=false;if($ready)return;
 global $db;if($db->inTransaction())throw new LogicException('Initialize widget schema outside transaction');
 q('CREATE TABLE IF NOT EXISTS mv_auth_widget_requests(otp_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,widget_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,provider_req VARCHAR(256) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,UNIQUE KEY provider_request(widget_hash,provider_req),CONSTRAINT mv_widget_otp_fk FOREIGN KEY(otp_id) REFERENCES mv_auth_otp_requests(id) ON DELETE CASCADE) ENGINE=InnoDB');
 $ready=true;
}
// A reserved marker prevents a widget request ever falling back to local OTP HMAC verification.
function mv_auth_widget_marker(){return str_repeat('0',64);}
// The default Web SDK playbook uses a dedicated token-verification wire format.
function mv_auth_widget_http_request($operation,$payload,$key,$webProof=false){
 if(!in_array($operation,['sendOtp','verifyOtp','verifyAccessToken'],true)||!is_array($payload)||array_key_exists('authkey',$payload)||!is_string($key)||!preg_match('/^[\x21-\x7e]{8,256}$/D',$key))return null;
 if($webProof){
  if($operation!=='verifyAccessToken'||count($payload)!==1||!is_string($payload['access-token']??null)||$payload['access-token']==='')return null;
  return [
   'url'=>'https://control.msg91.com/api/v5/widget/verifyAccessToken',
   'headers'=>['accept: application/json','content-type: application/json'],
   'body'=>json_encode(['authkey'=>$key,'access-token'=>$payload['access-token']],JSON_THROW_ON_ERROR)
  ];
 }
 return ['url'=>'https://api.msg91.com/api/v5/widget/'.$operation,'headers'=>['accept: application/json','content-type: application/json','authkey: '.$key],'body'=>json_encode($payload,JSON_THROW_ON_ERROR)];
}
// Only a provider-success response may yield a verified phone identifier. Integer
// encoding is lossless for Indian country-code + phone numbers on 64-bit PHP.
function mv_auth_widget_verified_phone($response){
 if(!is_array($response)||($response['type']??null)!=='success')return null;
 $value=$response['message']??null;
 if(is_int($value))$value=(string)$value;
 return is_string($value)&&preg_match('/^\+?91[6-9][0-9]{9}$/D',$value)?$value:null;
}
// Provider messages are untrusted and can contain credentials/identifiers. Return
// a fixed category only, never include provider text or response values in logs.
function mv_auth_widget_response_kind($response,$operation){
 if(!is_array($response))return 'invalid_response';
 if(($response['type']??null)==='success'){
  return ($operation==='verifyAccessToken'?mv_auth_widget_verified_phone($response)!==null:is_string($response['message']??null))?'success':'unexpected_success_shape';
 }
 foreach(['code','error_code','errorCode'] as $field){
  $value=$response[$field]??null;
  if($value===418||$value==='418')return 'ip_not_whitelisted';
  if($value===207||$value==='207')return 'invalid_authkey';
  if($value===429||$value==='429')return 'provider_rate_limit';
 }
 foreach(['message','error','error_description'] as $field){
  $value=$response[$field]??null;
  if(!is_string($value)||strlen($value)>512)continue;
  if(preg_match('/\b(?:ip(?: address)?[^a-z0-9]{0,6}(?:not (?:white|allow)listed|blocked|blacklisted|unauthori[sz]ed)|(?:white|allow)list(?:ed|ing)? (?:ip|ip address)|ip security)\b/i',$value))return 'ip_not_whitelisted';
  if(preg_match('/\b(?:auth[\s_-]*key|authentication key)\b/i',$value))return 'authkey_rejected';
  if(preg_match('/\baccess[\s_-]*token (?:is )?already (?:verified|used)\b/i',$value))return 'access_token_replayed';
  if(preg_match('/\b(?:invalid access[\s_-]*token|access[\s_-]*token (?:is )?(?:invalid|expired|required|missing)|expired access[\s_-]*token)\b/i',$value))return 'access_token_rejected';
  if(preg_match('/\b(?:unauthori[sz]ed|permission denied|access denied|forbidden)\b/i',$value))return 'provider_unauthorized';
  if(preg_match('/\b(?:rate limit|too many requests|throttled)\b/i',$value))return 'provider_rate_limit';
 }
 return 'provider_rejected';
}
function mv_auth_widget_call($operation,$payload,$webProof=false){
 if(!mv_auth_widget_ready())return null;
 $request=mv_auth_widget_http_request($operation,$payload,mv_auth_msg91_key($webProof),$webProof);
 if($request===null)return null;
 $headers=$request['headers'];$body=$request['body'];$response='';
 $ch=curl_init($request['url']);
 if($ch===false)return null;
 try{
  curl_setopt_array($ch,[CURLOPT_POST=>true,CURLOPT_POSTFIELDS=>$body,CURLOPT_HTTPHEADER=>$headers,CURLOPT_RETURNTRANSFER=>false,CURLOPT_FOLLOWLOCATION=>false,CURLOPT_CONNECTTIMEOUT_MS=>1800,CURLOPT_TIMEOUT_MS=>5000,CURLOPT_SSL_VERIFYPEER=>true,CURLOPT_SSL_VERIFYHOST=>2,CURLOPT_WRITEFUNCTION=>function($ch,$chunk)use(&$response){if(strlen($response)+strlen($chunk)>16384)return 0;$response.=$chunk;return strlen($chunk);}]);
  $ok=curl_exec($ch);$status=curl_getinfo($ch,CURLINFO_RESPONSE_CODE);
  // Never log the response body, Authkey, identifier or access token.
  if($ok===false||$status!==200){error_log('Mayuric MSG91 '.$operation.' transport failed (HTTP '.(int)$status.', cURL '.curl_errno($ch).')');return null;}
  $data=json_decode($response,true,16);
  if(!is_array($data)){error_log('Mayuric MSG91 '.$operation.' invalid response');return null;}
  $kind=mv_auth_widget_response_kind($data,$operation);
  if($kind!=='success')error_log('Mayuric MSG91 '.$operation.' result='.$kind);
  return $data;
 }finally{curl_close($ch);}
}
function mv_auth_widget_success($response){
 return is_array($response)&&($response['type']??null)==='success'&&is_string($response['message']??null)?$response['message']:null;
}
function mv_auth_widget_send($id,$phone,$transport=null){
 if(!mv_auth_widget_ready())return false;
 $call=$transport??'mv_auth_widget_call';$req=mv_auth_widget_success($call('sendOtp',['widgetId'=>MV_AUTH_MSG91_WIDGET_ID,'identifier'=>substr($phone,1)]));
 if(!is_string($req)||!preg_match('/^[A-Za-z0-9_-]{1,256}$/D',$req))return false;
 // Never reuse a provider request across local OTP rows, even when the provider returns a duplicate.
 q('INSERT INTO mv_auth_widget_requests(otp_id,widget_hash,provider_req) VALUES(?,?,?)',[$id,hash('sha256',MV_AUTH_MSG91_WIDGET_ID),$req]);
 return true;
}
function mv_auth_widget_verify($row,$code,$transport=null){
 if(!mv_auth_widget_ready())return false;
 $link=q('SELECT widget_hash,provider_req FROM mv_auth_widget_requests WHERE otp_id=?',[$row['id']])->fetch();
 if(!$link||!hash_equals($link['widget_hash'],hash('sha256',MV_AUTH_MSG91_WIDGET_ID)))return false;
 $call=$transport??'mv_auth_widget_call';
 $jwt=mv_auth_widget_success($call('verifyOtp',['widgetId'=>MV_AUTH_MSG91_WIDGET_ID,'reqId'=>$link['provider_req'],'otp'=>$code]));
 if(!is_string($jwt)||strlen($jwt)>8192||!preg_match('/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/D',$jwt))return false;
 // Never decode or trust a client-supplied JWT. Validate the exact provider-issued token.
 $identifier=mv_auth_widget_verified_phone($call('verifyAccessToken',['access-token'=>$jwt]));
 unset($jwt);
 if(!is_string($identifier)||!preg_match('/^\+?91[6-9][0-9]{9}$/D',$identifier))return false;
 $phone='+'.ltrim($identifier,'+');
 return hash_equals($row['phone_blind_idx'],mv_auth_phone_index($phone));
}
// No JWT is trusted locally. The exact token must succeed at MSG91, then the verified
// identifier must match the blind index. Persist only a hash to reject concurrent/replayed grants.
function mv_auth_widget_web_verify($row,$token,$transport=null){
 if(!mv_auth_widget_web_allowed($row['purpose'])||!is_string($token)||strlen($token)>8192||!preg_match('/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/D',$token))return false;
 $link=q('SELECT widget_hash,provider_req FROM mv_auth_widget_requests WHERE otp_id=?',[$row['id']])->fetch();
 if(!$link||!hash_equals($link['widget_hash'],hash('sha256',mv_auth_widget_web_config()['widgetId']))||$link['provider_req']!=='web-local-'.$row['id'])return false;
 $hash=hash('sha256',$token);
 if(q('SELECT 1 FROM mv_auth_web_widget_proofs WHERE token_hash=?',[$hash])->fetchColumn())return false;
 $payload=['access-token'=>$token];
 $response=$transport===null
  ?mv_auth_widget_call('verifyAccessToken',$payload,true)
  :$transport('verifyAccessToken',$payload);
 $identifier=mv_auth_widget_verified_phone($response);
 if($identifier===null){if($transport===null)error_log('Mayuric MSG91 web proof result=provider_not_confirmed');return false;}
 if(!hash_equals($row['phone_blind_idx'],mv_auth_phone_index('+'.ltrim($identifier,'+')))){if($transport===null)error_log('Mayuric MSG91 web proof result=identifier_mismatch');return false;}
 // MSG91 verifies the JWT signature, expiry and one-time use. If the validated token
 // contains an issue time, reject proofs minted before this local request (clock skew 5s).
 $payload=explode('.',$token)[1];$claims=json_decode((string)base64_decode(strtr($payload,'-_','+/'),true),true,16);
 if(!is_array($claims))return false;
 foreach(['widgetId','widget_id'] as $field)if(isset($claims[$field])&&$claims[$field]!==mv_auth_widget_web_config()['widgetId'])return false;
 if(array_key_exists('iat',$claims)&&(!is_int($claims['iat'])||$claims['iat']<(int)$row['created']-5||$claims['iat']>time()+5))return false;
 if(array_key_exists('exp',$claims)&&(!is_int($claims['exp'])||$claims['exp']<=time()))return false;
 if((int)$row['expires']<=time())return false;
 try{q('INSERT INTO mv_auth_web_widget_proofs(token_hash,otp_id) VALUES(?,?)',[$hash,$row['id']]);}catch(PDOException $e){if((int)($e->errorInfo[1]??0)===1062)return false;throw $e;}
 return true;
}
function mv_auth_sms_send($phone,$code){
 if(defined('APP_ENV')&&APP_ENV==='dev'&&defined('MV_AUTH_SMS_LOG')){
  $file=MV_AUTH_SMS_LOG;$dir=is_string($file)?realpath(dirname($file)):false;$root=realpath(__DIR__);$web=realpath($_SERVER['DOCUMENT_ROOT']??__DIR__);
  if(!$dir||!$root||!$web||$dir===$root||$dir===$web||str_starts_with($dir,$root.DIRECTORY_SEPARATOR)||str_starts_with($dir,$web.DIRECTORY_SEPARATOR)||is_link($file))return false;
  $old=umask(0077);try{return file_put_contents($file,json_encode(['phone'=>$phone,'code'=>$code],JSON_THROW_ON_ERROR)."\n",FILE_APPEND|LOCK_EX)!==false;}finally{umask($old);}
 }
 $var=defined('MV_AUTH_MSG91_VARIABLE')&&is_string(MV_AUTH_MSG91_VARIABLE)&&preg_match('/^[A-Za-z][A-Za-z0-9_]{0,30}$/D',MV_AUTH_MSG91_VARIABLE)?MV_AUTH_MSG91_VARIABLE:'OTP';
 if($var==='mobiles')return false;
 $payload=['template_id'=>MV_AUTH_MSG91_TEMPLATE,'short_url'=>'0','recipients'=>[['mobiles'=>substr($phone,1),$var=>$code]]];
 $ch=curl_init('https://control.msg91.com/api/v5/flow');
 curl_setopt_array($ch,[CURLOPT_POST=>true,CURLOPT_POSTFIELDS=>json_encode($payload,JSON_THROW_ON_ERROR),CURLOPT_HTTPHEADER=>['accept: application/json','content-type: application/json','authkey: '.MV_AUTH_MSG91_KEY],CURLOPT_RETURNTRANSFER=>true,CURLOPT_FOLLOWLOCATION=>false,CURLOPT_CONNECTTIMEOUT_MS=>1800,CURLOPT_TIMEOUT_MS=>5000,CURLOPT_SSL_VERIFYPEER=>true,CURLOPT_SSL_VERIFYHOST=>2]);
 $response=curl_exec($ch);$status=curl_getinfo($ch,CURLINFO_RESPONSE_CODE);curl_close($ch);
 $data=is_string($response)?json_decode($response,true):null;return $status===200&&is_array($data)&&($data['type']??null)==='success';
}
function mv_auth_otp_purpose($v,$allowWeb=false){
 if($v==='login'&&$allowWeb&&mv_auth_phone_enabled()&&mv_auth_widget_web_allowed('login'))return $v;
 if(!in_array($v,['signup','reset','attach','recovery'],true))err('Invalid verification purpose');mv_config_otp_purpose($v);return $v;
}
function mv_auth_otp_device($purpose,$uid=0){
 $device=mv_auth_device();if($purpose!=='attach')return $device;
 if(!$uid)err('Please log in',401);
 return mv_auth_digest('attach-device',$device.'|'.(int)$uid);
}
function mv_auth_otp_challenge($purpose,$uid=0,$allowWeb=false){
 $purpose=mv_auth_otp_purpose($purpose,$allowWeb);$device=mv_auth_otp_device($purpose,$uid);rl('otp-pow-ip:'.($_SERVER['REMOTE_ADDR']??''),30,600);rl('otp-pow-device:'.mv_auth_device(),20,600);
 $seed=bin2hex(random_bytes(16));$expires=time()+180;$payload=$seed.'.'.$expires;
 return ['challenge'=>$payload.'.'.mv_auth_digest('pow',$purpose.'|'.$device.'|'.$payload),'difficulty'=>14];
}
function mv_auth_otp_proof($challenge,$nonce,$purpose,$device){
 if(!is_string($challenge)||!preg_match('/^([a-f0-9]{32})\.([0-9]{10})\.([a-f0-9]{64})$/D',$challenge,$m)||!is_string($nonce)||!preg_match('/^[0-9]{1,10}$/D',$nonce))err('Verification challenge expired. Please retry.');
 $payload=$m[1].'.'.$m[2];if((int)$m[2]<time()||(int)$m[2]>time()+180||!hash_equals(mv_auth_digest('pow',$purpose.'|'.$device.'|'.$payload),$m[3]))err('Verification challenge expired. Please retry.');
 $hash=hash('sha256',$challenge.':'.$nonce);if(!preg_match('/^000[0-3]/D',$hash))err('Verification challenge not solved.');
 return hash('sha256',$challenge);
}
function mv_auth_otp_send($in,$uid,$transport=null,$allowWeb=false){
 mv_security_schema();$purpose=mv_auth_otp_purpose($in['purpose']??null,$allowWeb);
 $web=($in['widget_web']??false)===true;
 if(($web&&(!$allowWeb||!mv_auth_widget_web_allowed($purpose)))||($purpose==='login'&&(!$web||$uid)))err('Verification method unavailable.',400);
 if($web){mv_auth_phone_schema();mv_auth_widget_schema();mv_auth_widget_web_schema();}if($purpose==='attach'&&!$uid)err('Please log in',401);
 if(!empty($in['website']))err('Unable to send verification code.');
 $phone=mv_auth_phone($in['phone']??null);$blind=mv_auth_phone_index($phone);$device=mv_auth_otp_device($purpose,$uid);
 $pow=mv_auth_otp_proof($in['challenge']??null,$in['nonce']??null,$purpose,$device);
 $ip=mv_auth_digest('ip',$_SERVER['REMOTE_ADDR']??'');$prefix=mv_auth_digest('prefix',substr($phone,0,6));
 rl('otp-number-hour:'.$blind,mv_config('otp_number_hour'),3600);rl('otp-number-day:'.$blind,mv_config('otp_number_day'),86400);rl('otp-ip-hour:'.$ip,mv_config('otp_ip_hour'),3600);rl('otp-ip-day:'.$ip,mv_config('otp_ip_day'),86400);rl('otp-device-hour:'.mv_auth_device(),mv_config('otp_device_hour'),3600);rl('otp-device-day:'.mv_auth_device(),mv_config('otp_device_day'),86400);rl('otp-prefix:'.$prefix,mv_config('otp_prefix_hour'),3600);
 $cap=mv_config('otp_global_hour');
 rl('otp-global-hour',$cap,3600);
 if(q('SELECT 1 FROM mv_auth_otp_requests WHERE pow_hash=?',[$pow])->fetchColumn())err('Verification challenge already used.');
 $recent=q('SELECT COUNT(*) n,MAX(created) last FROM mv_auth_otp_requests WHERE phone_blind_idx=? AND created>UNIX_TIMESTAMP()-3600',[$blind])->fetch();
 $wait=min(120,30*(1+max(0,(int)$recent['n']-1)));$elapsed=time()-(int)$recent['last'];if($recent['last']&&$elapsed<$wait){header('Retry-After: '.($wait-$elapsed));err('Please wait before requesting another code.',429);}
 rl('otp-cooldown:'.$blind,1,30);
 $id=bin2hex(random_bytes(16));$widget=mv_auth_widget_selected();$code=null;
 if($web){$h=mv_auth_widget_web_marker();}
 elseif($widget){mv_auth_widget_schema();$h=mv_auth_widget_marker();}
 else{$code=str_pad((string)random_int(0,999999),6,'0',STR_PAD_LEFT);$h=mv_auth_digest('otp-code',$id.'|'.$code);}
 q('INSERT INTO mv_auth_otp_requests(id,purpose,phone_blind_idx,code_hmac,device_hash,ip_hash,pow_hash,max_attempts,expires,created) VALUES(?,?,?,?,?,?,?,?,UNIX_TIMESTAMP()+?,UNIX_TIMESTAMP())',[$id,$purpose,$blind,$h,$device,$ip,$pow,mv_config('otp_max_attempts'),mv_config('otp_ttl_seconds')]);
 if($web)q('INSERT INTO mv_auth_widget_requests(otp_id,widget_hash,provider_req) VALUES(?,?,?)',[$id,hash('sha256',mv_auth_widget_web_config()['widgetId']),'web-local-'.$id]);
 $beg=hrtime(true);
 // Web account lookup always requires a successful possession check, even for a missing account.
 $identify=$allowWeb&&!$web&&$purpose==='reset'&&($in['identify']??false)===true;
 $eligible=$identify||$purpose!=='reset'||(bool)q('SELECT 1 FROM mv_auth_phone_accounts p JOIN users u ON u.id=p.user_id WHERE p.phone_blind_idx=?',[$blind])->fetchColumn();
 $delivered=false;try{if($eligible)$delivered=$web||($widget?mv_auth_widget_send($id,$phone,$transport):mv_auth_sms_send($phone,$code));}catch(Throwable $e){error_log('Mayuric OTP transport failed');}
 unset($code);if($delivered){q('UPDATE mv_auth_otp_requests SET delivery=1 WHERE id=?',[$id]);q('UPDATE mv_auth_otp_requests SET expires=0,grant_expires=0 WHERE phone_blind_idx=? AND purpose=? AND device_hash=? AND id<>? AND consumed_at IS NULL',[$blind,$purpose,$device,$id]);}
 mv_audit_append($uid?'user':'anonymous',(int)$uid,'otp_send',(int)$uid,['purpose'=>$purpose,'outcome'=>$delivered?($web?'widget_ready':'sent'):'not_sent']);
 if($purpose==='reset'&&!$identify)usleep((int)max(0,5000000-(hrtime(true)-$beg)/1000));
 if(($purpose!=='reset'||$identify)&&!$delivered)err('Could not send a verification code. Please try again later.',503);
 if(random_int(1,20)===1)q('DELETE FROM mv_auth_otp_requests WHERE created<UNIX_TIMESTAMP()-86400 ORDER BY created LIMIT 100');
 return ['request_id'=>$id,'expires_in'=>mv_config('otp_ttl_seconds'),'resend_after'=>min(120,30*(1+(int)$recent['n'])),'message'=>$identify?'SMS requested. Use the latest code to find your account.':($purpose==='reset'?"If an account matches, we've sent a code.":($web?'Complete verification in the secure popup.':'Verification code requested.'))];
}
function mv_auth_otp_verify($in,$uid,$transport=null,$allowWeb=false){
 global $db;mv_security_schema();$id=$in['request_id']??null;$code=$in['code']??null;$token=$in['access_token']??null;$purpose=mv_auth_otp_purpose($in['purpose']??null,$allowWeb);
 $web=array_key_exists('access_token',$in);
 if($web&&(!$allowWeb||!mv_auth_widget_web_allowed($purpose)||array_key_exists('code',$in)||!is_string($token)||strlen($token)>8192||!preg_match('/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/D',$token)))err('Verification expired or invalid. Request a new code.');
 if($purpose==='login'&&(!$web||$uid))err('Verification method unavailable.');
 if($web)mv_auth_widget_web_schema();if($purpose==='attach'&&!$uid)err('Please log in',401);
 if(!is_string($id)||!preg_match('/^[a-f0-9]{32}$/D',$id)||(!$web&&(!is_string($code)||!preg_match('/^[0-9]{6}$/D',$code))))err('Enter the six-digit code.');
 $device=mv_auth_otp_device($purpose,$uid);rl('otp-verify-device:'.mv_auth_device(),30,600);rl('otp-verify-ip:'.($_SERVER['REMOTE_ADDR']??''),60,600);
 $db->beginTransaction();$r=q('SELECT * FROM mv_auth_otp_requests WHERE id=? FOR UPDATE',[$id])->fetch();
 if(!$r||$r['device_hash']!==$device||$r['purpose']!==$purpose||$r['verified_at']!==null||$r['consumed_at']!==null||(int)$r['expires']<=time()||(int)$r['attempts']>=(int)$r['max_attempts'])err('Code expired or invalid. Request a new code.',400);
 $matched=false;
 if((int)$r['delivery']){
  if(hash_equals($r['code_hmac'],mv_auth_widget_web_marker())){
   if($web)try{$matched=mv_auth_widget_web_verify($r,$token,$transport);}catch(Throwable $e){error_log('Mayuric web widget verification failed');}
  }elseif($web){$matched=false;}
  elseif(hash_equals($r['code_hmac'],mv_auth_widget_marker())){
   // The row lock serializes attempts, provider verification and local single-use grant issuance.
   try{$matched=mv_auth_widget_verify($r,$code,$transport);}catch(Throwable $e){error_log('Mayuric widget verification failed');}
  }else $matched=hash_equals($r['code_hmac'],mv_auth_digest('otp-code',$id.'|'.$code));
 }
 if(!$matched||(int)$r['expires']<=time()){
  $left=max(0,(int)$r['max_attempts']-(int)$r['attempts']-1);q('UPDATE mv_auth_otp_requests SET attempts=attempts+1 WHERE id=?',[$id]);mv_audit_append($uid?'user':'anonymous',(int)$uid,'otp_verify',(int)$uid,['purpose'=>$purpose,'outcome'=>'denied']);$db->commit();err($left?($web?'Phone verification could not be confirmed. Request a new code.':'Could not verify the code. Check the latest SMS. '.$left.' tries left.'):'Too many attempts. Request a new code.',400);
 }
 $account=null;
 if($purpose==='reset'){
  $account=q('SELECT u.name,u.username FROM mv_auth_phone_accounts p JOIN users u ON u.id=p.user_id WHERE p.phone_blind_idx=? AND p.verified_at<=? FOR UPDATE',[$r['phone_blind_idx'],$r['created']])->fetch();
  if(!$account){
   q('UPDATE mv_auth_otp_requests SET consumed_at=UNIX_TIMESTAMP(),expires=0 WHERE id=?',[$id]);
   $db->commit();err('No account was linked to this number. Try another number or sign in with your username.',404);
  }
 }
 $grant=bin2hex(random_bytes(32));q('UPDATE mv_auth_otp_requests SET verified_at=UNIX_TIMESTAMP(),grant_hash=?,grant_expires=UNIX_TIMESTAMP()+? WHERE id=?',[hash('sha256',$grant),$purpose==='login'?300:($purpose==='reset'?600:900),$id]);mv_audit_append($uid?'user':'anonymous',(int)$uid,'otp_verify',(int)$uid,['purpose'=>$purpose,'outcome'=>'verified']);$db->commit();return ($account&&$allowWeb?['account'=>$account]:[])+['grant'=>$grant,'expires_in'=>$purpose==='login'?300:($purpose==='reset'?600:900)];
}
function mv_auth_grant_lock($grant,$phone,$purpose,$uid=0){
 mv_auth_otp_purpose($purpose,$purpose==='login');
 if(!is_string($grant)||!preg_match('/^[a-f0-9]{64}$/D',$grant))err('Verify your phone first.',403);
 $r=q('SELECT * FROM mv_auth_otp_requests WHERE grant_hash=? FOR UPDATE',[hash('sha256',$grant)])->fetch();
 if(!$r||$r['purpose']!==$purpose||$r['device_hash']!==mv_auth_otp_device($purpose,$uid)||$r['phone_blind_idx']!==mv_auth_phone_index($phone)||$r['verified_at']===null||$r['consumed_at']!==null||(int)$r['grant_expires']<=time())err('Phone verification expired. Please verify again.',403);
 return $r;
}
function mv_auth_unique_username(){
 return (bool)q("SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users' AND NON_UNIQUE=0 GROUP BY INDEX_NAME HAVING COUNT(*)=1 AND MAX(COLUMN_NAME)='username' AND MAX(COALESCE(SUB_PART,0))=0")->fetchColumn();
}
function mv_auth_new_password($value,$username,$phone=''){
 $pw=mv_auth_password($value,true);$lower=strtolower($pw);
 if(!preg_match('/[a-z]/i',$pw)||!preg_match('/[0-9]/',$pw)||in_array($lower,['password','password123','12345678','qwerty123','admin123','letmein123','welcome123','mayuric123','iloveyou','123456789'],true))err('Use a stronger password with letters and numbers.');
 if(($username!==''&&str_contains($lower,strtolower($username)))||($phone!==''&&str_contains($lower,substr($phone,-10))))err('Password must not contain your username or phone number.');
 return $pw;
}
function mv_auth_dob($v,$age){
 if(!is_string($v)||!preg_match('/^\d{4}-\d{2}-\d{2}$/D',$v))err('Enter your date of birth.');
 $d=DateTimeImmutable::createFromFormat('!Y-m-d',$v,new DateTimeZone('UTC'));$now=new DateTimeImmutable('today',new DateTimeZone('UTC'));
 if(!$d||$d->format('Y-m-d')!==$v||$d>$now||$d->diff($now)->y>120)err('Enter a valid date of birth.');
 if($d->diff($now)->y<$age)err('Mayuric is currently available to people aged '.$age.' and older.');
 return $v;
}
function mv_auth_signup_verified($in){
 global $db;
 $policy=mv_auth_policy();if(!$policy['signup_enabled'])err('Account creation is temporarily unavailable. Please try again later.',503);
 mv_auth_phone_schema();mv_auth_tokens_init();if(!mv_auth_unique_username())err('Account creation temporarily unavailable.',503);
 $un=$in['username']??null;if(($reason=mv_auth_username_rule($un))!==null)err($reason);
 $nm=is_string($in['name']??null)?trim($in['name']):'';if($nm===''||mb_strlen($nm)>40)err('Enter your name (max 40 characters).');
 $skip=($in['skip_phone']??false)===true;
 if($skip){
  if(array_key_exists('phone',$in)||array_key_exists('grant',$in))err('Choose either phone verification or skip.');
  $device=mv_auth_otp_device('signup');
  $proof=mv_auth_otp_proof($in['challenge']??null,$in['nonce']??null,'signup',$device);
  rl('signup-proof:'.$proof,1,240);rl('signup-device:'.$device,3,86400);
  $phone='';
 }else $phone=mv_auth_phone($in['phone']??null);
 $dob=mv_auth_dob($in['dob']??null,$policy['min_age']);$pw=mv_auth_new_password($in['password']??null,$un,$phone);
 if(($in['consent']??null)!==true||($in['consent_version']??null)!==$policy['consent_version'])err('Review and accept the current terms and privacy notices.');
 $hash=password_hash($pw,PASSWORD_DEFAULT);mv_auth_name_schema();mv_auth_cache_schema();$lock=mv_auth_name_lock();$db->beginTransaction();
 try{
 mv_config_snapshot(true);
 if(!mv_auth_policy()['signup_enabled'])err('Account creation is temporarily unavailable. Please try again later.',503);
 if(($reason=mv_auth_username_rule($un))!==null)err($reason);
 $grant=$skip?null:mv_auth_grant_lock($in['grant']??null,$phone,'signup');
 if(mv_auth_name_taken($un,0,false))err('That username was just taken.',409);
 if(!$skip&&q('SELECT 1 FROM mv_auth_phone_accounts WHERE phone_blind_idx=?',[mv_auth_phone_index($phone)])->fetchColumn())err('This number cannot be used for a new account. Try logging in or resetting your password.',409);
 q('INSERT INTO users(username,name,pass) VALUES(?,?,?)',[$un,$nm,$hash]);$id=(int)$db->lastInsertId();
 // Age is checked above. Do not create a placeholder for a skipped phone.
 if(!$skip)q('INSERT INTO mv_auth_phone_accounts(user_id,phone_blind_idx,phone_box,dob,verified_at) VALUES(?,?,?,?,UNIX_TIMESTAMP())',[$id,mv_auth_phone_index($phone),mv_auth_phone_box($phone),$dob]);
 q('INSERT INTO mv_auth_consents(user_id,consent_version,created,ip_hash) VALUES(?,?,UNIX_TIMESTAMP(),?)',[$id,$policy['consent_version'],mv_auth_digest('ip',$_SERVER['REMOTE_ADDR']??'')]);
 if(!$skip)q('UPDATE mv_auth_otp_requests SET consumed_at=UNIX_TIMESTAMP(),grant_hash=NULL WHERE id=?',[$grant['id']]);
 $token=mv_auth_issue($id);mv_audit_append('user',$id,'signup',$id);mv_auth_cache_bump();$db->commit();
 }catch(PDOException $e){if($db->inTransaction())$db->rollBack();if((int)($e->errorInfo[1]??0)===1062)err('Username or phone was just taken. Please review your details.',409);throw $e;}finally{mv_auth_name_unlock($lock);}
 mv_auth_bind($id,$token);mv_auth_cookie('mv_chat_grant','',1,true);return ['ok'=>1];
}
function mv_auth_reset_verified($in){
 global $db;mv_auth_phone_require();mv_auth_tokens_init();$phone=mv_auth_phone($in['phone']??null);rl('otp-reset-device:'.mv_auth_device(),5,600);
 $db->beginTransaction();$grant=mv_auth_grant_lock($in['grant']??null,$phone,'reset');
 $u=q('SELECT u.id,u.username,u.pass FROM mv_auth_phone_accounts p JOIN users u ON u.id=p.user_id WHERE p.phone_blind_idx=? AND p.verified_at<=? FOR UPDATE',[mv_auth_phone_index($phone),$grant['created']])->fetch();
 if(!$u)err('Unable to reset your password.',403);
 $pw=mv_auth_new_password($in['password']??null,$u['username'],$phone);if(password_verify($pw,$u['pass']))err('Choose a password different from your current password.');
 q('UPDATE users SET pass=? WHERE id=?',[password_hash($pw,PASSWORD_DEFAULT),$u['id']]);mv_auth_rotate_all($u['id']);
 q('UPDATE mv_auth_otp_requests SET consumed_at=UNIX_TIMESTAMP(),grant_hash=NULL WHERE phone_blind_idx=? AND purpose IN("reset","login") AND consumed_at IS NULL',[$grant['phone_blind_idx']]);
 $token=mv_auth_issue($u['id']);mv_audit_append('user',$u['id'],'password_reset',$u['id']);$db->commit();mv_auth_bind($u['id'],$token);mv_auth_cookie('mv_chat_grant','',1,true);
 try{q('DELETE FROM mv_chat_grants WHERE user_id=?',[$u['id']]);mv_auth_login_reset_device(mv_auth_device(),$u['username'],$phone);}catch(Throwable $e){error_log('Mayuric post-reset cleanup failed');}mv_auth_security_notice($u['id'],'pw_chg');return ['ok'=>1];
}
function mv_auth_widget_login($in,$uid){
 global $db;if($uid||!mv_auth_widget_web_allowed('login'))err('Verification method unavailable.',403);
 mv_auth_phone_require();mv_auth_tokens_init();$phone=mv_auth_phone($in['phone']??null);$device=mv_auth_device();
 rl('lg:'.($_SERVER['REMOTE_ADDR']??''),mv_config('login_ip'),600);rl('lu:'.$phone,mv_config('login_name'),600);rl('lgdevice:'.$device,mv_config('login_device'),600);rl('lgglobal',mv_config('login_global'),60);
 $db->beginTransaction();
 try{
  $grant=mv_auth_grant_lock($in['grant']??null,$phone,'login');
  if(!hash_equals($grant['code_hmac'],mv_auth_widget_web_marker()))err('Verify your phone first.',403);
  $id=(int)q('SELECT u.id FROM mv_auth_phone_accounts p JOIN users u ON u.id=p.user_id WHERE p.phone_blind_idx=? FOR UPDATE',[$grant['phone_blind_idx']])->fetchColumn();
  if(!$id)err('Unable to log in with this number. Use username and password or create an account.',403);
  $known=mv_auth_known_device($id,$device);mv_auth_revoke_device(0,$_SESSION['device_hash']??null,$_COOKIE['gs_rt']??null);$token=mv_auth_issue($id);
  q('UPDATE mv_auth_otp_requests SET consumed_at=UNIX_TIMESTAMP(),grant_hash=NULL WHERE id=?',[$grant['id']]);
  mv_audit_append('user',$id,'login_success',$id,['channel'=>'browser']);$db->commit();
  mv_auth_bind($id,$token);mv_auth_cookie('mv_chat_grant','',1,true);if(!$known)mv_auth_security_notice($id,'login_new');return ['ok'=>1];
 }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
}
function mv_auth_attach_verified($in,$uid){
 global $db;if(!$uid)err('Please log in',401);mv_auth_phone_require();$phone=mv_auth_phone($in['phone']??null);$password=mv_auth_password($in['password']??null);rl('otp-attach:'.$uid,5,600);
 $db->beginTransaction();$grant=mv_auth_grant_lock($in['grant']??null,$phone,'attach',$uid);$hash=q('SELECT pass FROM users WHERE id=? FOR UPDATE',[$uid])->fetchColumn();
 if(!is_string($hash)||!password_verify($password,$hash))err('Current password is incorrect.',403);
 if(q('SELECT 1 FROM mv_auth_phone_accounts WHERE user_id=?',[$uid])->fetchColumn())err('Your account already has a verified phone.',409);
 try{q('INSERT INTO mv_auth_phone_accounts(user_id,phone_blind_idx,phone_box,verified_at) VALUES(?,?,?,UNIX_TIMESTAMP())',[$uid,mv_auth_phone_index($phone),mv_auth_phone_box($phone)]);}catch(PDOException $e){if((int)($e->errorInfo[1]??0)===1062)err('This number cannot be used.',409);throw $e;}
 q('UPDATE mv_auth_otp_requests SET consumed_at=UNIX_TIMESTAMP(),grant_hash=NULL WHERE id=?',[$grant['id']]);mv_audit_append('user',$uid,'phone_attach',$uid);$db->commit();return ['ok'=>1];
}

// Per-device/identifier login escalation. Unknown accounts follow the same state machine.
function mv_auth_login_state_init(){
 static $ready=false;if($ready)return;
 try{q('SELECT bucket FROM mv_auth_login_failures LIMIT 0');}catch(PDOException $e){if($e->getCode()!=='42S02')throw $e;
 q('CREATE TABLE IF NOT EXISTS mv_auth_login_failures(bucket CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,failures TINYINT UNSIGNED NOT NULL DEFAULT 0,updated BIGINT UNSIGNED NOT NULL,locked_until BIGINT UNSIGNED NOT NULL DEFAULT 0,challenge CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,challenge_expires BIGINT UNSIGNED NOT NULL DEFAULT 0,KEY expiry(updated)) ENGINE=InnoDB');}$ready=true;
}
function mv_auth_login_bucket($device,$identifier){return hash('sha256','mv-login-v1|'.$device.'|'.substr($identifier,0,80));}
function mv_auth_login_escalation($bucket,$in){
 global $db;mv_auth_login_state_init();
 if(random_int(1,30)===1)q('DELETE FROM mv_auth_login_failures WHERE updated<UNIX_TIMESTAMP()-86400 ORDER BY updated LIMIT 100');
 $db->beginTransaction();
 q('INSERT IGNORE INTO mv_auth_login_failures(bucket,updated) VALUES(?,UNIX_TIMESTAMP())',[$bucket]);
 $r=q('SELECT *,UNIX_TIMESTAMP() now_ts FROM mv_auth_login_failures WHERE bucket=? FOR UPDATE',[$bucket])->fetch();$now=(int)$r['now_ts'];
 if((int)$r['locked_until']>$now){$db->commit();header('Retry-After: '.((int)$r['locked_until']-$now));err('Too many attempts. Try again later or reset your password.',429);}
 if((int)$r['locked_until']!==0||(int)$r['updated']<$now-900){q('UPDATE mv_auth_login_failures SET failures=0,locked_until=0,challenge=NULL,challenge_expires=0,updated=? WHERE bucket=?',[$now,$bucket]);$r['failures']=0;$r['challenge']=null;}
 if((int)$r['failures']>=mv_config('login_pow_after')){
 $challenge=$in['challenge']??null;$nonce=$in['nonce']??null;
 $valid=is_string($challenge)&&is_string($nonce)&&preg_match('/^[a-f0-9]{64}$/D',$challenge)&&preg_match('/^[0-9]{1,10}$/D',$nonce)&&is_string($r['challenge'])&&hash_equals($r['challenge'],$challenge)&&(int)$r['challenge_expires']>$now&&preg_match('/^000[0-3]/D',hash('sha256',$challenge.':'.$nonce));
 if(!$valid){$new=bin2hex(random_bytes(32));q('UPDATE mv_auth_login_failures SET challenge=?,challenge_expires=?,updated=? WHERE bucket=?',[$new,$now+180,$now,$bucket]);$db->commit();out(['error'=>'Complete a security check to continue.','challenge'=>$new,'difficulty'=>14],403);}
 q('UPDATE mv_auth_login_failures SET challenge=NULL,challenge_expires=0 WHERE bucket=?',[$bucket]);
 }
 $db->commit();
}
function mv_auth_login_failure($bucket){
 global $db;$db->beginTransaction();$r=q('SELECT failures,UNIX_TIMESTAMP() now_ts FROM mv_auth_login_failures WHERE bucket=? FOR UPDATE',[$bucket])->fetch();
 if(!$r){$db->commit();return 0;}
 $max=mv_config('login_lock_after');$n=min($max,(int)$r['failures']+1);$now=(int)$r['now_ts'];q('UPDATE mv_auth_login_failures SET failures=?,updated=?,locked_until=? WHERE bucket=?',[$n,$now,$n>=$max?$now+mv_config('login_lock_seconds'):0,$bucket]);$db->commit();return min(500000,max(0,$n-1)*75000);
}
function mv_auth_login_success($bucket){q('DELETE FROM mv_auth_login_failures WHERE bucket=?',[$bucket]);}
function mv_auth_login_reset_device($device,$username,$phone){
 mv_auth_login_state_init();foreach([$username,$phone,substr($phone,3)] as $id)mv_auth_login_success(mv_auth_login_bucket($device,strtolower($id)));
}

// F1/F3: additive status and append-only security ledger. Initialize before transactions.
function mv_security_schema(){
 static $ready=false;if($ready)return;
 global $db;if($db->inTransaction())throw new LogicException('Security schema must be initialized before transaction');
 $columns=['story_posted'=>'TINYINT UNSIGNED NOT NULL DEFAULT 0','status'=>"VARCHAR(20) NOT NULL DEFAULT 'active'",'status_until'=>'BIGINT UNSIGNED NULL','status_reason_code'=>"VARCHAR(40) NOT NULL DEFAULT ''",'status_ref'=>"CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL",'status_features'=>"VARCHAR(80) NOT NULL DEFAULT ''"];
 foreach($columns as $name=>$type){
  try{q('SELECT '.$name.' FROM users LIMIT 0');}catch(PDOException $e){if($e->getCode()!=='42S22')throw $e;try{q('ALTER TABLE users ADD COLUMN '.$name.' '.$type);}catch(PDOException $e){if((int)($e->errorInfo[1]??0)!==1060)throw $e;}}
 }
 try{q('SELECT last_hash FROM mv_auth_audit_head LIMIT 0');q('SELECT hash FROM mv_auth_audit_log LIMIT 0');}
 catch(PDOException $e){if($e->getCode()!=='42S02')throw $e;
 q('CREATE TABLE IF NOT EXISTS mv_auth_audit_head(id TINYINT UNSIGNED PRIMARY KEY,last_id BIGINT UNSIGNED NOT NULL,last_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL) ENGINE=InnoDB');
 q('CREATE TABLE IF NOT EXISTS mv_auth_audit_log(id BIGINT UNSIGNED PRIMARY KEY,ts BIGINT UNSIGNED NOT NULL,actor_type VARCHAR(16) NOT NULL,actor_id BIGINT UNSIGNED NOT NULL,action VARCHAR(32) NOT NULL,target_type VARCHAR(16) NOT NULL,target_id BIGINT UNSIGNED NOT NULL,meta JSON NOT NULL,ip_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,prev_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,KEY target_ts(target_type,target_id,ts)) ENGINE=InnoDB');
 }
 if(!q('SELECT id FROM mv_auth_audit_head WHERE id=1')->fetchColumn())q('INSERT IGNORE INTO mv_auth_audit_head(id,last_id,last_hash) VALUES(1,0,?)',[str_repeat('0',64)]);
 $ready=true;
}
function mv_audit_hash($r){
 $meta=is_string($r['meta'])?json_decode($r['meta'],true,512,JSON_THROW_ON_ERROR):$r['meta'];
 ksort($meta);
 return hash('sha256',json_encode([(string)$r['id'],(string)$r['ts'],$r['actor_type'],(string)$r['actor_id'],$r['action'],$r['target_type'],(string)$r['target_id'],$meta,$r['ip_hash'],$r['prev_hash']],JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR));
}
function mv_audit_append($actorType,$actor,$action,$target,$meta=[],$targetType='user'){
 global $db;mv_security_schema();
 if(!in_array($actorType,['user','anonymous','operator','system'],true)||!in_array($targetType,['user','post','comment'],true)||!preg_match('/^[a-z_]{2,32}$/D',$action))throw new LogicException('Invalid audit event');
 // Explicit low-cardinality metadata only. Never accept a request body or arbitrary reason text.
 $allowed=['channel','outcome','status','features','until','reason_code','ref','purpose','decision'];
 if(array_diff(array_keys($meta),$allowed))throw new LogicException('Invalid audit metadata');
 foreach($meta as $v)if(!is_int($v)&&(!is_string($v)||strlen($v)>100||!preg_match('/^[a-zA-Z0-9_,.-]*$/D',$v)))throw new LogicException('Invalid audit value');
 ksort($meta);$own=!$db->inTransaction();if($own)$db->beginTransaction();
 try{
  $head=q('SELECT last_id,last_hash FROM mv_auth_audit_head WHERE id=1 FOR UPDATE')->fetch();
  if(!$head)throw new RuntimeException('Audit head unavailable');
  $r=['id'=>(int)$head['last_id']+1,'ts'=>time(),'actor_type'=>$actorType,'actor_id'=>(int)$actor,'action'=>$action,'target_type'=>$targetType,'target_id'=>(int)$target,'meta'=>$meta,'ip_hash'=>mv_auth_phone_crypto_ready()?mv_auth_digest('audit-ip',$_SERVER['REMOTE_ADDR']??''):null,'prev_hash'=>$head['last_hash']];
  $hash=mv_audit_hash($r);
  q('INSERT INTO mv_auth_audit_log(id,ts,actor_type,actor_id,action,target_type,target_id,meta,ip_hash,prev_hash,hash) VALUES(?,?,?,?,?,?,?,?,?,?,?)',[$r['id'],$r['ts'],$r['actor_type'],$r['actor_id'],$r['action'],$r['target_type'],$r['target_id'],json_encode($meta,JSON_THROW_ON_ERROR),$r['ip_hash'],$r['prev_hash'],$hash]);
  q('UPDATE mv_auth_audit_head SET last_id=?,last_hash=? WHERE id=1',[$r['id'],$hash]);
  if($own)$db->commit();return $hash;
 }catch(Throwable $e){if($own&&$db->inTransaction())$db->rollBack();throw $e;}
}
function mv_audit_verify($checkpoint=null){
 global $db;mv_security_schema();
 if($checkpoint!==null&&(!is_array($checkpoint)||!is_int($checkpoint['rows']??null)||$checkpoint['rows']<0||!is_string($checkpoint['head']??null)||!preg_match('/^[a-f0-9]{64}$/D',$checkpoint['head'])))throw new InvalidArgumentException('Invalid audit checkpoint');
 $db->beginTransaction();
 try{$head=q('SELECT last_id,last_hash FROM mv_auth_audit_head WHERE id=1 FOR UPDATE')->fetch();$id=0;$prev=str_repeat('0',64);
  if($checkpoint!==null&&($checkpoint['rows']>(int)$head['last_id']||($checkpoint['rows']===0&&!hash_equals($prev,$checkpoint['head']))))throw new RuntimeException('Audit checkpoint mismatch');
  while($id<(int)$head['last_id']){
   $rows=q('SELECT * FROM mv_auth_audit_log WHERE id>? ORDER BY id LIMIT 500',[$id])->fetchAll();if(!$rows)throw new RuntimeException('Audit rows missing');
   foreach($rows as $r){if((int)$r['id']!==$id+1||!hash_equals($prev,$r['prev_hash'])||!hash_equals(mv_audit_hash($r),$r['hash']))throw new RuntimeException('Audit chain mismatch at row '.$r['id']);$id=(int)$r['id'];$prev=$r['hash'];if($checkpoint!==null&&$id===$checkpoint['rows']&&!hash_equals($prev,$checkpoint['head']))throw new RuntimeException('Audit checkpoint mismatch');}
  }
  if($id!==(int)$head['last_id']||!hash_equals($prev,$head['last_hash'])||q('SELECT 1 FROM mv_auth_audit_log WHERE id>? LIMIT 1',[$id])->fetchColumn())throw new RuntimeException('Audit head mismatch');
  $db->commit();return ['ok'=>true,'rows'=>$id,'head'=>$prev];
 }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
}
function mv_account_status($uid){
 mv_security_schema();$r=q('SELECT status,status_until,status_reason_code,status_ref,status_features FROM users WHERE id=?',[$uid])->fetch();
 if(!$r)err('Please log in',401);
 $status=$r['status'];if(!in_array($status,['active','restricted','suspended','banned','deactivated','pending_delete'],true))throw new RuntimeException('Unknown account status');
 $until=$r['status_until']===null?null:(int)$r['status_until'];
 if(in_array($status,['restricted','suspended'],true)&&$until!==null&&$until<=time())$status='active';
 return ['status'=>$status,'until'=>$status==='active'?null:$until,'reason_code'=>$status==='active'?'':$r['status_reason_code'],'ref'=>$status==='active'?null:$r['status_ref'],'features'=>$status==='restricted'?array_values(array_intersect(['post','comment','message','follow','call'],explode(',',$r['status_features']))):[]];
}
function mv_account_full_block($status){return in_array($status,['suspended','banned','deactivated','pending_delete'],true);}
function mv_account_action_feature($a){
 if(in_array($a,['follow','freq_ok','p_cf','s_cf_set'],true))return 'follow';
 if(in_array($a,['call_end','gc_leave','call_poll','gc_poll'],true))return null; // allow cleanup and read-only state checks for restricted accounts
 if(str_starts_with($a,'call_')||str_starts_with($a,'gc_')||$a==='ice')return 'call';
 if(in_array($a,['send','forward','upload','voice_upload','typing','chat_accept','g_send','g_upload','g_create','g_invite','g_join','g_accept','schedule_create','schedule_edit','p_share'],true))return 'message';
 if(in_array($a,['p_cmt_add','p_cmt_edit','p_voice_add'],true))return 'comment';
 if(in_array($a,['p_create','p_edit','p_restore','p_quote_create','p_collab_invite','p_collab_accept','p_up','p_chunk_start','p_chunk_put','p_chunk_finish','p_reel_render','p_reel_import','p_reel_transcribe','p_reel_caption_burn','p_story','s_post','s_upload_init','s_upload_chunk','s_highlight_save','s_highlight_cover','s_archive_set','p_pin'],true))return 'post';
 return null;
}
function mv_account_feature_allowed($state,$feature){
 return !mv_account_full_block($state['status'])&&($state['status']!=='restricted'||!in_array($feature,$state['features'],true));
}
function mv_account_guard($uid,$action){
 $state=mv_account_status($uid);$status=$state['status'];
 if(mv_account_full_block($status)&&!in_array($action,['me','account_status','system_notifs','system_notif_read','logout','p_reel_data_export','auth_sessions','auth_sessions_revoke_all'],true))err('Account access is limited. Review your account status.',403);
 $feature=mv_account_action_feature($action);
 if($status==='restricted'&&$feature&&in_array($feature,$state['features'],true))err(ucfirst($feature).' is restricted'.($state['until']?' until '.gmdate('Y-m-d H:i',$state['until']).' UTC':'').'. Review your account status.',403);
 return $state;
}
function mv_account_set_status($uid,$status,$until,$features,$reason,$operator){
 global $db;mv_auth_tokens_init();mv_security_schema();
 if(!in_array($status,['active','restricted','suspended','banned','deactivated','pending_delete'],true)||!is_int($uid)||$uid<1||!is_int($operator)||$operator<1||!is_string($reason)||!preg_match('/^[a-z0-9_]{2,40}$/D',$reason))err('Invalid status change');
 if($until!==null&&(!is_int($until)||$until<=time()||!in_array($status,['restricted','suspended'],true)))err('Invalid expiration');
 if(!is_array($features)||array_diff($features,['post','comment','message','follow','call'])||($status==='restricted'&&!$features)||($status!=='restricted'&&$features))err('Invalid feature restrictions');
 $features=array_values(array_unique($features));sort($features);$ref=bin2hex(random_bytes(16));
 $db->beginTransaction();
 try{
  if(!q('SELECT id FROM users WHERE id=? FOR UPDATE',[$uid])->fetchColumn())err('Account not found',404);
  q('UPDATE users SET status=?,status_until=?,status_reason_code=?,status_ref=?,status_features=? WHERE id=?',[$status,$until,$reason,$ref,implode(',',$features),$uid]);
  if(in_array($status,['suspended','banned','deactivated','pending_delete'],true))mv_auth_rotate_all($uid);
  mv_audit_append('operator',$operator,'account_status_change',$uid,['status'=>$status,'until'=>$until??0,'features'=>implode(',',$features),'reason_code'=>$reason,'ref'=>$ref]);
  $notice=['active'=>'act_lift','restricted'=>'act_rest','suspended'=>'act_susp','banned'=>'act_ban','deactivated'=>'act_lift','pending_delete'=>'act_lift'][$status];
  // State change and notification commit together. No raw reason in notification.
  mv_system_insert($uid,$notice,$ref);
  $db->commit();return mv_account_status($uid);
 }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
}

// F5: non-secret typed policy. Protected config remains the authority for roles and credentials.
function mv_config_specs(){
 $cap=defined('MV_AUTH_SMS_HOURLY_CAP')?max(1,min(1000,(int)MV_AUTH_SMS_HOURLY_CAP)):100;
 return [
 'otp_enabled'=>['flag',true,'Phone verification','Pause all OTP and verified account operations'],
 'signup_enabled'=>['flag',true,'New account registration','Pause signup without affecting existing login'],
 'reset_enabled'=>['flag',true,'Password recovery','Pause OTP password reset'],
 'attach_enabled'=>['flag',true,'Add verified phone','Pause new phone attachments'],
 'rename_enabled'=>['flag',true,'Username changes','Pause profile username changes'],
 'recovery_enabled'=>['flag',false,'Lost-phone recovery','Requires protected server opt-in and two independent reviewers'],
 'name_cache_enabled'=>['flag',true,'Username availability cache','Disable cached availability without disabling signup'],
 'otp_max_attempts'=>['int',5,'OTP attempts per request','Only stricter than the existing maximum',3,5],
 'otp_ttl_seconds'=>['int',300,'OTP validity (seconds)','Applies only to newly issued codes',120,300],
 'otp_global_hour'=>['int',$cap,'SMS attempts per hour','Global maximum',1,$cap],
 'otp_number_hour'=>['int',4,'SMS per number / hour','Abuse protection',1,4],
 'otp_number_day'=>['int',8,'SMS per number / day','Abuse protection',1,8],
 'otp_ip_hour'=>['int',12,'SMS per IP / hour','Abuse protection',1,12],
 'otp_ip_day'=>['int',30,'SMS per IP / day','Abuse protection',1,30],
 'otp_device_hour'=>['int',8,'SMS per device / hour','Abuse protection',1,8],
 'otp_device_day'=>['int',20,'SMS per device / day','Abuse protection',1,20],
 'otp_prefix_hour'=>['int',40,'SMS per prefix / hour','Abuse protection',1,40],
 'login_ip'=>['int',40,'Login per IP / 10 min','Browser and native',5,40],
 'login_name'=>['int',12,'Login per identifier / 10 min','Browser and native',3,12],
 'login_device'=>['int',30,'Login per browser / 10 min','Browser device limit',5,30],
 'login_global'=>['int',1000,'Login per minute','Browser global limit',20,1000],
 'login_pow_after'=>['int',3,'Browser challenge after failures','Proof of work',2,3],
 'login_lock_after'=>['int',8,'Browser lock after failures','Temporary device/identifier lock',5,8],
 'login_lock_seconds'=>['int',900,'Browser lock duration (seconds)','Minimum 15 minutes',900,3600],
 'reserved_extra'=>['names',[],'Additional reserved usernames','Built-in reserved terms cannot be removed']
 ];
}
function mv_config_valid($key,$value){
 $s=mv_config_specs()[$key]??null;if(!$s)return false;
 if($s[0]==='flag')return is_bool($value);
 if($s[0]==='int')return is_int($value)&&$value>=$s[4]&&$value<=$s[5];
 if(!is_array($value)||!array_is_list($value)||count($value)>100)return false;
 foreach($value as $v)if(!is_string($v)||!preg_match('/^[a-z0-9_.]{3,20}$/D',$v))return false;
 return count(array_unique($value))===count($value);
}
function mv_config_schema(){
 global $db;if($db->inTransaction())throw new LogicException('Initialize configuration outside transaction');
 q('CREATE TABLE IF NOT EXISTS app_config(config_key VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,config_value JSON NOT NULL,revision BIGINT UNSIGNED NOT NULL DEFAULT 0,updated_by BIGINT UNSIGNED NULL,updated_at BIGINT UNSIGNED NULL) ENGINE=InnoDB');
}
function mv_config_snapshot($fresh=false){
 global $mvConfigSnapshot;
 if(!$fresh&&is_array($mvConfigSnapshot??null))return $mvConfigSnapshot;
 $rows=[];try{$rows=q('SELECT config_key,config_value,revision FROM app_config')->fetchAll();}catch(PDOException $e){if($e->getCode()!=='42S02')throw $e;}
 $out=[];foreach(mv_config_specs() as $k=>$s)$out[$k]=['value'=>$s[1],'revision'=>'0'];
 foreach($rows as $r){$k=$r['config_key'];if(!isset($out[$k]))continue;$v=json_decode($r['config_value'],true,512,JSON_THROW_ON_ERROR);
  // A lowered protected SMS ceiling overrides an older persisted value.
  if($k==='otp_global_hour'&&is_int($v)&&$v>0)$v=min($v,mv_config_specs()[$k][5]);
  if(!mv_config_valid($k,$v))throw new RuntimeException('Invalid stored authentication policy');
  $out[$k]=['value'=>$v,'revision'=>(string)$r['revision']];
 }
 return $mvConfigSnapshot=$out;
}
function mv_config($key){return mv_config_snapshot()[$key]['value'];}
function mv_config_admin($uid){
 if(!$uid||!defined('MV_AUTH_CONFIG_ADMIN_IDS')||!is_array(MV_AUTH_CONFIG_ADMIN_IDS))return false;
 foreach(MV_AUTH_CONFIG_ADMIN_IDS as $id)if(is_int($id)&&$id>0&&$id===(int)$uid)return true;
 return false;
}
function mv_config_require_admin($uid){
 if(!mv_config_admin($uid)||mv_account_status($uid)['status']!=='active')err('Not found',404);
}
function mv_config_list($uid){
 mv_config_require_admin($uid);$current=mv_config_snapshot(true);$items=[];
 foreach(mv_config_specs() as $key=>$s){$items[]=['key'=>$key,'kind'=>$s[0],'label'=>$s[2],'description'=>$s[3],'min'=>$s[4]??null,'max'=>$s[5]??null]+$current[$key];}
 return ['items'=>$items];
}
function mv_config_update($uid,$hash,$in){
 global $db,$mvConfigSnapshot;mv_config_require_admin($uid);
 if(!is_array($in)||count($in)!==4||array_diff(array_keys($in),['key','value','revision','password']))err('Invalid configuration request');
 $key=$in['key']??null;$value=$in['value']??null;$rev=$in['revision']??null;
 if(!is_string($key)||!mv_config_valid($key,$value)||!is_string($rev)||!preg_match('/^(?:0|[1-9][0-9]{0,18})$/D',$rev))err('Invalid configuration value');
 $password=mv_auth_password($in['password']??null);mv_auth_tokens_init();mv_config_schema();
 $nameLock=null;if(in_array($key,['reserved_extra','signup_enabled','rename_enabled','name_cache_enabled'],true)){mv_auth_cache_schema();$nameLock=mv_auth_name_lock();}
 try{
  $db->beginTransaction();
  $pass=q('SELECT pass FROM users WHERE id=? FOR UPDATE',[$uid])->fetchColumn();
  if(!is_string($pass)||!password_verify($password,$pass)||mv_auth_token_user($hash)!==(int)$uid)err('Password or session is invalid',403);
  mv_config_require_admin($uid);
  $default=mv_config_specs()[$key][1];
  q('INSERT IGNORE INTO app_config(config_key,config_value) VALUES(?,?)',[$key,json_encode($default,JSON_THROW_ON_ERROR)]);
  $row=q('SELECT config_value,revision FROM app_config WHERE config_key=? FOR UPDATE',[$key])->fetch();
  if((string)$row['revision']!==$rev)err('Setting changed. Reload before editing.',409);
  $old=json_decode($row['config_value'],true,512,JSON_THROW_ON_ERROR);
  if($old!==$value){
   q('UPDATE app_config SET config_value=?,revision=revision+1,updated_by=?,updated_at=UNIX_TIMESTAMP() WHERE config_key=?',[json_encode($value,JSON_THROW_ON_ERROR),$uid,$key]);
   mv_audit_append('user',$uid,'config_change',$uid,['reason_code'=>$key,'outcome'=>hash('sha256',json_encode($old,JSON_THROW_ON_ERROR)),'ref'=>hash('sha256',json_encode($value,JSON_THROW_ON_ERROR))]);
   if($nameLock!==null)mv_auth_cache_bump();
  }
  $db->commit();$mvConfigSnapshot=null;return mv_config_list($uid);
 }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}finally{if($nameLock!==null)mv_auth_name_unlock($nameLock);}
}
function mv_config_otp_purpose($purpose){if(!mv_config($purpose.'_enabled')||$purpose==='recovery'&&!mv_recovery_enabled())err('This service is temporarily unavailable. Please try again later.',503);}

// M1 lost-phone recovery. New-number possession is NOT evidence of account ownership.
// Off-platform independent evidence review is mandatory; no documents or raw evidence are stored here.
function mv_recovery_reviewers(){
 if(!defined('MV_AUTH_RECOVERY_REVIEWER_IDS')||!is_array(MV_AUTH_RECOVERY_REVIEWER_IDS))return [];
 return array_values(array_unique(array_filter(MV_AUTH_RECOVERY_REVIEWER_IDS,fn($v)=>is_int($v)&&$v>0)));
}
function mv_recovery_enabled(){
 return defined('MV_AUTH_RECOVERY_ENABLED')&&MV_AUTH_RECOVERY_ENABLED===true&&count(mv_recovery_reviewers())>=2&&mv_config('recovery_enabled')&&mv_auth_phone_enabled();
}
function mv_recovery_reviewer($uid){return in_array((int)$uid,mv_recovery_reviewers(),true);}
function mv_recovery_require_reviewer($uid){
 if(!mv_recovery_reviewer($uid)||mv_account_status($uid)['status']!=='active')err('Not found',404);
}
function mv_recovery_schema(){
 global $db;if($db->inTransaction())throw new LogicException('Initialize recovery schema outside transaction');
 q('CREATE TABLE IF NOT EXISTS mv_auth_recovery(id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,ticket_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,device_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,user_id BIGINT UNSIGNED NULL,old_phone_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,new_phone_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,sess_ver BIGINT UNSIGNED NULL,state VARCHAR(12) NOT NULL DEFAULT "pending",created BIGINT UNSIGNED NOT NULL,expires BIGINT UNSIGNED NOT NULL,approved_at BIGINT UNSIGNED NULL,first_reviewer BIGINT UNSIGNED NULL,second_reviewer BIGINT UNSIGNED NULL,first_ref CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,second_ref CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,KEY queue(state,created),KEY owner(user_id,state),KEY expiry(expires)) ENGINE=InnoDB');
}
function mv_recovery_init(){
 if(!mv_recovery_enabled())err('Account recovery is temporarily unavailable.',503);
 mv_auth_phone_require();mv_auth_tokens_init();mv_recovery_schema();
}
function mv_recovery_id($v){if(!is_string($v)||!preg_match('/^[a-f0-9]{32}$/D',$v))err('Recovery request unavailable',404);return $v;}
function mv_recovery_ticket($v){if(!is_string($v)||!preg_match('/^[a-f0-9]{64}$/D',$v))err('Recovery request unavailable',404);return hash('sha256',$v);}
function mv_recovery_target_valid($uid,$old,$version,$new){
 if(!$uid||mv_config_admin($uid)||mv_recovery_reviewer($uid)||(defined('POST_MODERATOR_IDS')&&is_array(POST_MODERATOR_IDS)&&in_array((int)$uid,array_map('intval',POST_MODERATOR_IDS),true))||mv_account_status($uid)['status']!=='active')return false;
 $u=q('SELECT u.sess_ver,p.phone_blind_idx FROM users u JOIN mv_auth_phone_accounts p ON p.user_id=u.id WHERE u.id=?',[$uid])->fetch();
 return $u&&$u['phone_blind_idx']===$old&&(string)$u['sess_ver']===(string)$version&&$old!==$new&&!q('SELECT 1 FROM mv_auth_phone_accounts WHERE phone_blind_idx=?',[$new])->fetchColumn();
}
function mv_recovery_create($in){
 global $db;mv_recovery_init();
 $username=$in['username']??null;if(!is_string($username)||!preg_match('/^[a-z0-9_.]{3,20}$/D',$username))err('Enter your username.');
 $phone=mv_auth_phone($in['phone']??null);$new=mv_auth_phone_index($phone);$device=mv_auth_device();
 rl('recovery-create-device:'.$device,3,86400);rl('recovery-create-ip:'.mv_auth_digest('ip',$_SERVER['REMOTE_ADDR']??''),10,86400);rl('recovery-create-phone:'.$new,3,86400);
 $id=bin2hex(random_bytes(16));$ticket=bin2hex(random_bytes(32));
 $db->beginTransaction();
 try{
  $grant=mv_auth_grant_lock($in['grant']??null,$phone,'recovery');
  $u=q('SELECT id,sess_ver FROM users WHERE username=? FOR UPDATE',[$username])->fetch();$uid=null;$old=null;$version=null;
  if($u){$candidate=(int)$u['id'];$prev=q('SELECT phone_blind_idx FROM mv_auth_phone_accounts WHERE user_id=?',[$candidate])->fetchColumn();
   if(is_string($prev)&&mv_recovery_target_valid($candidate,$prev,$u['sess_ver'],$new)&&!q("SELECT 1 FROM mv_auth_recovery WHERE user_id=? AND state IN('pending','approved') AND expires>UNIX_TIMESTAMP() LIMIT 1",[$candidate])->fetchColumn()){$uid=$candidate;$old=$prev;$version=$u['sess_ver'];}
  }
  q('INSERT INTO mv_auth_recovery(id,ticket_hash,device_hash,user_id,old_phone_hash,new_phone_hash,sess_ver,created,expires) VALUES(?,?,?,?,?,?,?,UNIX_TIMESTAMP(),UNIX_TIMESTAMP()+604800)',[$id,hash('sha256',$ticket),$device,$uid,$old,$new,$version]);
  q('UPDATE mv_auth_otp_requests SET consumed_at=UNIX_TIMESTAMP(),grant_hash=NULL WHERE id=?',[$grant['id']]);
  mv_audit_append('anonymous',0,'recovery_request',(int)$uid,['ref'=>$id]);
  if($uid)mv_system_insert($uid,'rec_upd',$id);
  $db->commit();
  if($uid&&function_exists('push_to')){try{push_to($uid);}catch(Throwable $e){error_log('Mayuric recovery notice push unavailable');}}
  // Unknown, privileged, already-linked and duplicate accounts get the same receipt.
  return ['request_id'=>$id,'ticket'=>$ticket,'state'=>'pending','expires_in'=>604800];
 }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
}
function mv_recovery_lookup($in,$lock=false){
 $id=mv_recovery_id($in['request_id']??null);$hash=mv_recovery_ticket($in['ticket']??null);
 $r=q('SELECT * FROM mv_auth_recovery WHERE id=? AND ticket_hash=? AND device_hash=?'.($lock?' FOR UPDATE':''),[$id,$hash,mv_auth_device()])->fetch();
 if(!$r)err('Recovery request unavailable',404);return $r;
}
function mv_recovery_status($in){
 mv_recovery_init();rl('recovery-status:'.mv_auth_device(),30,60);$r=mv_recovery_lookup($in);
 $state=$r['state'];if($state!=='completed'&&(int)$r['expires']<=time())$state='expired';
 return ['state'=>$state,'ready_at'=>$state==='approved'?(int)$r['approved_at']+86400:null,'expires_at'=>(int)$r['expires']];
}
function mv_recovery_queue($uid){
 mv_recovery_require_reviewer($uid);mv_recovery_schema();
 return ['items'=>q("SELECT r.id,u.username,r.state,r.created,r.expires,r.approved_at,(r.first_reviewer IS NOT NULL) first_reviewed,COALESCE(r.first_reviewer=?,0) reviewed_by_you FROM mv_auth_recovery r JOIN users u ON u.id=r.user_id WHERE r.state IN('pending','approved') AND r.expires>UNIX_TIMESTAMP() ORDER BY r.created,r.id LIMIT 50",[$uid])->fetchAll()];
}
function mv_recovery_lock_users($ids){
 global $db;if(!$db->inTransaction())throw new LogicException('Recovery locks require a transaction');
 $ids=array_values(array_unique(array_filter(array_map('intval',$ids),fn($v)=>$v>0)));sort($ids,SORT_NUMERIC);
 foreach($ids as $id)if(!q('SELECT id FROM users WHERE id=? FOR UPDATE',[$id])->fetchColumn())err('Recovery request unavailable',404);
}
function mv_recovery_decide($uid,$hash,$in){
 global $db;mv_recovery_require_reviewer($uid);mv_recovery_init();
 $id=mv_recovery_id($in['request_id']??null);$decision=$in['decision']??null;$ref=$in['evidence_ref']??null;
 if(!in_array($decision,['approve','reject'],true)||!is_string($ref)||!preg_match('/^[A-Za-z0-9_-]{8,64}$/D',$ref)||($in['independent_verified']??null)!==true)err('Independent review and a private evidence reference are required.');
 $password=mv_auth_password($in['password']??null);
 $hint=q('SELECT user_id,first_reviewer,second_reviewer FROM mv_auth_recovery WHERE id=?',[$id])->fetch();
 if(!$hint||!$hint['user_id'])err('Recovery request unavailable',404);
 $db->beginTransaction();
 try{
  mv_recovery_lock_users([$uid,$hint['user_id'],$hint['first_reviewer'],$hint['second_reviewer']]);
  $pass=q('SELECT pass FROM users WHERE id=? FOR UPDATE',[$uid])->fetchColumn();
  if(!is_string($pass)||!password_verify($password,$pass)||mv_auth_token_user($hash)!==(int)$uid)err('Password or session is invalid',403);
  mv_recovery_require_reviewer($uid);
  $r=q('SELECT * FROM mv_auth_recovery WHERE id=? FOR UPDATE',[$id])->fetch();if(!$r||!$r['user_id']||!in_array($r['state'],['pending','approved'],true)||(int)$r['expires']<=time())err('Recovery request unavailable',404);
  $target=(int)$r['user_id'];if($target===(int)$uid)err('Cannot review your own account',403);
  if((int)$hint['user_id']!==$target||(int)$hint['first_reviewer']!==(int)$r['first_reviewer']||(int)$hint['second_reviewer']!==(int)$r['second_reviewer'])err('Request changed. Reload before reviewing.',409);
  $evidence=mv_auth_digest('recovery-evidence',$ref);
  if($decision==='reject'){
   q("UPDATE mv_auth_recovery SET state='rejected',old_phone_hash=NULL,new_phone_hash=?,sess_ver=NULL,first_ref=NULL,second_ref=NULL WHERE id=?",[str_repeat('0',64),$id]);$result='rejected';
  }else{
   if($r['state']!=='pending'||!mv_recovery_target_valid($target,$r['old_phone_hash'],$r['sess_ver'],$r['new_phone_hash']))err('Request no longer eligible',409);
   if(!$r['first_reviewer']){q('UPDATE mv_auth_recovery SET first_reviewer=?,first_ref=? WHERE id=?',[$uid,$evidence,$id]);$result='first_review';}
   else{
    if((int)$r['first_reviewer']===(int)$uid||hash_equals($r['first_ref'],$evidence)||!mv_recovery_reviewer($r['first_reviewer'])||mv_account_status($r['first_reviewer'])['status']!=='active')err('A different active reviewer and independent evidence reference are required.',409);
    q("UPDATE mv_auth_recovery SET state='approved',second_reviewer=?,second_ref=?,approved_at=UNIX_TIMESTAMP(),expires=UNIX_TIMESTAMP()+172800 WHERE id=?",[$uid,$evidence,$id]);$result='approved';
   }
  }
  mv_audit_append('user',$uid,'recovery_review',$target,['ref'=>$id,'decision'=>$result,'outcome'=>$evidence]);
  if($result!=='first_review')mv_system_insert($target,'rec_upd',$id);
  $db->commit();return ['state'=>$result];
 }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
}
function mv_recovery_pending($uid){
 try{return ['items'=>q("SELECT id,state,created,expires,approved_at FROM mv_auth_recovery WHERE user_id=? AND state IN('pending','approved') AND expires>UNIX_TIMESTAMP() ORDER BY created DESC LIMIT 20",[$uid])->fetchAll()];}
 catch(PDOException $e){if($e->getCode()==='42S02')return ['items'=>[]];throw $e;}
}
function mv_recovery_cancel($uid,$hash,$in){
 global $db;mv_auth_tokens_init();mv_recovery_schema();
 $password=mv_auth_password($in['password']??null);$id=mv_recovery_id($in['request_id']??null);
 $db->beginTransaction();
 try{
  $pass=q('SELECT pass FROM users WHERE id=? FOR UPDATE',[$uid])->fetchColumn();
  if(!$pass||!password_verify($password,$pass)||mv_auth_token_user($hash)!==(int)$uid)err('Password or session is invalid',403);
  if(!q("UPDATE mv_auth_recovery SET state='rejected',old_phone_hash=NULL,new_phone_hash=?,sess_ver=NULL,first_ref=NULL,second_ref=NULL WHERE id=? AND user_id=? AND state IN('pending','approved')",[str_repeat('0',64),$id,$uid])->rowCount())err('Recovery request unavailable',404);
  mv_audit_append('user',$uid,'recovery_cancel',$uid,['ref'=>$id]);mv_system_insert($uid,'rec_upd',$id);$db->commit();return ['ok'=>true];
 }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
}
function mv_recovery_redeem($in){
 global $db;mv_recovery_init();rl('recovery-redeem:'.mv_auth_device(),6,600);
 $phone=mv_auth_phone($in['phone']??null);$new=mv_auth_phone_index($phone);
 $hint=mv_recovery_lookup($in);if($hint['state']!=='approved'||!$hint['user_id']||(int)$hint['expires']<=time()||(int)$hint['approved_at']+86400>time()||$hint['new_phone_hash']!==$new)err('Recovery is not ready or has expired.',403);
 $db->beginTransaction();
 try{
  $grant=mv_auth_grant_lock($in['grant']??null,$phone,'recovery');
  mv_recovery_lock_users([$hint['user_id'],$hint['first_reviewer'],$hint['second_reviewer']]);
  $r=mv_recovery_lookup($in,true);$uid=(int)$r['user_id'];
  if($uid!==(int)$hint['user_id']||(int)$r['first_reviewer']!==(int)$hint['first_reviewer']||(int)$r['second_reviewer']!==(int)$hint['second_reviewer'])err('Recovery is no longer approved.',403);
  if($r['state']!=='approved'||!$uid||(int)$r['expires']<=time()||(int)$r['approved_at']+86400>time()||$r['new_phone_hash']!==$new)err('Recovery is not ready or has expired.',403);
  if(!$r['first_reviewer']||!$r['second_reviewer']||$r['first_reviewer']===$r['second_reviewer']||!mv_recovery_reviewer($r['first_reviewer'])||!mv_recovery_reviewer($r['second_reviewer'])||mv_account_status($r['first_reviewer'])['status']!=='active'||mv_account_status($r['second_reviewer'])['status']!=='active')err('Recovery is no longer approved.',403);
  if((int)$grant['created']<(int)$r['approved_at']+86400)err('Request a fresh verification code after the security hold.',403);
  $u=q('SELECT username,pass FROM users WHERE id=? FOR UPDATE',[$uid])->fetch();
  if(!$u||!mv_recovery_target_valid($uid,$r['old_phone_hash'],$r['sess_ver'],$new))err('Recovery is no longer eligible.',403);
  $pw=mv_auth_new_password($in['password']??null,$u['username'],$phone);if(password_verify($pw,$u['pass']))err('Choose a different password.');
  q('UPDATE users SET pass=? WHERE id=?',[password_hash($pw,PASSWORD_DEFAULT),$uid]);
  q('UPDATE mv_auth_phone_accounts SET phone_blind_idx=?,phone_box=?,verified_at=UNIX_TIMESTAMP() WHERE user_id=?',[$new,mv_auth_phone_box($phone),$uid]);
  mv_auth_rotate_all($uid);
  try{q('DELETE FROM mv_chat_grants WHERE user_id=?',[$uid]);}catch(PDOException $e){if($e->getCode()!=='42S02')throw $e;}
  q('UPDATE mv_auth_otp_requests SET consumed_at=UNIX_TIMESTAMP(),grant_hash=NULL WHERE phone_blind_idx IN (?,?) AND consumed_at IS NULL',[$r['old_phone_hash'],$new]);
  q("UPDATE mv_auth_recovery SET state='completed',old_phone_hash=NULL,new_phone_hash=?,sess_ver=NULL,first_ref=NULL,second_ref=NULL WHERE id=?",[str_repeat('0',64),$r['id']]);
  q("UPDATE mv_auth_recovery SET state='rejected',old_phone_hash=NULL,new_phone_hash=?,sess_ver=NULL,first_ref=NULL,second_ref=NULL WHERE user_id=? AND id<>? AND state IN('pending','approved')",[str_repeat('0',64),$uid,$r['id']]);
  mv_audit_append('user',$uid,'recovery_complete',$uid,['ref'=>$r['id']]);mv_system_insert($uid,'pw_chg');mv_system_insert($uid,'rec_upd',$r['id']);
  $db->commit();
  // No automatic login, no disclosure of the old phone, and no plaintext recovery grant.
  return ['ok'=>true];
 }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
}

// Retain expired recovery receipts for a bounded appeal window; audit chain is separate.
// Each fixed SQL predicate is also used for the apply path, with a fresh evaluation.
function mv_auth_retention($limit=500,$apply=false){
 if(!is_int($limit)||$limit<1||$limit>1000)throw new InvalidArgumentException('Invalid retention batch');
 $rules=[
 'mv_auth_recovery'=>"expires<UNIX_TIMESTAMP()-2592000 OR (user_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM users u WHERE u.id=mv_auth_recovery.user_id))",
 'mv_auth_otp_requests'=>"created<UNIX_TIMESTAMP()-86400 AND COALESCE(grant_expires,0)<UNIX_TIMESTAMP() AND expires<UNIX_TIMESTAMP()",
 'mv_auth_sessions'=>"NOT EXISTS(SELECT 1 FROM tokens t WHERE t.h=mv_auth_sessions.token_hash AND t.user_id=mv_auth_sessions.user_id AND t.exp>UNIX_TIMESTAMP())",
 'mv_auth_phone_accounts'=>"NOT EXISTS(SELECT 1 FROM users u WHERE u.id=mv_auth_phone_accounts.user_id)",
 'mv_auth_consents'=>"NOT EXISTS(SELECT 1 FROM users u WHERE u.id=mv_auth_consents.user_id)",
 'mv_auth_login_failures'=>"updated<UNIX_TIMESTAMP()-86400 AND locked_until<UNIX_TIMESTAMP()"
 ];
 $scrubWhere="(state IN('completed','rejected') OR expires<=UNIX_TIMESTAMP()) AND (old_phone_hash IS NOT NULL OR new_phone_hash<>? OR sess_ver IS NOT NULL OR first_ref IS NOT NULL OR second_ref IS NOT NULL)";
 $zero=str_repeat('0',64);$out=[];
 try{$out['recovery_scrubbed']=$apply?q('UPDATE mv_auth_recovery SET old_phone_hash=NULL,new_phone_hash=?,sess_ver=NULL,first_ref=NULL,second_ref=NULL WHERE '.$scrubWhere.' LIMIT '.$limit,[$zero,$zero])->rowCount():(int)q('SELECT COUNT(*) FROM (SELECT 1 FROM mv_auth_recovery WHERE '.$scrubWhere.' LIMIT '.$limit.') eligible',[$zero])->fetchColumn();}
 catch(PDOException $e){if($e->getCode()!=='42S02')throw $e;$out['recovery_scrubbed']=0;}
 foreach($rules as $table=>$where){
  try{$out[$table]=$apply?q('DELETE FROM '.$table.' WHERE '.$where.' LIMIT '.$limit)->rowCount():(int)q('SELECT COUNT(*) FROM (SELECT 1 FROM '.$table.' WHERE '.$where.' LIMIT '.$limit.') eligible')->fetchColumn();}
  catch(PDOException $e){if($e->getCode()!=='42S02')throw $e;$out[$table]=0;}
 }
 return ['mode'=>$apply?'apply':'dry-run','limit_per_table'=>$limit,'counts'=>$out];
}

function mv_auth_cache_invalidate($apply=false){
 global $db;
 $before=mv_auth_cache_epoch();if(!$apply)return ['mode'=>'dry-run','epoch'=>$before];
 mv_auth_cache_schema();$lock=mv_auth_name_lock();
 try{$db->beginTransaction();$before=mv_auth_cache_epoch();mv_auth_cache_bump();$db->commit();return ['mode'=>'apply','previous_epoch'=>$before,'epoch'=>mv_auth_cache_epoch()];}
 catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}finally{mv_auth_name_unlock($lock);}
}

