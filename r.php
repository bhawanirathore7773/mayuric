<?php
// Anonymous public preview only. Never start an authenticated session or run migrations.
ini_set('display_errors','0');
header('Cache-Control: private, no-store, max-age=0');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header('X-Robots-Tag: noindex, noarchive');
header("Content-Security-Policy: default-src 'none'; base-uri 'none'; frame-ancestors 'none'");
function preview_fail($status=404){http_response_code($status);header('Content-Type: text/plain; charset=utf-8');if(($_SERVER['REQUEST_METHOD']??'GET')!=='HEAD')echo 'Reel unavailable';exit;}
function err($message,$status=400){preview_fail($status===404?404:503);}
function q($sql,$params=[]){global $db;$statement=$db->prepare($sql);$statement->execute($params);return $statement;}
function preview_escape($value){return htmlspecialchars((string)$value,ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8');}
function preview_base(){
 // Explicit deployment origin only; never reflect Host or X-Forwarded-Host into metadata.
 $base=defined('MV_PUBLIC_BASE_URL')?MV_PUBLIC_BASE_URL:'';
 if(!is_string($base)||!preg_match('~^https://[A-Za-z0-9.-]+(?::[0-9]{1,5})?(?:/[A-Za-z0-9._%\~-]+)*/*$~D',$base))return '';
 $parts=parse_url($base);if(!$parts||empty($parts['host'])||isset($parts['user'],$parts['pass'])||isset($parts['query'])||isset($parts['fragment']))return '';
 return rtrim($base,'/').'/';
}
function preview_poster($name){
 if(!is_string($name)||!preg_match('/^[a-f0-9]{32}\.(jpg|webp)$/D',$name))return null;
 $directory=defined('POST_PRIVATE_DIR')?POST_PRIVATE_DIR:dirname(__DIR__).'/mayuric-private/posts';
 if(!is_string($directory)||!is_dir($directory)||is_link($directory))return null;
 try{$path=p_path($name);}catch(Throwable $e){return null;}if(!is_file($path)||!is_readable($path))return null;
 $size=filesize($path);if(!$size||$size>2000000)return null;
 $bytes=file_get_contents($path,false,null,0,2000001);if($bytes===false||strlen($bytes)!==$size)return null;
 $image=@getimagesizefromstring($bytes);if(!$image||!in_array($image['mime']??'',['image/jpeg','image/webp'],true)||$image[0]<1||$image[1]<1||$image[0]>4096||$image[1]>4096)return null;
 return ['bytes'=>$bytes,'type'=>$image['mime'],'width'=>$image[0],'height'=>$image[1]];
}
$method=$_SERVER['REQUEST_METHOD']??'GET';if(!in_array($method,['GET','HEAD'],true)){header('Allow: GET, HEAD');preview_fail(405);}
$pk=$_GET['pk']??null;$image=$_GET['image']??null;
if(!is_string($pk)||!preg_match('/^[A-Za-z0-9]{11}$/D',$pk)||($image!==null&&$image!=='1'))preview_fail();
try{
 require __DIR__.'/config.php';
 if(!defined('DB_PASS')||DB_PASS==='CHANGE_ME')preview_fail(503);
 define('MAYURIC_POSTS',true);require __DIR__.'/posts.php';
 $db=new PDO('mysql:host='.DB_HOST.';dbname='.DB_NAME.';charset=utf8mb4',DB_USER,DB_PASS,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
 if(!p_reels_enabled())preview_fail();
 // Same discovery and single-video rules as authenticated Reel links, using anonymous viewer 0.
 $row=q('SELECT p.caption,a.username,m.thumb FROM mv_posts p JOIN users a ON a.id=p.user_id JOIN mv_post_media m ON m.post_id=p.id AND m.pos=0 WHERE p.pk=? AND '.p_discovery_public_where(0).p_reel_filter(),[$pk])->fetch();
 if(!$row)preview_fail();
 $poster=preview_poster($row['thumb']);
 if($image==='1'){
  if(!$poster)preview_fail();
  header('Content-Type: '.$poster['type']);header('Cross-Origin-Resource-Policy: cross-origin');header('Content-Length: '.strlen($poster['bytes']));
  if($method!=='HEAD')echo $poster['bytes'];exit;
 }
 $base=preview_base();$canonical=$base.'r.php?pk='.$pk;$target='./#/reels/'.$pk;
 $title='Reel by @'.$row['username'].' · Mayuric';$description=trim(mb_substr((string)$row['caption'],0,180,'UTF-8'));if($description==='')$description='Watch this Reel on Mayuric.';
 header('Content-Type: text/html; charset=utf-8');if($method==='HEAD')exit;
 $meta=fn($key,$value,$attr='property')=>'<meta '.$attr.'="'.preview_escape($key).'" content="'.preview_escape($value).'">'."\n";
 echo '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'.preview_escape($title).'</title>';
 echo $meta('og:type','website').$meta('og:site_name','Mayuric').$meta('og:title',$title).$meta('og:description',$description).$meta('og:url',$canonical);
 echo $meta('twitter:card',$poster&&$base?'summary_large_image':'summary','name').$meta('twitter:title',$title,'name').$meta('twitter:description',$description,'name');
 if($poster&&$base){$url=$canonical.'&image=1';echo $meta('og:image',$url).$meta('og:image:type',$poster['type']).$meta('og:image:width',$poster['width']).$meta('og:image:height',$poster['height']).$meta('twitter:image',$url,'name');}
 echo '<link rel="canonical" href="'.preview_escape($canonical).'"><meta http-equiv="refresh" content="0;url='.preview_escape($target).'"></head><body><p><a href="'.preview_escape($target).'">Open Reel in Mayuric</a></p></body></html>';
}catch(Throwable $e){preview_fail(503);}
