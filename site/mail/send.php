<?php
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
ini_set('display_errors','0');
function respond(array $data,int $code=200): void {
    http_response_code($code);
    echo json_encode($data);
    exit;
}
function reject(string $message='Please check your details and try again.',int $code=422): void {
    respond(['message'=>$message],$code);
}
set_exception_handler(function(Throwable $e){
    error_log('Tourope enquiry service: '.get_class($e));
    reject('We could not confirm receipt. Please email info@tourope.co.uk.',503);
});
require __DIR__.'/enquiries.php';
require __DIR__.'/smtp.php';
if (!is_file(__DIR__.'/config.php')) throw new RuntimeException();
$cfg=require __DIR__.'/config.php';
$key=$cfg['enquiry_key']??'';
if (strlen($key)<32) throw new RuntimeException();
$db=enquiry_db($cfg);
$now=time();
$method=$_SERVER['REQUEST_METHOD'];
if ($method==='GET') {
    $stamp=$now.'.'.bin2hex(random_bytes(12));
    respond(['token'=>$stamp.'.'.hash_hmac('sha256',$stamp,$key)]);
}
if ($method!=='POST') reject('Method not allowed.',405);
$host=parse_url($_SERVER['HTTP_ORIGIN']??$_SERVER['HTTP_REFERER']??'',PHP_URL_HOST);
if (!$host || !in_array(strtolower($host),$cfg['allowed_hosts'],true) ||
    ($_SERVER['HTTP_SEC_FETCH_SITE']??'same-origin')!=='same-origin') reject('Please use our contact page.',403);
if (($_SERVER['CONTENT_LENGTH']??0)>32768 || $_FILES) reject();
$limits=['name'=>120,'email'=>254,'country'=>80,'phone'=>40,'organisation'=>150,
    'type'=>20,'date'=>10,'guests'=>4,'message'=>4000,'tour'=>200,'source'=>400,'token'=>150,'website'=>200];
if (array_diff_key($_POST,$limits)) reject();
$v=[];
foreach ($limits as $field=>$limit) {
    $value=$_POST[$field]??'';
    if (!is_string($value) || !preg_match('//u',$value) || mb_strlen($value,'UTF-8')>$limit ||
        ($field!=='message' && preg_match('/[\x00-\x1F\x7F]/',$value))) reject();
    $v[$field]=trim($value);
}
$token=explode('.',$v['token']);
if (count($token)!==3 || !hash_equals(hash_hmac('sha256',$token[0].'.'.$token[1],$key),$token[2])
    || $now-(int)$token[0]>7200) respond(['refresh'=>true,'message'=>'The form has refreshed. Please send again.'],403);
if ($now-(int)$token[0]<2) reject('Please wait a moment and send again.');
$types=['general'=>'General enquiry','tour'=>'Private guided tour','group'=>'Group travel',
    'school'=>'Educational group','transfer'=>'Airport transfer','hotel'=>'Accommodation',
    'corporate'=>'Corporate travel','trade'=>'Trade partnership','bespoke'=>'Bespoke travel'];
if (!isset($types[$v['type']]) || $v['name']==='' || $v['message']==='' ||
    !filter_var($v['email'],FILTER_VALIDATE_EMAIL)) reject('Please check your name, email address and message.');
if ($v['guests']!=='' && !preg_match('/^[1-9][0-9]{0,3}$/D',$v['guests'])) reject('Check the number of guests.');
if ($v['date']!=='') {
    $date=DateTimeImmutable::createFromFormat('!Y-m-d',$v['date'],new DateTimeZone('Europe/London'));
    if (!$date || $date->format('Y-m-d')!==$v['date'] || $date<new DateTimeImmutable('today',new DateTimeZone('Europe/London'))) reject('Please choose today or a future date.');
}
$source=preg_match('~^/[a-zA-Z0-9/_-]*$~D',$v['source'])?$v['source']:'/contact/';
$title='';
if ($v['tour']!=='') {
    $catalogue=json_decode(file_get_contents(__DIR__.'/../assets/data/tours.json'),true,512,JSON_THROW_ON_ERROR);
    foreach ($catalogue['tours'] as $tour) {
        if ($tour['url']==='/tour/'.$v['tour'].'/') {
            $title=preg_replace('/[\r\n]+/',' ',$tour['title']);
            $source=$tour['url'];
            break;
        }
    }
    if ($title==='') reject('Please reopen the tour page or use the general contact form.');
}
$ip=hash_hmac('sha256',$_SERVER['REMOTE_ADDR']??'unknown',$key);
$fingerprint=hash_hmac('sha256',json_encode(array_diff_key($v,array_flip(['token','source','website']))),$key);
$review=$v['website']!=='' || preg_match_all('~https?://|www\.~i',$v['message'])>=3;
$ref='TU-'.gmdate('Y').'-'.strtoupper(bin2hex(random_bytes(5)));
$subject="[$ref] ".$types[$v['type']].($title!==''?' | '.$title:'').($v['guests']!==''?' | '.$v['guests'].' guests':'');
$lines=[$subject,'Page: https://tourope.co.uk'.$source];
foreach (['name','email','country','phone','organisation','date','guests','message'] as $field) {
    if ($v[$field]!=='') $lines[]=ucfirst($field).': '.$v[$field];
}
$mail=json_encode(['subject'=>$subject,'body'=>implode("\r\n",$lines),'email'=>$v['email']],JSON_THROW_ON_ERROR);
// Serialise the rate and duplicate checks, but never hold the lock during SMTP.
$db->exec('BEGIN IMMEDIATE');
clean_enquiries($db);
$previous=query_db($db,'SELECT ref FROM requests WHERE fingerprint=? AND created>?',[$fingerprint,$now-900])->fetchColumn();
if ($previous) {
    $db->exec('COMMIT');
    respond(['reference'=>$previous]);
}
$count=query_db($db,'SELECT COUNT(*) FROM attempts WHERE ip=?',[$ip])->fetchColumn();
if ($count>=($cfg['max_per_hour']??10)) {
    $db->exec('ROLLBACK');
    reject('Too many requests. Please email us or try again later.',429);
}
query_db($db,'INSERT INTO attempts VALUES (?,?)',[$ip,$now]);
query_db($db,'INSERT INTO requests(ref,fingerprint,created,mail,state,due) VALUES (?,?,?,?,?,?)',
    [$ref,$fingerprint,$now,$mail,$review?'review':'pending',$now]);
$db->exec('COMMIT');
if (!$review) {
    ignore_user_abort(true);
    try { deliver($db,$cfg,$ref); }
    catch (Throwable $e) { error_log('Tourope delivery needs review: '.$ref); }
}
respond(['reference'=>$ref]);
