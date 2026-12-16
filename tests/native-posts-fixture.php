<?php
if(PHP_SAPI!=='cli'||getenv('CI')!=='true'||getenv('MV_NATIVE_HTTP')!=='DISPOSABLE_CI')throw new RuntimeException('Disposable fixture only');
$dir=realpath(getenv('MV_NATIVE_FIXTURE_DIR')?:'');if(!$dir||!str_ends_with($dir,'/private-8768/posts'))throw new RuntimeException('Fixture path required');
$db=new PDO('mysql:host=127.0.0.1;port=3306;dbname=mayuric_e2e;charset=utf8mb4','root','ci_disposable_only',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);
$db->exec("UPDATE settings SET v='1' WHERE k='mv_posts_enabled'");
$db->exec("INSERT INTO settings(k,v) VALUES('mv_nested_comments','1') ON DUPLICATE KEY UPDATE v='1'");
$owner=(int)$db->query("SELECT id FROM users WHERE username='e2e_owner'")->fetchColumn();
$outsider=(int)$db->query("SELECT id FROM users WHERE username='e2e_outsider'")->fetchColumn();
$db->exec("UPDATE users SET priv=1 WHERE id=".$owner);
$db->prepare('INSERT IGNORE INTO blocks VALUES(?,?)')->execute([$owner,(int)$db->query("SELECT id FROM users WHERE username='e2e_blocked'")->fetchColumn()]);
$post=$db->prepare('INSERT INTO mv_posts(pk,user_id,client_key,caption,created,publish_at) VALUES(?,?,?,?,?,?)');
for($i=0;$i<14;$i++){$pk='Native'.sprintf('%05d',$i);$now=time()-$i-2;$post->execute([$pk,$owner,bin2hex(random_bytes(16)),'Native fixture '.$i,$now,$now]);}
$id=$db->query("SELECT id FROM mv_posts WHERE pk='Native00000'")->fetchColumn();
$file=str_repeat('a',32).'.jpg';$image=imagecreatetruecolor(24,24);imagejpeg($image,$dir.'/'.$file);imagedestroy($image);
$db->prepare('INSERT INTO mv_post_media(post_id,pos,kind,file,thumb,fullfile,w,h,alt) VALUES(?,0,0,?,?,?,?,?,?)')->execute([$id,$file,$file,$file,24,24,'Fixture']);

// Byte-authorization fixture only, not a decodable MP4 or device playback test.
$videoId=$db->query("SELECT id FROM mv_posts WHERE pk='Native00001'")->fetchColumn();$video=str_repeat('b',32).'.mp4';file_put_contents($dir.'/'.$video,'native-video-authorization-fixture');$db->prepare('INSERT INTO mv_post_media(post_id,pos,kind,file,thumb,fullfile,w,h,alt) VALUES(?,0,1,?,?,?,?,?,?)')->execute([$videoId,$video,$file,$file,24,24,'Video authorization fixture']);
