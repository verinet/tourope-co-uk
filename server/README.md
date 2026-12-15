# Tourope enquiries on Windows

Use Node.js 24 LTS with node:sqlite. No npm packages or PHP are required.
Deploy the public drop ZIP to a clean IIS web root. Never serve old mail/config.php
or any files from the separate enquiry-service artifact. Install the latter privately
in C:\Tourope\service. Preserve any earlier queue for reconciliation.

## Setup

1. Set TOUROPE_PRIVATE_DIR to C:\Tourope\private outside all web roots and releases.
   Create this persistent local directory with Windows ACLs restricted to the service
   identity and authorised administrators. Set TOUROPE_WEB_ROOT to the actual site root
   containing assets\data\tours.json. Set both variables for the service and admin CLI.
2. Confirm info@tourope.co.uk is a Gmail-enabled Workspace account with its own login.
   A Group or alias needs different configuration. In an organisation-owned Google Cloud
   project enable Gmail API, use an Internal OAuth audience where applicable and create a
   Desktop OAuth client. Download its JSON to a private folder outside Git.
3. On a trusted admin computer run the following with the correct file paths.

       node C:\Tourope\service\authorize.cjs C:\Tourope\private\client.json C:\Tourope\private\google.json

   Open the displayed URL on that same computer. Verify the mailbox and gmail.send
   permission. The helper uses a local callback and PKCE. It saves a new credential file
   without sending mail. Transfer google.json to the host private directory via secure
   provisioning if needed. Never put these files into Git, web folders, chat or build logs.
4. As the dedicated service identity, run node.exe with the absolute path to
   enquiries.cjs serve via the service manager or a Windows startup task. Use a single
   instance with automatic restart. Restart when changing credentials or the catalogue.
   Allow HTTPS to oauth2.googleapis.com and gmail.googleapis.com. Keep port 8787 local.
5. Enable IIS URL Rewrite and ARR proxy. Allow HTTP_X_TOUROPE_IP as a server variable.
   Merge iis-rule.xml before directory redirects in the active IIS rules. Retain it across
   releases. Confirm REMOTE_ADDR represents the visitor, IIS overwrites the header,
   HTTPS is enforced and /api/enquiry is uncached with JSON errors passed through.
6. Check GET /api/enquiry returns a token. After authorisation, test the contact form
   with a controlled enquiry. Verify Inbox visibility, Sent folder and Reply-To. Sender
   and destination are both info@tourope.co.uk. Gmail may thread self-addressed mail.
   No customer acknowledgement email is sent. A reference confirms storage only.

## Operations

    node enquiries.cjs list
    node enquiries.cjs show REF
    node enquiries.cjs release REF

Check held and pending messages daily in a private console. Release valid requests only.
Monitor repeated delivery errors and renew revoked Google credentials. The worker checks
every minute with retry backoff. Reconcile possible network-related duplicates by reference.
Sent bodies are cleared on Gmail acceptance. Pending and held messages and reference records
expire after 30 days during cleanup. Rate records last one hour. Mailbox retention is separate.
Update the privacy notice before release. Preserve private storage on rollback.
