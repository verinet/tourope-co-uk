<?php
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
            throw new RuntimeException("SMTP request failed ($code)");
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
    @fwrite($fp, "QUIT\r\n");
    fclose($fp);
}
