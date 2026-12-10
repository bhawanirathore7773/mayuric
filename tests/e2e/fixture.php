<?php
// Only disposable CI. The production installer/schema is not in this repository.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
if(getenv('MV_E2E_CONFIRM')!=='DISPOSABLE_CI'||getenv('CI')!=='true')throw new RuntimeException('CI only');
$db=new PDO('mysql:host=127.0.0.1;port=3306;dbname=mayuric_e2e;charset=utf8mb4','root','ci_disposable_only',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_EMULATE_PREPARES=>false]);
if(in_array($argv[1]??'',['enable','disable'],true)){
 $value=$argv[1]==='enable'?'1':'0';
 $stmt=$db->prepare("UPDATE settings SET v=? WHERE k='mv_posts_enabled'");$stmt->execute([$value]);
 if($stmt->rowCount()!==1)throw new RuntimeException('Expected feature flag transition');
 exit;
}
if(($argv[1]??'')!=='seed')throw new RuntimeException('Expected seed or enable');
$db->exec("CREATE TABLE users(id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,username VARCHAR(20) NOT NULL UNIQUE,name VARCHAR(80) NOT NULL,pass VARCHAR(255) NOT NULL,bio VARCHAR(300) NOT NULL DEFAULT '',avatar VARCHAR(255) NOT NULL DEFAULT '',created_at DATETIME DEFAULT CURRENT_TIMESTAMP,last_seen DATETIME NULL,priv TINYINT NOT NULL DEFAULT 0,act TINYINT NOT NULL DEFAULT 1) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
$db->exec("CREATE TABLE follows(follower_id INT UNSIGNED NOT NULL,followee_id INT UNSIGNED NOT NULL,status TINYINT NOT NULL DEFAULT 1,PRIMARY KEY(follower_id,followee_id),KEY(followee_id)) ENGINE=InnoDB");
$db->exec("CREATE TABLE messages(id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,sender_id INT UNSIGNED NOT NULL,receiver_id INT UNSIGNED NOT NULL,body VARCHAR(2000) NOT NULL,created_at DATETIME DEFAULT CURRENT_TIMESTAMP,read_at DATETIME NULL,delivered_at DATETIME NULL,KEY(sender_id,receiver_id,id),KEY(receiver_id,id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
$db->exec("CREATE TABLE settings(k VARCHAR(20) PRIMARY KEY,v TEXT NOT NULL) ENGINE=InnoDB");
$s=$db->prepare('INSERT INTO users(username,name,pass) VALUES(?,?,?)');
foreach(['e2e_owner','e2e_follower','e2e_outsider','e2e_blocked'] as $u)$s->execute([$u,$u,password_hash('Disposable!123',PASSWORD_DEFAULT)]);
$db->exec('INSERT INTO follows VALUES(2,1,1)');
