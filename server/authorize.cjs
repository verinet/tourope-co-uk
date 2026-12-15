'use strict';
// Run interactively on a trusted admin machine. The desktop client uses a loopback callback.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const {randomBytes, createHash} = require('node:crypto');
const {scope, mailbox, exchange} = require('./gmail.cjs');
const [client, output] = process.argv.slice(2);
if (!client || !output || !path.isAbsolute(output) || fs.existsSync(output))
  throw Error('Supply a Desktop OAuth client file and a new absolute private file path');
const dir = fs.realpathSync(path.dirname(output));
if (fs.existsSync(path.join(dir,'site')) || dir.split(path.sep).some(s=>s.toLowerCase()==='site'))
  throw Error('Use a restricted folder outside the project and web root');
const {client_id, client_secret} = JSON.parse(fs.readFileSync(client,'utf8')).installed;
const state = randomBytes(32).toString('hex');
const verifier = randomBytes(48).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
let redirect;
const app = http.createServer(async (req,res)=>{
  const url = new URL(req.url,redirect);
  const code = url.searchParams.get('code');
  if (req.headers.host!==new URL(redirect).host || url.pathname!=='/' ||
      url.searchParams.get('state')!==state || !code) return res.writeHead(400).end('Invalid callback.');
  app.close();
  try {
    const data = await exchange({client_id,client_secret,code,code_verifier:verifier,
      redirect_uri:redirect,grant_type:'authorization_code'});
    if (!data.refresh_token || !data.scope?.split(' ').includes(scope)) throw Error();
    fs.writeFileSync(output,JSON.stringify({client_id,client_secret,refresh_token:data.refresh_token}),
      {flag:'wx',mode:0o600});
    res.end('Authorization saved. Close this tab. No message was sent.');
  } catch {
    process.exitCode = 1;
    res.writeHead(500).end('Authorization failed. Check the desktop client and Workspace permissions.');
  }
});
app.listen(0,'127.0.0.1',()=>{
  redirect='http://127.0.0.1:'+app.address().port+'/';
  console.log('Open on this computer and confirm the account is '+mailbox+':');
  console.log('https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({
    client_id, redirect_uri:redirect, response_type:'code', access_type:'offline',
    scope, state, code_challenge:challenge, code_challenge_method:'S256',
    login_hint:mailbox, prompt:'consent'
  }));
});
setTimeout(()=>app.close(),300000).unref();
