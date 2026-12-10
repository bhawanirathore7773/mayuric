<?php
// CLI-only tests. Use two disposable accounts without existing cloud drafts.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
$base=rtrim(getenv('MV_TEST_BASE')?:'','/');
$cookies=['A'=>getenv('MV_COOKIE_A'),'B'=>getenv('MV_COOKIE_B')];
if(getenv('MV_STAGING_CONFIRM')!=='YES'||!preg_match('~^https://~',$base)||!$cookies['A']||!$cookies['B'])throw new RuntimeException('Set staging base and A/B cookies');
function call_test($who,$action,$data=null,$status=200,$multipart=false){
 global $base,$cookies;$ch=curl_init($base.'/api.php?a='.$action);$headers=['X-Req: 1'];
 if($data!==null){curl_setopt($ch,CURLOPT_POST,true);if(!$multipart)$headers[]='Content-Type: application/json';curl_setopt($ch,CURLOPT_POSTFIELDS,$multipart?$data:json_encode($data));}
 curl_setopt_array($ch,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_COOKIE=>$cookies[$who],CURLOPT_HTTPHEADER=>$headers,CURLOPT_TIMEOUT=>90]);$body=curl_exec($ch);$code=curl_getinfo($ch,CURLINFO_HTTP_CODE);curl_close($ch);
 if($code!==$status)throw new RuntimeException("$who $action expected $status, got $code");
 return json_decode((string)$body,true);
}
function pass($v,$label){if(!$v)throw new RuntimeException($label);echo "PASS $label\n";}
$cfg=call_test('A','p_config');pass($cfg['enabled'],'module enabled');
$chunk=(int)$cfg['chunk_bytes'];if($chunk<65536)throw new RuntimeException('Host does not support resumable upload');
if(call_test('A','p_draft_get')['draft']!==null||call_test('B','p_draft_get')['draft']!==null)throw new RuntimeException('Use disposable accounts without cloud drafts');
$token=bin2hex(random_bytes(16));$revision=null;$file=tempnam(sys_get_temp_dir(),'mv-chunk-');$post=null;
try{
 $total=$chunk+31;
 pass(call_test('A','p_chunk_start',['token'=>$token,'total'=>$total])['received']===0,'session created');
 call_test('B','p_chunk_status&token='.$token,null,404);
 call_test('B','p_chunk_start',['token'=>$token,'total'=>$total],404);
 file_put_contents($file,str_repeat('x',$chunk));
 $form=['token'=>$token,'offset'=>'0','chunk'=>new CURLFile($file,'application/octet-stream','chunk.bin')];
 call_test('B','p_chunk_put',$form,404,true);
 pass(call_test('A','p_chunk_put',$form,200,true)['received']===$chunk,'first chunk persisted');
 pass(call_test('A','p_chunk_put',$form,200,true)['received']===$chunk,'duplicate chunk idempotent');
 file_put_contents($file,str_repeat('y',$chunk));call_test('A','p_chunk_put',$form,409,true);
 pass(call_test('A','p_chunk_start',['token'=>$token,'total'=>$total])['received']===$chunk,'resume offset after reconnect');
 file_put_contents($file,str_repeat('z',31));$form['offset']=(string)$chunk;
 pass(call_test('A','p_chunk_put',$form,200,true)['received']===$total,'final chunk persisted');
 call_test('A','p_chunk_finish',['token'=>$token],413,true);
 call_test('B','p_chunk_cancel',['token'=>$token]);
 pass(call_test('A','p_chunk_status&token='.$token)['received']===$total,'other account cannot cancel');
 call_test('A','p_chunk_cancel',['token'=>$token]);call_test('A','p_chunk_status&token='.$token,null,404);
 $key=bin2hex(random_bytes(16));$payload=['caption'=>'Cloud draft परीक्षण','media'=>[],'poll'=>[],'audience'=>1];
 $r=call_test('A','p_draft_save',['revision'=>null,'client_key'=>$key,'data'=>$payload]);$revision=$r['revision'];
 pass(call_test('B','p_draft_get')['draft']===null,'cloud draft owner isolation');
 $draft=call_test('A','p_draft_get')['draft'];pass($draft['data']['caption']===$payload['caption'],'Unicode draft restoration');
 call_test('B','p_draft_del',['revision'=>$revision],409);
 call_test('A','p_draft_save',['revision'=>null,'client_key'=>$key,'data'=>$payload],409);
 $r=call_test('A','p_draft_save',['revision'=>$revision,'client_key'=>$key,'data'=>array_replace($payload,['caption'=>'Updated draft'])]);$revision=$r['revision'];
 call_test('A','p_draft_save',['revision'=>$draft['revision'],'client_key'=>$key,'data'=>$payload],409);
 $post=call_test('A','p_create',$payload+['client_key'=>$key])['pk'];
 pass(call_test('A','p_draft_get')['draft']===null,'successful publication removes matching cloud draft');$revision=null;
 call_test('B','p_draft_media&token='.$token,null,404);
 echo "Cloud and resumable protocol tests complete. Run actual MP4/poster round-trip separately.\n";
}finally{
 try{call_test('A','p_chunk_cancel',['token'=>$token]);if($revision)call_test('A','p_draft_del',['revision'=>$revision]);if($post){call_test('A','p_del',['pk'=>$post]);call_test('A','p_purge',['pk'=>$post]);}}catch(Throwable $e){fwrite(STDERR,'Cleanup failed: '.$e->getMessage()."\n");}
 if(is_file($file))unlink($file);
}
