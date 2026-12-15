'use strict';
const mailbox = 'info@tourope.co.uk';
const tokenUrl = 'https://oauth2.googleapis.com/token';
const scope = 'https://www.googleapis.com/auth/gmail.send';

async function exchange(fields, request = fetch) {
  const response = await request(tokenUrl, {
    method: 'POST', body: new URLSearchParams(fields), signal: AbortSignal.timeout(12000),
    redirect: 'error'
  });
  if (!response.ok) throw Error('OAuth returned ' + response.status);
  const data = await response.json();
  if (!data.access_token) throw Error('Missing access token');
  return data;
}

function makeSender(credentials, request = fetch) {
  const {client_id, client_secret, refresh_token} = credentials;
  if (!client_id || !client_secret || !refresh_token) throw Error('Google authorization required');
  let access, expires = 0;
  return async ({ref, subject, email, body}) => {
    if (!access || expires < Date.now()) {
      const token = await exchange({client_id, client_secret, refresh_token, grant_type:'refresh_token'}, request);
      access = token.access_token;
      expires = Date.now() + Math.max(0, (Number(token.expires_in || 3600)-90)*1000);
    }
    if (/[\r\n]/.test(email+ref+subject)) throw Error('Invalid header');
    const encoded = Buffer.from(body).toString('base64').match(/.{1,76}/g).join('\r\n');
    const message = [
      'From: Tourope UK <'+mailbox+'>', 'To: '+mailbox, 'Reply-To: '+email,
      'Message-ID: <'+ref+'@tourope.co.uk>', 'Date: '+new Date().toUTCString(),
      'Subject: '+subject, 'MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64','',encoded
    ].join('\r\n');
    const url = 'https://gmail.googleapis.com/gmail/v1/users/'+encodeURIComponent(mailbox)+'/messages/send';
    const result = await request(url, {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(15000),
      headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},
      body: JSON.stringify({raw:Buffer.from(message).toString('base64url')})
    });
    if (result.status === 401) access = null;
    if (!result.ok || !(await result.json()).id) throw Error('Gmail returned '+result.status);
  };
}
module.exports = {mailbox, scope, exchange, makeSender};
