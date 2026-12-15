<?php
/*
 * Mail settings for the website forms (central enquiry form).
 * Fill in the SMTP details below. This file is blocked from web access by
 * mail/.htaccess — never link to it.
 */
return [
    'private_dir' => '', // Absolute path outside the web root, writable only by the mail service
    'enquiry_key' => '', // 32 random bytes in hex, keep private
    // ---- SMTP server -------------------------------------------------------
    'smtp_host'     => 'smtp.example.com',   // e.g. smtp.gmail.com, mail.tourope.co.uk
    'smtp_port'     => 587,                  // 587 = STARTTLS, 465 = SSL, 25 = plain
    'smtp_secure'   => 'tls',                // 'tls' (STARTTLS), 'ssl', or '' for none
    'smtp_user'     => 'you@example.com',
    'smtp_pass'     => 'CHANGE-ME',
    'smtp_timeout'  => 20,

    // ---- Envelope -----------------------------------------------------------
    'from_email'    => 'you@example.com',    // usually the same as smtp_user
    'from_name'     => 'Tourope Website',
    'to'            => ['info@tourope.co.uk'], // who receives the enquiries (one or more)

    // ---- Protection -----------------------------------------------------------
    // Sites allowed to post the forms. Add your staging host here if you test on one.
    'allowed_hosts' => ['tourope.co.uk', 'www.tourope.co.uk', 'localhost', '127.0.0.1'],
    'max_per_hour'  => 10,                   // submissions allowed per visitor IP per hour

 ];
