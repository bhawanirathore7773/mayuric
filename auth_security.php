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
 $ready=true;
}
function mv_auth_token_user($hash){
 if(!is_string($hash)||!preg_match('/^[a-f0-9]{64}$/D',$hash))return 0;
 mv_auth_tokens_init();return (int)q('SELECT t.user_id FROM tokens t JOIN users u ON u.id=t.user_id WHERE t.h=? AND t.exp>UNIX_TIMESTAMP()',[$hash])->fetchColumn();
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
function mv_auth_issue($uid){
 $token=bin2hex(random_bytes(32));q('INSERT INTO tokens(h,user_id,exp) VALUES(?,?,UNIX_TIMESTAMP()+7776000)',[hash('sha256',$token),$uid]);return $token;
}
function mv_auth_revoke_device($uid,$sessionHash,$cookie){
 $hash=mv_auth_token_hash($cookie);
 foreach(array_unique(array_filter([$sessionHash,$hash],fn($v)=>is_string($v)&&preg_match('/^[a-f0-9]{64}$/D',$v))) as $h){
   if($uid)q('DELETE FROM tokens WHERE h=? AND user_id=?',[$h,$uid]);else q('DELETE FROM tokens WHERE h=?',[$h]);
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
   $pass=q('SELECT pass FROM users WHERE id=? FOR UPDATE',[$uid])->fetchColumn();
   if(!is_string($pass)||!password_verify($old,$pass))err('Current password is wrong');
   if(mv_auth_token_user($deviceHash)!==(int)$uid)err('Please log in',401);
   q('UPDATE users SET pass=? WHERE id=?',[password_hash($new,PASSWORD_DEFAULT),$uid]);
   q('DELETE FROM tokens WHERE user_id=?',[$uid]);$token=mv_auth_issue($uid);$db->commit();return $token;
 }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
}

// M1: shared login and username policy. Never create accounts from authentication.
const MV_AUTH_DUMMY_HASH='$2y$12$zwC38BkVjPjqIrMvyA4uMOhqFnKIR.gNCiaH3EOPSjsydavYzuBEa';
function mv_auth_verify_login($row,$pw){
 $start=hrtime(true);
 $valid=password_verify($pw,is_array($row)&&is_string($row['pass']??null)?$row['pass']:MV_AUTH_DUMMY_HASH);
 if(!$row||!$valid){$elapsed=(hrtime(true)-$start)/1000;usleep((int)max(0,300000-$elapsed));err('Incorrect username or password.',401);}
}
function mv_auth_reserved(){
 return ['admin','administrator','mayuric','support','help','security','official','verified','moderator','staff','team','root','system','null','undefined','api','www','login','signup','settings','instagram','whatsapp','facebook','meta'];
}
function mv_auth_confusable($s){return str_replace(['rn','l','1','0','_','.'],['m','i','i','o','',''],$s);}
function mv_auth_username_rule($name){
 if(!is_string($name)||!preg_match('/^[a-z0-9_.]{3,20}$/D',$name))return 'Use 3–20 letters, numbers, underscores or periods.';
 if(preg_match('/^[_.]|[_.]$|[_.]{2}/D',$name))return 'Separators cannot be first, last or consecutive.';
 if(ctype_digit($name))return 'Username must contain at least one letter.';
 $norm=mv_auth_confusable($name);foreach(mv_auth_reserved() as $r)if($norm===mv_auth_confusable($r))return 'This username is reserved.';
 if(preg_match('/(?:fuck|shit|bitch|cunt)/i',$name))return 'Choose a different username.';
 return null;
}
function mv_auth_username_check($name,$suggest=true){
 $reason=mv_auth_username_rule($name);if($reason!==null)return ['ok'=>true,'available'=>false,'reason'=>$reason,'suggestions'=>[]];
 $taken=(bool)q('SELECT 1 FROM users WHERE username=? LIMIT 1',[$name])->fetchColumn();
 if(!$taken)return ['ok'=>true,'available'=>true,'suggestions'=>[]];
 $choices=[];if($suggest){$base=rtrim(substr($name,0,15),'_.');foreach(['.k','_01','_02','.me','_007'] as $suffix){$s=$base.$suffix;if($s!==$name&&mv_auth_username_rule($s)===null)$choices[]=$s;}
 if($choices){$used=q('SELECT username FROM users WHERE username IN ('.implode(',',array_fill(0,count($choices),'?')).')',$choices)->fetchAll(PDO::FETCH_COLUMN);$choices=array_slice(array_values(array_diff($choices,$used)),0,3);}}
 return ['ok'=>true,'available'=>false,'reason'=>'This username is already taken.','suggestions'=>$choices];
}
function mv_auth_device(){
 $value=$_COOKIE['mv_auth_device']??null;
 if(!is_string($value)||!preg_match('/^[a-f0-9]{64}$/D',$value)){$value=bin2hex(random_bytes(32));mv_auth_cookie('mv_auth_device',$value,time()+31536000,true);}
 return hash('sha256',$value);
}
