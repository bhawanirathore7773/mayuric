<?php
// CLI-only staging smoke; use disposable accounts and a copied database.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
$base=rtrim(getenv('MV_TEST_BASE')?:'','/');$cookies=[];foreach(['A','B','C','D'] as $x)$cookies[$x]=getenv('MV_COOKIE_'.$x);
if(getenv('MV_STAGING_CONFIRM')!=='YES'||!preg_match('~^https://~',$base)||in_array(false,$cookies,true)||in_array('',$cookies,true))throw new RuntimeException('Set MV_STAGING_CONFIRM=YES, MV_TEST_BASE and MV_COOKIE_A/B/C/D. Use test accounts: B follows A, C does not, D blocked by A.');
function req($who,$action,$data=null,$expected=200,$extra=[],$sendHeader=true){global $base,$cookies;$c=curl_init($base.'/api.php?a='.$action);$headers=array_merge($sendHeader?['X-Req: 1']:[],$extra);if($data!==null){$headers[]='Content-Type: application/json';curl_setopt($c,CURLOPT_POST,true);curl_setopt($c,CURLOPT_POSTFIELDS,json_encode($data));}curl_setopt_array($c,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_COOKIE=>$cookies[$who],CURLOPT_HTTPHEADER=>$headers,CURLOPT_TIMEOUT=>20]);$body=curl_exec($c);$status=curl_getinfo($c,CURLINFO_HTTP_CODE);curl_close($c);if($status!==$expected)throw new RuntimeException("$who $action expected $expected, got $status");$r=json_decode((string)$body,true);return $r;}
function check($v,$name){if(!$v)throw new RuntimeException($name);echo "PASS $name\n";}
function payload($pk,$aud){return ['pk'=>$pk,'caption'=>'Mayuric staging smoke #परीक्षा','audience'=>$aud,'comments_mode'=>0,'hide_likes'=>true,'sensitive'=>false,'place'=>'','vibe'=>''];}
$pk=null;$collection=null;$storyId=null;$quotePk=null;$scheduledPk=null;
try{
 check(req('A','p_config')['enabled'],'feature enabled');
 req('A','p_prefs',[],403,[],false);
 req('A','p_prefs',[],403,['X-Req: 0'],false);
 req('A','p_prefs',[],403,['Sec-Fetch-Site: cross-site']);
 req('A','p_config',null,403,['Sec-Fetch-Site: same-site']);
 req('A','p_config',[],405);
 $ownerId=(string)req('A','me')['me']['id'];$otherId=(string)req('B','me')['me']['id'];
 req('A','p_config',null,409,['X-Posts-Account: '.$otherId]);
 check(req('A','p_config',null,200,['X-Posts-Account: '.$ownerId])['enabled'],'HTTP CSRF, method and account guards');
 $data=payload('',0)+['client_key'=>bin2hex(random_bytes(16)),'media'=>[],'poll'=>['yes','no'],'poll_days'=>1];
 $pk=req('A','p_create',$data)['pk'];check(preg_match('/^[A-Za-z0-9]{11}$/D',$pk),'public token');
 check(req('A','p_create',$data)['pk']===$pk,'create retry idempotent');
 check(in_array($pk,array_column(req('B','p_feed')['items'],'pk'),true),'follower feed');
 check(!in_array($pk,array_column(req('C','p_feed')['items'],'pk'),true),'nonfollower feed exclusion');
 req('D','p_get&pk='.$pk,null,404);req('D','p_react',['pk'=>$pk,'emoji'=>1],404);
 req('C','p_get&pk='.$pk);
 $cUser=req('C','me')['me'];$aUser=req('A','me')['me'];check((int)$aUser['priv']===0&&(int)$cUser['priv']===0,'collaboration fixtures use public accounts');
 $cu=$cUser['username'];
 req('C','p_collab_accept',['pk'=>$pk],404);
 req('C','p_collab_invite',['pk'=>$pk,'username'=>$cu],404);
 req('A','p_collab_invite',['pk'=>$pk,'username'=>$cu]);
 req('A','p_collab_invite',['pk'=>$pk,'username'=>$cu]);
 check(req('C','p_get&pk='.$pk)['collab_state']===0,'pending collaboration visible only to invitee');
 check(req('B','p_get&pk='.$pk)['collab_state']===null,'pending collaboration private');
 check(!in_array($pk,array_column(req('C','p_user&u='.rawurlencode($cu))['items'],'pk'),true),'pending invite not on profile');
 req('C','p_collab_accept',['pk'=>$pk]);req('C','p_collab_accept',['pk'=>$pk]);
 check(in_array($cu,req('B','p_get&pk='.$pk)['collabs'],true),'accepted collaboration attribution');
 check(in_array($pk,array_column(req('C','p_user&u='.rawurlencode($cu))['items'],'pk'),true),'accepted collaboration profile');
 check(in_array($pk,array_column(req('C','p_feed')['items'],'pk'),true),'accepted collaborator own feed');
 req('A','p_edit',payload($pk,1));req('C','p_get&pk='.$pk,null,404);
 $inbox=req('C','p_collab_inbox')['items'];$inactive=array_values(array_filter($inbox,fn($x)=>$x['pk']===$pk));
 check(count($inactive)===1&&$inactive[0]['username']===null,'inactive collaboration redacts source');
 req('C','p_collab_leave',['pk'=>$pk]);req('C','p_collab_leave',['pk'=>$pk]);
 req('A','p_edit',payload($pk,0));check(!in_array($cu,req('B','p_get&pk='.$pk)['collabs'],true),'leave removes collaboration');
 $disc=req('C','p_discover_start',[]);$cursor=$disc['cursor'];
 req('B','p_for_you&cursor='.rawurlencode($cursor),null,404);
 $following=req('B','p_discover_start',[]);check(!in_array($pk,array_column(req('B','p_for_you&cursor='.rawurlencode($following['cursor']))['items'],'pk'),true),'following author excluded from For You');
 $quote=['source'=>$pk,'caption'=>'Test quote','audience'=>0,'client_key'=>bin2hex(random_bytes(16))];
 req('C','p_quote_create',$quote,404);
 req('A','p_edit',payload($pk,0)+['allow_remix'=>true]);
 $quotePk=req('C','p_quote_create',$quote)['pk'];check(req('C','p_quote_create',$quote)['pk']===$quotePk,'quote retry idempotent');
 check(req('C','p_get&pk='.$quotePk)['quote']['pk']===$pk,'quote reference authorized');
 req('C','p_quote_remove',['pk'=>$pk,'quote'=>$quotePk],404);
 req('A','p_edit',payload($pk,1));req('C','p_get&pk='.$pk,null,404);
 check(req('C','p_get&pk='.$quotePk)['quote']===null,'quote source privacy revoked');
 check(!in_array($pk,array_column(req('C','p_for_you&cursor='.rawurlencode($cursor))['items'],'pk'),true),'discovery rechecks changed audience');
 req('A','p_quote_remove',['pk'=>$pk,'quote'=>$quotePk]);req('A','p_edit',payload($pk,0)+['allow_remix'=>true]);
 check(req('C','p_get&pk='.$quotePk)['quote']===null,'removed reference stays removed');
 req('A','p_edit',payload($pk,1));
 check(req('B','p_react',['pk'=>$pk,'emoji'=>1])['like_c']===null,'hidden like count');
 req('B','p_react',['pk'=>$pk,'emoji'=>1]);check((int)req('A','p_insights&pk='.$pk)['like_c']===1,'reaction idempotency');
 req('B','p_save',['pk'=>$pk,'on'=>true]);req('B','p_save',['pk'=>$pk,'on'=>true]);check((int)req('A','p_insights&pk='.$pk)['save_c']===1,'save idempotency');
 $collection=req('B','p_col_create',['name'=>'Test '.bin2hex(random_bytes(6))])['ck'];
 req('B','p_col_item',['pk'=>$pk,'collection'=>$collection,'on'=>true]);req('B','p_col_item',['pk'=>$pk,'collection'=>$collection,'on'=>true]);
 check(in_array($pk,array_column(req('B','p_saved&collection='.$collection)['items'],'pk'),true),'collection membership');
 req('C','p_saved&collection='.$collection,null,404);req('C','p_col_rename',['collection'=>$collection,'name'=>'Denied'],404);
 req('B','p_col_item',['pk'=>$pk,'collection'=>$collection,'on'=>false]);check(!in_array($pk,array_column(req('B','p_saved&collection='.$collection)['items'],'pk'),true),'collection removal keeps bookmark');
 check((int)req('A','p_insights&pk='.$pk)['save_c']===1,'collection removal does not unsave');
 check(is_array(req('A','p_music')['tracks']),'music catalog response');
 req('B','p_cmt_add',['pk'=>$pk,'body'=>'[[gif:local:../../config]]','parent'=>0,'client_key'=>bin2hex(random_bytes(16))],400);
 $c=['pk'=>$pk,'body'=>'हिंदी ❤️','parent'=>0,'client_key'=>bin2hex(random_bytes(16))];req('B','p_cmt_add',$c);req('B','p_cmt_add',$c);
 check(count(req('B','p_cmt_list&pk='.$pk)['items'])===1,'comment retry idempotent');
 req('B','p_poll_vote',['pk'=>$pk,'pos'=>0]);check(req('B','p_poll_vote',['pk'=>$pk,'pos'=>1])['vote']===0,'one vote');
 req('A','p_edit',payload($pk,3));req('B','p_get&pk='.$pk,null,404);check(req('B','p_preview&keys='.$pk)['items']===[],'preview revoked');
 req('B','p_react',['pk'=>$pk,'emoji'=>2],404);req('A','p_del',['pk'=>$pk]);req('A','p_get&pk='.$pk,null,404);
 req('A','p_restore',['pk'=>$pk]);req('A','p_get&pk='.$pk);
 $schedule=payload('',0)+['client_key'=>bin2hex(random_bytes(16)),'media'=>[],'poll'=>[],'publish_at'=>time()+3600,'expire_days'=>1];
 req('A','p_create',array_replace($schedule,['expire_days'=>2]),400);
 $scheduledPk=req('A','p_create',$schedule)['pk'];req('A','p_get&pk='.$scheduledPk,null,404);req('B','p_get&pk='.$scheduledPk,null,404);
 $scheduled=array_values(array_filter(req('A','p_manage&mode=scheduled')['items'],fn($x)=>$x['pk']===$scheduledPk));check(count($scheduled)===1&&(int)$scheduled[0]['expires']-(int)$scheduled[0]['publish_at']===86400,'expiration relative to scheduled publication');
 req('A','p_pin',['pk'=>$scheduledPk,'on'=>true],400);
 echo "Core HTTP smoke completed.\n";
}finally{if($scheduledPk){try{req('A','p_del',['pk'=>$scheduledPk]);req('A','p_purge',['pk'=>$scheduledPk]);}catch(Throwable $e){fwrite(STDERR,'Scheduled cleanup failed: '.$e->getMessage()."\n");}}if($quotePk){try{req('C','p_del',['pk'=>$quotePk]);req('C','p_purge',['pk'=>$quotePk]);}catch(Throwable $e){fwrite(STDERR,'Quote cleanup failed: '.$e->getMessage()."\n");}}if($collection){try{req('B','p_col_del',['collection'=>$collection]);}catch(Throwable $e){fwrite(STDERR,'Collection cleanup failed: '.$e->getMessage()."\n");}}if($pk){try{req('A','p_del',['pk'=>$pk]);req('A','p_purge',['pk'=>$pk]);}catch(Throwable $e){fwrite(STDERR,'Cleanup failed: '.$e->getMessage()."\n");}}}
