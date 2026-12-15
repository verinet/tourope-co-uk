<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require __DIR__.'/enquiries.php';
require __DIR__.'/smtp.php';
$cfg=require __DIR__.'/config.php';
$db=enquiry_db($cfg);
clean_enquiries($db);
$refs=query_db($db,"SELECT ref FROM requests WHERE state IN ('pending','sending') AND due<=? ORDER BY due LIMIT 25",[time()])->fetchAll(PDO::FETCH_COLUMN);
foreach ($refs as $ref) deliver($db,$cfg,$ref);
$remaining=$db->query("SELECT COUNT(*) FROM requests WHERE state!='sent'")->fetchColumn();
echo "Pending or awaiting review: $remaining\n";
exit($remaining ? 1 : 0);
