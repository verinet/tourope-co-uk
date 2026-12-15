<?php
declare(strict_types=1);
// Run only from a private terminal. No review or release route is exposed over HTTP.
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require __DIR__.'/enquiries.php';
$db=enquiry_db(require __DIR__.'/config.php');
clean_enquiries($db);
$action=$argv[1]??'list';
$ref=$argv[2]??'';
if ($action==='list') {
    $rows=$db->query("SELECT ref,created,state,tries FROM requests WHERE state!='sent' ORDER BY created");
    foreach ($rows as $row) echo gmdate('c',$row['created']).' '.$row['ref'].' '.$row['state'].' '.$row['tries'].PHP_EOL;
    exit;
}
if (!preg_match('/^TU-[0-9]{4}-[A-F0-9]{10}$/D',$ref)) exit(2);
if ($action==='show') {
    $mail=query_db($db,"SELECT mail FROM requests WHERE ref=? AND state!='sent'",[$ref])->fetchColumn();
    if (!$mail) exit(2);
    $body=json_decode($mail,true,512,JSON_THROW_ON_ERROR)['body'];
    echo preg_replace('/[\x00-\x09\x0b-\x0c\x0e-\x1f\x7f]/','',$body).PHP_EOL;
} elseif ($action==='release') {
    $updated=query_db($db,"UPDATE requests SET state='pending',due=? WHERE state='review' AND ref=?",[time(),$ref]);
    if (!$updated->rowCount()) exit(2);
    echo "Queued for the next retry.".PHP_EOL;
} else exit(2);
