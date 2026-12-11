<?php
/*
 * Form handler for the static Tourope site.
 * Receives the Contact Form 7-style forms (posted by assets/js/static-forms.js)
 * and sends them by SMTP using the settings in config.php.
 * No external libraries needed (PHP 7.4+ with the openssl and mbstring extensions).
 */
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

function reply(string $status, string $message = '', array $invalid = []): void {
    echo json_encode(['status' => $status, 'message' => $message, 'invalid_fields' => $invalid]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    reply('mail_failed', 'Method not allowed.');
}

$cfg = require __DIR__ . '/config.php';
$FAILED = 'There was an error trying to send your message. Please try again later.';

// --- same-site check --------------------------------------------------------
$origin = $_SERVER['HTTP_ORIGIN'] ?? ($_SERVER['HTTP_REFERER'] ?? '');
$originHost = strtolower((string)parse_url($origin, PHP_URL_HOST));
if ($originHost === '' || !in_array($originHost, $cfg['allowed_hosts'], true)) {
    http_response_code(403);
    reply('mail_failed', $FAILED);
}

// --- honeypot: pretend success to bots ----------------------------------------
if (!empty($_POST['_hp_website'])) {
    reply('mail_sent', 'Thank you for your message. It has been sent.');
}

// --- simple per-IP rate limit -------------------------------------------------
$ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
$rlFile = sys_get_temp_dir() . '/tourope_rl_' . hash('sha256', $ip);
$now = time();
$hits = [];
if (is_file($rlFile)) {
    $hits = array_filter(array_map('intval', explode(',', (string)file_get_contents($rlFile))), fn($t) => $t > $now - 3600);
}
if (count($hits) >= (int)$cfg['max_per_hour']) {
    reply('mail_failed', 'Too many messages. Please try again later.');
}

// --- known forms ----------------------------------------------------------------
// Field names come from the original Contact Form 7 forms.
$FORMS = [
    '6992' => [
        'title'    => 'Contact form',
        'fields'   => ['your-name' => 'Name', 'your-email' => 'Email', 'your-subject' => 'Subject', 'your-message' => 'Message'],
        'required' => ['your-name', 'your-email'],
        'email'    => 'your-email',
        'name'     => 'your-name',
    ],
    '386' => [
        'title'    => 'Tour booking request',
        'fields'   => ['name' => 'Full name', 'email' => 'Email', 'picked-date' => 'Pick up date', 'number' => 'Person(s)', 'acceptance-444' => 'Confirmed not a robot'],
        'required' => ['email', 'picked-date', 'number'],
        'email'    => 'email',
        'name'     => 'name',
    ],
];
$FORMS['4956'] = $FORMS['386']; // same booking form, used on the hop-on hop-off tour page
$formId = preg_replace('/\D/', '', (string)($_POST['_wpcf7'] ?? ''));
$form = $FORMS[$formId] ?? null;
if ($form === null) {
    // Unknown form: accept every non-internal field so nothing is lost.
    $fields = [];
    foreach ($_POST as $k => $v) {
        if (is_string($v) && $k[0] !== '_') $fields[$k] = ucfirst(str_replace(['-', '_'], ' ', $k));
    }
    $form = ['title' => 'Website form', 'fields' => $fields, 'required' => [], 'email' => null, 'name' => null];
}

// --- validate -------------------------------------------------------------------
$clean = function ($v, int $max = 5000): string {
    $v = is_string($v) ? $v : '';
    $v = str_replace("\0", '', trim($v));
    return mb_substr($v, 0, $max);
};
$values = [];
$invalid = [];
foreach ($form['fields'] as $name => $label) {
    $values[$name] = $clean($_POST[$name] ?? '');
}
foreach ($form['required'] as $name) {
    if ($values[$name] === '') $invalid[] = ['field' => $name, 'message' => 'Please fill out this field.'];
}
if ($form['email'] && $values[$form['email']] !== '' && !filter_var($values[$form['email']], FILTER_VALIDATE_EMAIL)) {
    $invalid[] = ['field' => $form['email'], 'message' => 'Please enter an email address.'];
}
if ($invalid) {
    reply('validation_failed', 'One or more fields have an error. Please check and try again.', $invalid);
}

// --- compose ----------------------------------------------------------------------
$oneLine = fn(string $s): string => trim(preg_replace('/[\r\n\t]+/', ' ', $s));
$pageTitle = $oneLine($clean($_POST['_page_title'] ?? '', 300));
$pageUrl   = $oneLine($clean($_POST['_page_url'] ?? '', 500));
$visitorEmail = $form['email'] ? $values[$form['email']] : '';
$visitorName  = $form['name'] ? $oneLine($values[$form['name']]) : '';

if ($formId === '6992' && $values['your-subject'] !== '') {
    $subject = 'Tourope contact: ' . $oneLine($values['your-subject']);
} else {
    $subject = 'Tourope ' . $form['title'] . ($pageTitle !== '' ? ': ' . preg_replace('/\s+-\s+Tourope$/', '', $pageTitle) : '');
}

$lines = [];
foreach ($form['fields'] as $name => $label) {
    $v = $values[$name];
    if ($name === 'acceptance-444') $v = $v !== '' ? 'Yes' : 'No';
    $lines[] = $label . ': ' . ($v === '' ? '-' : $v);
}
$lines[] = '';
$lines[] = '--';
$lines[] = 'Sent from: ' . $pageUrl;
$lines[] = 'Page: ' . $pageTitle;
$lines[] = 'Visitor IP: ' . $ip;
$lines[] = 'Date: ' . gmdate('Y-m-d H:i:s') . ' UTC';
$body = implode("\r\n", $lines);

try {
    smtp_send($cfg, $cfg['to'], $subject, $body, $visitorEmail, $visitorName);
} catch (Throwable $e) {
    error_log('[tourope mail] ' . $e->getMessage());
    reply('mail_failed', !empty($cfg['debug']) ? $e->getMessage() : $FAILED);
}

$hits[] = $now;
@file_put_contents($rlFile, implode(',', $hits));
reply('mail_sent', 'Thank you for your message. It has been sent.');


// ================================================================== SMTP client
function smtp_send(array $c, array $to, string $subject, string $body, string $replyTo, string $replyName): void {
    $host = $c['smtp_host'];
    $port = (int)$c['smtp_port'];
    $secure = strtolower((string)$c['smtp_secure']);
    $timeout = (int)($c['smtp_timeout'] ?? 20);
    $ctx = stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true, 'SNI_enabled' => true, 'peer_name' => $host]]);
    $remote = ($secure === 'ssl' ? 'ssl://' : 'tcp://') . $host . ':' . $port;
    $fp = @stream_socket_client($remote, $errno, $errstr, $timeout, STREAM_CLIENT_CONNECT, $ctx);
    if (!$fp) throw new RuntimeException("SMTP connect failed: $errstr ($errno)");
    stream_set_timeout($fp, $timeout);

    $read = function () use ($fp): array {
        $data = '';
        while (($line = fgets($fp, 1024)) !== false) {
            $data .= $line;
            if (strlen($line) < 4 || $line[3] === ' ') break;
        }
        return [(int)substr($data, 0, 3), $data];
    };
    $cmd = function (string $line, array $ok) use ($fp, $read): string {
        fwrite($fp, $line . "\r\n");
        [$code, $resp] = $read();
        if (!in_array($code, $ok, true)) {
            $shown = stripos($line, 'AUTH') === 0 || strlen($line) > 60 ? strtok($line, ' ') : $line;
            throw new RuntimeException("SMTP error after '$shown': " . trim($resp));
        }
        return $resp;
    };

    [$code, $resp] = $read();
    if ($code !== 220) throw new RuntimeException('SMTP greeting: ' . trim($resp));
    $ehloHost = preg_replace('/[^a-z0-9.-]/i', '', $_SERVER['SERVER_NAME'] ?? 'localhost') ?: 'localhost';
    $caps = $cmd("EHLO $ehloHost", [250]);
    if ($secure === 'tls') {
        $cmd('STARTTLS', [220]);
        if (!stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT | (defined('STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT') ? STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT : 0))) {
            throw new RuntimeException('STARTTLS negotiation failed');
        }
        $caps = $cmd("EHLO $ehloHost", [250]);
    }
    if ($c['smtp_user'] !== '') {
        if (stripos($caps, 'AUTH') !== false && stripos($caps, 'PLAIN') !== false) {
            $cmd('AUTH PLAIN ' . base64_encode("\0" . $c['smtp_user'] . "\0" . $c['smtp_pass']), [235]);
        } else {
            $cmd('AUTH LOGIN', [334]);
            $cmd(base64_encode($c['smtp_user']), [334]);
            $cmd(base64_encode($c['smtp_pass']), [235]);
        }
    }
    $from = $c['from_email'];
    $cmd("MAIL FROM:<$from>", [250]);
    foreach ($to as $rcpt) $cmd('RCPT TO:<' . trim($rcpt) . '>', [250, 251]);
    $cmd('DATA', [354]);

    $enc = fn(string $s): string => preg_match('/[^\x20-\x7e]/', $s) ? '=?UTF-8?B?' . base64_encode($s) . '?=' : $s;
    $domain = substr(strrchr($from, '@') ?: '@localhost', 1);
    $headers = [
        'Date: ' . date('r'),
        'From: ' . $enc($c['from_name']) . " <$from>",
        'To: ' . implode(', ', array_map(fn($a) => '<' . trim($a) . '>', $to)),
        'Subject: ' . $enc($subject),
        'Message-ID: <' . bin2hex(random_bytes(12)) . '@' . $domain . '>',
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
    ];
    if ($replyTo !== '' && filter_var($replyTo, FILTER_VALIDATE_EMAIL)) {
        $headers[] = 'Reply-To: ' . ($replyName !== '' ? $enc($replyName) . ' ' : '') . "<$replyTo>";
    }
    $msg = implode("\r\n", $headers) . "\r\n\r\n" . rtrim(chunk_split(base64_encode($body), 76, "\r\n"));
    $cmd($msg . "\r\n.", [250]);
    $cmd('QUIT', [221]);
    fclose($fp);
}
