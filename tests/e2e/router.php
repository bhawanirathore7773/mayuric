<?php
// Loopback test server only, not a production router or replacement for .htaccess.
if(PHP_SAPI!=='cli-server'||getenv('MV_E2E_CONFIRM')!=='DISPOSABLE_CI'||getenv('CI')!=='true'){http_response_code(404);exit;}
$path=rawurldecode(parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH));
if(preg_match('~(?:^|/)(?:\.|config\.php|tests|tools)(?:/|$)|\.sql$|^/uploads/(?:chat|posts)(?:/|$)~i',$path)){http_response_code(404);exit;}
if(preg_match('~^/uploads/stories/([a-f0-9]{32}\.(?:jpg|mp4|mov|webm|m4v)|a[a-f0-9]{24}\.(?:mp3|m4a|aac|ogg|wav))$~D',$path,$m)){$_GET=['a'=>'s_media','f'=>$m[1]];require $_SERVER['DOCUMENT_ROOT'].'/api.php';return true;}
if(strpos($path,'/uploads/stories/')===0){http_response_code(404);exit;}

// Deterministic, server-side fault injection for the disposable browser tests only.
// Never shipped: the release inventory excludes tests/, and the guard above
// requires the loopback CI server and explicit disposable database confirmation.
if($path==='/api.php'&&in_array($_GET['a']??'',['p_reels','p_reel_watch_start','p_reel_watch','p_react'],true)){
 $dir=getenv('RUNNER_TEMP');$file=$dir?$dir.'/mayuric-reel-network.json':null;
 if($file&&is_file($file)){
  $fp=fopen($file,'r+');if($fp&&flock($fp,LOCK_EX)){
   $throttle=false;$reject=false;
   try{
    $state=json_decode(stream_get_contents($fp)?:'{}',true,512,JSON_THROW_ON_ERROR);
    $owner=(int)($state['owner']??0);$action=$_GET['a'];
    if($owner>0&&(string)$owner===($_SERVER['HTTP_X_POSTS_ACCOUNT']??'')){
     if(($state['kind']??'')==='reject-reaction'&&$action==='p_react'&&$_SERVER['REQUEST_METHOD']==='POST'){$body=json_decode(file_get_contents('php://input'),true);if(($body['pk']??null)===$state['pk']&&empty($state['rejected'])){$state['rejected']=true;$reject=true;}}elseif(($state['kind']??'')==='stale'&&$action==='p_reels'&&preg_match('/^([a-f0-9]{32}):[0-9]{1,3}$/D',$_GET['cursor']??'',$m)){
      if(empty($state['agedCursor'])){
       $db=new PDO('mysql:host=127.0.0.1;port=3306;dbname=mayuric_e2e;charset=utf8mb4','root','ci_disposable_only',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);
       $s=$db->prepare('UPDATE mv_post_discovery SET created=UNIX_TIMESTAMP()-1801 WHERE token=? AND user_id=?');$s->execute([$m[1],$owner]);
       if($s->rowCount()===1)$state['agedCursor']=$_GET['cursor'];
      }elseif(explode(':',$state['agedCursor'])[0]!==$m[1]){$state['restarted']=true;}
     }elseif(($state['kind']??'')==='watch'&&$_SERVER['REQUEST_METHOD']==='POST'){
      $body=json_decode(file_get_contents('php://input'),true);$session=$body['session']??'';
      if(is_string($session)&&preg_match('/^[a-f0-9]{32}$/D',$session)){
       if($action==='p_reel_watch_start'&&($body['pk']??null)===$state['pk']&&empty($state['session'])){$state['session']=$session;$state['generation']=$body['generation']??null;}
       elseif($action==='p_reel_watch'&&($state['session']??null)===$session&&($body['generation']??null)===$state['generation']&&empty($state['blocked'])&&is_int($body['seq']??null)&&is_int($body['watch_ms']??null)){
        $state['blocked']=['session'=>$session,'seq'=>$body['seq'],'watch_ms'=>$body['watch_ms']];$throttle=true;
       }
      }
     }
     rewind($fp);ftruncate($fp,0);fwrite($fp,json_encode($state,JSON_THROW_ON_ERROR));fflush($fp);
    }
   }finally{flock($fp,LOCK_UN);fclose($fp);}
   if($reject){http_response_code(403);header('Content-Type: application/json');header('Cache-Control: no-store');echo '{"error":"Fixture reaction denied"}';return true;}
   if($throttle){http_response_code(429);header('Content-Type: application/json');header('Cache-Control: no-store');header('Retry-After: 1');echo '{"error":"Fixture throttle"}';return true;}
  }elseif($fp){fclose($fp);}
 }
}
return false;
