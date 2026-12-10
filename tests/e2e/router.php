<?php
// Loopback test server only, not a production router or replacement for .htaccess.
if(PHP_SAPI!=='cli-server'||getenv('MV_E2E_CONFIRM')!=='DISPOSABLE_CI'||getenv('CI')!=='true'){http_response_code(404);exit;}
$path=rawurldecode(parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH));
if(preg_match('~(?:^|/)(?:\.|config\.php|tests|tools)(?:/|$)|\.sql$|^/uploads/(?:chat|posts)(?:/|$)~i',$path)){http_response_code(404);exit;}
if(preg_match('~^/uploads/stories/([a-f0-9]{32}\.(?:jpg|mp4|mov|webm|m4v)|a[a-f0-9]{24}\.(?:mp3|m4a|aac|ogg|wav))$~D',$path,$m)){$_GET=['a'=>'s_media','f'=>$m[1]];require $_SERVER['DOCUMENT_ROOT'].'/api.php';return true;}
if(strpos($path,'/uploads/stories/')===0){http_response_code(404);exit;}
return false;
