<?php
// Disposable loopback API routing fixture ONLY. Simulates the HTTPS server
// indicator; this is not a TLS transport test or a production router.
if(PHP_SAPI!=='cli-server'||getenv('CI')!=='true'||getenv('MV_NATIVE_HTTP')!=='DISPOSABLE_CI'||($_SERVER['REMOTE_ADDR']??'')!=='127.0.0.1'){http_response_code(404);exit;}
if(parse_url($_SERVER['REQUEST_URI'],PHP_URL_PATH)!=='/api.php'){http_response_code(404);exit;}
if(($_SERVER['HTTP_X_TEST_HTTPS']??'')==='1')$_SERVER['HTTPS']='on';
require $_SERVER['DOCUMENT_ROOT'].'/api.php';
