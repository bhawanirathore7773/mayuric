<?php
// Run only after the existing account-removal process has deleted the user row.
// CLI only; never put this script under public_html.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
if(($argv[1]??'')!=='--confirm-deleted-user'||!ctype_digit($argv[2]??'')||(int)$argv[2]<1)throw new RuntimeException('Usage: php posts-deleted-user.php --confirm-deleted-user USER_ID');
$target=(int)$argv[2];$root=getenv('MV_APP_DIR')?:dirname(__DIR__);require $root.'/config.php';
if(!defined('DB_NAME')||getenv('MV_EXPECT_DB')!==DB_NAME)throw new RuntimeException('Set MV_EXPECT_DB to the exact approved database name; no changes made');
$db=new PDO('mysql:host='.DB_HOST.';dbname='.DB_NAME.';charset=utf8mb4',DB_USER,DB_PASS,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
if($db->query('SELECT DATABASE()')->fetchColumn()!==DB_NAME)throw new RuntimeException('Database target mismatch');
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
define('MAYURIC_POSTS',true);require $root.'/posts.php';
// Refuse to delete active accounts; the operator must quiesce account creation
// and deletion during this cleanup. Numeric IDs must never be recycled.
if(q("SELECT v FROM settings WHERE k='mv_posts_v14'")->fetchColumn()!=='1')throw new RuntimeException('Apply Posts v14 migration before cleanup');
if(q('SELECT 1 FROM users WHERE id=?',[$target])->fetchColumn())throw new RuntimeException('Account still exists; no changes made');
$files=[];$db->beginTransaction();
try{
 if(q('SELECT 1 FROM users WHERE id=? FOR UPDATE',[$target])->fetchColumn())throw new RuntimeException('Account exists');
 $files=q('SELECT m.file,m.thumb,m.fullfile FROM mv_post_media m JOIN mv_posts p ON p.id=m.post_id WHERE p.user_id=?',[$target])->fetchAll();
 $files=array_merge($files,q('SELECT file,thumb,fullfile FROM mv_post_stage WHERE user_id=?',[$target])->fetchAll());
 // Record affected surviving post IDs before deleting interactions and comments.
 $affected=q('SELECT DISTINCT post_id FROM (SELECT post_id FROM mv_post_reacts WHERE user_id=? UNION SELECT post_id FROM mv_post_saves WHERE user_id=? UNION SELECT post_id FROM mv_post_views WHERE user_id=? UNION SELECT post_id FROM mv_post_shares WHERE user_id=? UNION SELECT post_id FROM mv_post_votes WHERE user_id=? UNION SELECT post_id FROM mv_post_comments WHERE user_id=?) x',array_fill(0,6,$target))->fetchAll(PDO::FETCH_COLUMN);
 // Parent deletion also removes its reply subtree, consistent with normal comment deletion.
 q('DELETE child FROM mv_post_comments child JOIN mv_post_comments parent ON child.parent_id=parent.id AND child.post_id=parent.post_id WHERE parent.user_id=?',[$target]);
 q('DELETE FROM mv_post_comments WHERE user_id=?',[$target]);
 q('DELETE FROM mv_post_comment_likes WHERE user_id=?',[$target]);
 foreach(['mv_post_reacts','mv_post_saves','mv_post_views','mv_post_shares','mv_post_votes','mv_post_hidden','mv_post_mentions','mv_post_comment_mentions','mv_post_collabs','mv_post_collections','mv_post_stage','mv_post_uploads','mv_post_drafts','mv_post_discovery','mv_post_prefs','mv_post_wellbeing','mv_post_voice_policy','mv_post_publish_attempts'] as $table)q('DELETE FROM '.$table.' WHERE user_id=?',[$target]);
 foreach(['mv_post_mutes','mv_post_cf'] as $table)q('DELETE FROM '.$table.' WHERE user_id=? OR peer_id=?',[$target,$target]);
 q('DELETE FROM mv_post_reports WHERE reporter=? OR (target_type=2 AND target_id=?)',[$target,$target]);
 q('DELETE FROM mv_post_review WHERE target_type=2 AND target_id=?',[$target]);
 q('DELETE FROM notifs WHERE type IN (\'plike\',\'pcomment\',\'preply\',\'pmention\',\'pcmention\',\'pquote\',\'pcollab\') AND (user_id=? OR actor=?)',[$target,$target]);
 q('DELETE n FROM notifs n JOIN mv_posts p ON p.pk=n.data WHERE p.user_id=? AND n.type IN (\'plike\',\'pcomment\',\'preply\',\'pmention\',\'pcmention\',\'pquote\',\'pcollab\')',[$target]);
 q('DELETE FROM mv_posts WHERE user_id=?',[$target]);
 q('DELETE r FROM mv_post_reports r LEFT JOIN mv_posts p ON r.target_type=0 AND p.id=r.target_id LEFT JOIN mv_post_comments c ON r.target_type=1 AND c.id=r.target_id WHERE (r.target_type=0 AND p.id IS NULL) OR (r.target_type=1 AND c.id IS NULL)');
 q('DELETE r FROM mv_post_review r LEFT JOIN mv_posts p ON r.target_type=0 AND p.id=r.target_id LEFT JOIN mv_post_comments c ON r.target_type=1 AND c.id=r.target_id WHERE (r.target_type=0 AND p.id IS NULL) OR (r.target_type=1 AND c.id IS NULL)');
 foreach($affected as $id){
   q('UPDATE mv_posts p SET like_c=(SELECT COUNT(*) FROM mv_post_reacts r WHERE r.post_id=p.id),save_c=(SELECT COUNT(*) FROM mv_post_saves s WHERE s.post_id=p.id),view_c=(SELECT COUNT(*) FROM mv_post_views v WHERE v.post_id=p.id),share_c=(SELECT COUNT(*) FROM mv_post_shares s WHERE s.post_id=p.id) WHERE p.id=?',[$id]);
   p_recount_comments($id);
   q('UPDATE mv_post_options o SET votes=(SELECT COUNT(*) FROM mv_post_votes v WHERE v.post_id=o.post_id AND v.pos=o.pos) WHERE o.post_id=?',[$id]);
 }
 // Reconcile remaining comment-like counters (operator-only maintenance scan).
 q('UPDATE mv_post_comments c SET like_c=(SELECT COUNT(*) FROM mv_post_comment_likes l WHERE l.comment_id=c.id)');
 p_queue_files($files);$db->commit();
}catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
p_gc_files(100);
echo "Deleted-user post cleanup complete. Moderation audit logs are retained for review.\n";
