<?php
// Operator-only, bounded one-Reel job. Install outside public_html.
if(PHP_SAPI!=='cli'){http_response_code(404);exit;}
if(count($argv)!==3||$argv[1]!=='--generate'||!preg_match('/^[A-Za-z0-9]{11}$/D',$argv[2]))throw new RuntimeException('Usage: php reel-variants.php --generate REEL_PK');
$root=getenv('MV_APP_DIR')?:dirname(__DIR__);require $root.'/config.php';
if(!defined('DB_NAME')||getenv('MV_EXPECT_DB')!==DB_NAME)throw new RuntimeException('Set MV_EXPECT_DB to the approved database');
$db=new PDO('mysql:host='.DB_HOST.';dbname='.DB_NAME.';charset=utf8mb4',DB_USER,DB_PASS,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC,PDO::ATTR_EMULATE_PREPARES=>false]);
if($db->query('SELECT DATABASE()')->fetchColumn()!==DB_NAME)throw new RuntimeException('Database target mismatch');
function q($s,$p=[]){global $db;$t=$db->prepare($s);$t->execute($p);return $t;}
function err($m,$c=400){throw new RuntimeException($m,$c);}
define('MAYURIC_POSTS',true);require $root.'/posts.php';
if(!p_migration_ready()||!p_reels_enabled())throw new RuntimeException('V15 and enabled Reels required');
echo json_encode(['qualities'=>p_reel_make_variants($argv[2])],JSON_THROW_ON_ERROR).PHP_EOL;
