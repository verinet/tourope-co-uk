<?php
declare(strict_types=1);

// Only the web handler and the CLI retry job include this file.
function enquiry_db(array $cfg): PDO {
    $dir = realpath($cfg['private_dir'] ?? '');
    $root = realpath(__DIR__ . '/..');
    if (!empty($_SERVER['DOCUMENT_ROOT'])) {
        $web = realpath($_SERVER['DOCUMENT_ROOT']);
        if (!$web || stripos($dir . DIRECTORY_SEPARATOR, $web . DIRECTORY_SEPARATOR) === 0) throw new RuntimeException('Unsafe storage path');
    }
    if (empty($cfg['private_dir']) || !$dir || !$root || !is_dir($dir) ||
        stripos($dir . DIRECTORY_SEPARATOR, $root . DIRECTORY_SEPARATOR) === 0) {
        throw new RuntimeException('Set a private directory outside the site');
    }
    $db = new PDO('sqlite:' . $dir . '/enquiries.sqlite');
    $db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $db->exec('PRAGMA busy_timeout=5000');
    $db->exec('CREATE TABLE IF NOT EXISTS attempts (ip TEXT, ts INTEGER)');
    $db->exec('CREATE TABLE IF NOT EXISTS requests (
        ref TEXT PRIMARY KEY, fingerprint TEXT, created INTEGER, mail TEXT,
        state TEXT, due INTEGER, tries INTEGER DEFAULT 0)');
    $db->exec('CREATE INDEX IF NOT EXISTS request_lookup ON requests(fingerprint,created)');
    return $db;
}
function query_db(PDO $db, string $sql, array $args=[]): PDOStatement {
    $q = $db->prepare($sql);
    $q->execute($args);
    return $q;
}
function clean_enquiries(PDO $db): void {
    query_db($db,'DELETE FROM attempts WHERE ts < ?', [time()-3600]);
    query_db($db,'DELETE FROM requests WHERE created < ?', [time()-30*86400]);
}
function deliver(PDO $db, array $cfg, string $ref): void {
    $now=time();
    $claim=query_db($db,"UPDATE requests SET state='sending',due=?,tries=tries+1
        WHERE ref=? AND state IN ('pending','sending') AND due<=?",[$now+600,$ref,$now]);
    if (!$claim->rowCount()) return;
    $row=query_db($db,'SELECT * FROM requests WHERE ref=?',[$ref])->fetch(PDO::FETCH_ASSOC);
    $mail=json_decode($row['mail'],true,512,JSON_THROW_ON_ERROR);
    try {
        if (!in_array($cfg['smtp_secure'],['ssl','tls'],true) || empty($cfg['to'])) throw new RuntimeException();
        smtp_send($cfg,$cfg['to'],$mail['subject'],$mail['body'],$mail['email'],'');
    } catch (Throwable $error) {
        query_db($db,"UPDATE requests SET state='pending',due=? WHERE ref=?",
            [$now+min(86400,300*(2**min(9,$row['tries']-1))),$ref]);
        error_log('Tourope enquiry pending: '.$ref);
        return;
    }
    query_db($db,"UPDATE requests SET state='sent',mail=NULL WHERE ref=?",[$ref]);
}
