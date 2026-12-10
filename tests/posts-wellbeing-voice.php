<?php
// CLI-only staging; A and B must be disposable accounts, B follows A, D blocked by A.
// Optional MV_VOICE_SAMPLE points to a real recording (MP4/WebM/Ogg, <=1 MB).
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
$base=rtrim(getenv('MV_TEST_BASE')?:'','/');$cookies=[];
foreach(['A','B','D'] as $x)$cookies[$x]=getenv('MV_COOKIE_'.$x);
if(getenv('MV_STAGING_CONFIRM')!=='YES'||!preg_match('~^https://~',$base)||in_array(false,$cookies,true)||in_array('',$cookies,true))throw new RuntimeException('Set staging URL and disposable A/B/D cookies');
function req($who,$action,$data=null,$expected=200,$multipart=false,$extra=[],$raw=false){
 global $base,$cookies;$c=curl_init($base.'/api.php?a='.$action);$headers=array_merge(['X-Req: 1'],$extra);
 if($data!==null){curl_setopt($c,CURLOPT_POST,true);if(!$multipart)$headers[]='Content-Type: application/json';curl_setopt($c,CURLOPT_POSTFIELDS,$multipart?$data:json_encode($data));}
 curl_setopt_array($c,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_COOKIE=>$cookies[$who],CURLOPT_HTTPHEADER=>$headers,CURLOPT_TIMEOUT=>30]);$body=curl_exec($c);$status=curl_getinfo($c,CURLINFO_HTTP_CODE);curl_close($c);
 if($status!==$expected)throw new RuntimeException("$who $action expected $expected got $status");return $raw?$body:json_decode((string)$body,true);
}
function check($x,$label){if(!$x)throw new RuntimeException($label);echo "PASS $label\n";}
$original=[];foreach(['A','B'] as $who)$original[$who]=req($who,'p_wellbeing_get');$privacy=req('A','p_prefs_get');$pk=null;
$off=['memories'=>false,'prompts'=>false,'hide_counts'=>false,'reminder'=>0];
try{
 req('A','p_wellbeing_set',$off);req('B','p_wellbeing_set',$off);
 check(req('A','p_prompt')['prompt']===null,'prompts opt-in');check(req('A','p_memories')['items']===[],'memories opt-in');
 req('A','p_wellbeing_set',array_replace($off,['prompts'=>true,'memories'=>true,'reminder'=>30]));
 check(req('A','p_prompt')['prompt']['tag']==='MayuricDaily','daily prompt');
 check(req('B','p_prompt')['prompt']===null,'preferences owner isolation');
 req('A','p_wellbeing_set',array_replace($off,['reminder'=>17]),400);
 $data=['client_key'=>bin2hex(random_bytes(16)),'caption'=>'Voice test','media'=>[],'poll'=>[],'audience'=>0,'comments_mode'=>0,'hide_likes'=>false];
 $pk=req('A','p_create',$data)['pk'];
 req('B','p_wellbeing_set',array_replace($off,['hide_counts'=>true]));
 check(req('B','p_get&pk='.$pk)['like_c']===null,'viewer hide-count setting');
 check(req('B','p_react',['pk'=>$pk,'emoji'=>1])['like_c']===null,'reaction response honors hidden counts');
 req('A','p_prefs',['hidden_words'=>'','quiet'=>false,'voice_comments'=>false]);
 check(!req('B','p_cmt_list&pk='.$pk)['voice_allowed'],'voice disabled by author');
 req('A','p_voice_policy',['enabled'=>true]);
 check(req('B','p_cmt_list&pk='.$pk)['voice_allowed'],'author voice opt-in');
 req('A','p_prefs',['hidden_words'=>'test','quiet'=>false,'voice_comments'=>true]);
 check(!req('B','p_cmt_list&pk='.$pk)['voice_allowed'],'hidden words suspend voice');
 req('A','p_prefs',['hidden_words'=>'','quiet'=>false,'voice_comments'=>true]);
 $sample=getenv('MV_VOICE_SAMPLE');
 if($sample&&is_file($sample)){
   $form=['pk'=>$pk,'parent'=>'0','client_key'=>bin2hex(random_bytes(16)),'voice'=>new CURLFile($sample)];
   req('D','p_voice_add',$form,404,true);req('B','p_voice_add',$form,200,true);req('B','p_voice_add',$form,200,true);
   $rows=array_values(array_filter(req('A','p_cmt_list&pk='.$pk)['items'],fn($x)=>$x['voice']));check(count($rows)===1,'voice comment idempotency');$cid=$rows[0]['id'];
   check(strlen(req('A','p_voice_media&pk='.$pk.'&comment='.$cid,null,206,false,['Range: bytes=0-9'],true))===10,'authorized voice range');
   req('D','p_voice_media&pk='.$pk.'&comment='.$cid,null,404);
   req('A','p_voice_policy',['enabled'=>false]);req('B','p_voice_media&pk='.$pk.'&comment='.$cid,null,404);
   req('A','p_voice_policy',['enabled'=>true]);req('B','p_cmt_edit',['pk'=>$pk,'comment'=>$cid,'body'=>'replace'],403);
   req('A','p_cmt_del',['pk'=>$pk,'comment'=>$cid]);req('B','p_voice_media&pk='.$pk.'&comment='.$cid,null,404);
 }else echo "SKIP actual voice fixture (set MV_VOICE_SAMPLE)\n";
}finally{
 foreach($original as $who=>$v)try{req($who,'p_wellbeing_set',$v);}catch(Throwable $e){fwrite(STDERR,$e->getMessage()."\n");}
 try{req('A','p_prefs',['hidden_words'=>$privacy['hidden_words'],'quiet'=>(bool)$privacy['quiet'],'voice_comments'=>$original['A']['voice_comments']]);if($pk){req('A','p_del',['pk'=>$pk]);req('A','p_purge',['pk'=>$pk]);}}catch(Throwable $e){fwrite(STDERR,'Cleanup: '.$e->getMessage()."\n");}
}
