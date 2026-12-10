<?php
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
$dsn=getenv('MV_TEST_DSN');if(getenv('MV_STAGING_CONFIRM')!=='YES'||!$dsn||!preg_match('/(?:^|;)dbname=mayuric_ci(?:;|$)/',$dsn))throw new RuntimeException('Use a disposable database named mayuric_ci');
$db=new PDO($dsn,getenv('MV_TEST_DB_USER')?:'root',getenv('MV_TEST_DB_PASS')?:'',[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
function check($v,$label){if(!$v)throw new RuntimeException($label);echo "PASS $label\n";}
function err($m,$code=400){throw new RuntimeException($m,$code);}
define('MAYURIC_POSTS',true);require __DIR__.'/../posts.php';
q('CREATE TABLE IF NOT EXISTS settings(k VARCHAR(20) PRIMARY KEY,v TEXT NOT NULL) ENGINE=InnoDB');
q('CREATE TABLE IF NOT EXISTS users(id BIGINT UNSIGNED PRIMARY KEY,username VARCHAR(20),name VARCHAR(80),avatar VARCHAR(255),priv TINYINT NOT NULL DEFAULT 0) ENGINE=InnoDB');
q('CREATE TABLE IF NOT EXISTS follows(follower_id BIGINT UNSIGNED,followee_id BIGINT UNSIGNED,status TINYINT,PRIMARY KEY(follower_id,followee_id)) ENGINE=InnoDB');
q('CREATE TABLE IF NOT EXISTS blocks(blocker BIGINT UNSIGNED,blocked BIGINT UNSIGNED,PRIMARY KEY(blocker,blocked)) ENGINE=InnoDB');
q('CREATE TABLE IF NOT EXISTS notifs(id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,user_id BIGINT UNSIGNED,type VARCHAR(12),actor BIGINT UNSIGNED,data VARCHAR(40),created INT UNSIGNED,read_at INT UNSIGNED NULL) ENGINE=InnoDB');
posts_init();posts_init();check(!p_enabled(),'disabled by default');
q("UPDATE settings SET v='1' WHERE k='mv_posts_enabled'");check(p_enabled(),'migration and enable marker');
check((int)q("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name LIKE 'mv_post%'")->fetchColumn()>=35,'schema table count');
foreach([[1,'alice'],[2,'bob'],[3,'carol'],[4,'dan']] as $u)q('INSERT INTO users(id,username,name,avatar) VALUES(?,?,?,?)',[$u[0],$u[1],$u[1],'']);
q('INSERT INTO follows VALUES(2,1,1)');q('INSERT INTO blocks VALUES(1,4)');
$pk=p_pk();q('INSERT INTO mv_posts(pk,user_id,client_key,caption,created,publish_at) VALUES(?,1,?,\'Fixture\',UNIX_TIMESTAMP(),UNIX_TIMESTAMP())',[$pk,bin2hex(random_bytes(16))]);$id=$db->lastInsertId();
$visible=fn($u)=>(bool)q('SELECT 1 FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.id=? AND '.p_vis($u),[$id])->fetchColumn();
check($visible(1)&&$visible(2)&&$visible(3)&&!$visible(4),'public and block visibility');
q('UPDATE mv_posts SET audience=1 WHERE id=?',[$id]);check($visible(1)&&$visible(2)&&!$visible(3),'followers visibility');
q('UPDATE mv_posts SET audience=2 WHERE id=?',[$id]);check(!$visible(2),'close friend denied');q('INSERT INTO mv_post_cf VALUES(1,2)');check($visible(2),'close friend accepted');
q('UPDATE mv_posts SET audience=0 WHERE id=?',[$id]);
p_review_enqueue(0,$id);q('UPDATE mv_post_review SET state=2 WHERE target_type=0 AND target_id=?',[$id]);check(!$visible(1)&&!$visible(2),'quarantine gate');q('UPDATE mv_post_review SET state=0 WHERE target_type=0 AND target_id=?',[$id]);check($visible(2),'restored gate');
q('INSERT INTO mv_post_mentions VALUES(?,2)',[$id]);q('INSERT INTO notifs(user_id,type,actor,data,created) VALUES(2,\'pmention\',1,?,UNIX_TIMESTAMP())',[$pk]);
check((bool)q('SELECT 1 FROM notifs n WHERE n.user_id=2'.p_notif_where(2))->fetchColumn(),'mention visible');q('DELETE FROM mv_post_mentions WHERE post_id=?',[$id]);check(!q('SELECT 1 FROM notifs n WHERE n.user_id=2'.p_notif_where(2))->fetchColumn(),'mention revoked');

q('INSERT INTO mv_post_comments(post_id,user_id,client_key,body,created) VALUES(?,2,?,\'@carol\',UNIX_TIMESTAMP())',[$id,bin2hex(random_bytes(16))]);$cid=$db->lastInsertId();
q('INSERT INTO mv_post_comment_mentions VALUES(?,3)',[$cid]);q('INSERT INTO notifs(user_id,type,actor,data,created) VALUES(3,\'pcmention\',2,?,UNIX_TIMESTAMP())',[$pk]);
check((bool)q('SELECT 1 FROM notifs n WHERE n.user_id=3'.p_notif_where(3))->fetchColumn(),'comment mention visible');
q('UPDATE mv_post_comments SET hidden=1 WHERE id=?',[$cid]);check(!q('SELECT 1 FROM notifs n WHERE n.user_id=3'.p_notif_where(3))->fetchColumn(),'hidden comment mention revoked');
q('UPDATE mv_post_comments SET hidden=0 WHERE id=?',[$cid]);q('INSERT INTO blocks VALUES(3,2)');check(!q('SELECT 1 FROM notifs n WHERE n.user_id=3'.p_notif_where(3))->fetchColumn(),'blocked comment mention revoked');q('DELETE FROM blocks WHERE blocker=3 AND blocked=2');
q('DELETE FROM mv_post_comment_mentions WHERE comment_id=?',[$cid]);check(!q('SELECT 1 FROM notifs n WHERE n.user_id=3'.p_notif_where(3))->fetchColumn(),'removed comment mention revoked');

$rows=q('SELECT '.p_select().' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE p.id=?',[$id])->fetchAll();$cards=p_cards($rows,2);check(count($cards)===1&&$cards[0]['pk']===$pk&&!isset($cards[0]['id']),'card response');
foreach([1,2,3,4] as $u){$plan=q('EXPLAIN SELECT '.p_select().' FROM mv_posts p JOIN users a ON a.id=p.user_id WHERE '.p_vis($u).' ORDER BY p.publish_at DESC,p.id DESC LIMIT 13')->fetchAll();echo 'Visibility query plan viewer '.$u.': '.json_encode($plan)."\n";}
echo "Migration and visibility smoke complete. Disposable DB only.\n";
