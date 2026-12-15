'use strict';
const {DatabaseSync} = require('node:sqlite');
const {createHmac,randomBytes,timingSafeEqual} = require('node:crypto');
const http = require('node:http');
const {isIP} = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const {makeSender} = require('./gmail.cjs');
const types = {general:'General enquiry',tour:'Private guided tour',group:'Group travel',
  school:'Educational group', transfer:'Airport transfer', hotel:'Accommodation',
  corporate:'Corporate travel', trade:'Trade partnership', bespoke:'Bespoke travel'};
const limits = {name:120,email:254,country:80,phone:40,organisation:150,type:20,date:10,
  guests:4,message:4000,tour:200,source:400,token:150,website:200};
const origins = ['https://tourope.co.uk','https://www.tourope.co.uk'];
const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London'});
function openDB(directory) {
  const db = new DatabaseSync(path.join(directory,'tu-node.sqlite'));
  db.exec('PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON;'+
    'CREATE TABLE IF NOT EXISTS attempts (ip TEXT,ts INTEGER);'+
    'CREATE INDEX IF NOT EXISTS byip ON attempts(ip,ts);'+
    'CREATE TABLE IF NOT EXISTS requests (ref TEXT PRIMARY KEY, fingerprint TEXT,created INTEGER,'+
    'mail TEXT,state TEXT,due INTEGER,tries INTEGER DEFAULT 0);'+
    'CREATE INDEX IF NOT EXISTS byrequest ON requests(fingerprint,created);');
  return db;
}
function cleanup(db,now) {
  db.prepare('DELETE FROM attempts WHERE ts<?').run(now-3600000);
  db.prepare('DELETE FROM requests WHERE created<?').run(now-30*86400000);
}
function service({db,send,tours,key,clock=Date.now,max=10}) {
  const names = new Map(tours.map(t=>[t.url,t.title]));
  const mac = s=>createHmac('sha256',key).update(s).digest('hex');
  let working = false;
  async function drain() {
    if (working) return;
    working = true;
    try {
      cleanup(db,clock());
      const due = db.prepare("SELECT * FROM requests WHERE state IN ('sending','pending') AND due<=? ORDER BY due LIMIT 25").all(clock());
      for (const row of due) {
        const claim=db.prepare("UPDATE requests SET state='sending',due=?,tries=tries+1 WHERE ref=? AND due<=?").run(clock()+600000,row.ref,clock());
        if (!claim.changes) continue;
        try {
          await send(JSON.parse(row.mail));
          db.prepare("UPDATE requests SET state='sent',mail=NULL WHERE ref=?").run(row.ref);
        } catch {
          const delay=Math.min(86400000,300000*2**Math.min(row.tries,9));
          db.prepare("UPDATE requests SET state='pending',due=? WHERE ref=?").run(clock()+delay,row.ref);
          console.error('Enquiry pending delivery:',row.ref);
        }
      }
    } finally {working=false;}
  }
  function runQueue() { drain().catch(()=>console.error('Check the private enquiry database')); }
  const server=http.createServer(async (req,res)=>{
    const reply=(status,data)=>res.writeHead(status,{'Content-Type':'application/json; charset=utf-8',
      'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(JSON.stringify(data));
    const invalid=(message='Please check your details and try again.')=>reply(422,{message});
    try {
      if (req.url!=='/api/enquiry') return reply(404,{});
      const now=clock();
      if (req.method==='GET') {
        const stamp=now+'.'+randomBytes(16).toString('hex');
        return reply(200,{token:stamp+'.'+mac(stamp)});
      }
      if(req.method!=='POST') return reply(405,{});
      if(!origins.includes(req.headers.origin) || (req.headers['sec-fetch-site']||'same-origin')!=='same-origin')
        return reply(403,{message:'Please use the Tourope contact page.'});
      // IIS must overwrite this header with REMOTE_ADDR. Never trust client forwarding headers.
      const address=req.headers['x-tourope-ip'];
      if(!isIP(address||'')) return reply(503,{message:'Please email info@tourope.co.uk.'});
      if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type']||'')) return reply(415,{});
      let size=0; const chunks=[];
      for await(const chunk of req) {
        size+=chunk.length;
        if(size>65536) return reply(413,{});
        chunks.push(chunk);
      }
      const fields=new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
      for(const name of fields.keys()) if(!Object.hasOwn(limits,name)) return invalid();
      const v={};
      for(const [k,len] of Object.entries(limits)){
        const value=fields.get(k)||'';
        if(fields.getAll(k).length>1 || value.length>len ||
          (k!=='message' && /[\x00-\x1f\x7f]/.test(value))) return invalid();
        v[k]=value.trim();
      }
      const parts=/^(\d{13}\.[a-f0-9]{32})\.([a-f0-9]{64})$/.exec(v.token);
      const age=now-Number(v.token.split('.')[0]);
      if(!parts || !timingSafeEqual(Buffer.from(mac(parts[1])),Buffer.from(parts[2])) || age>7200000)
        return reply(403,{refresh:true,message:'The form has refreshed. Please send again.'});
      if(age<2000) return invalid('Please wait a moment and send again.');
      if(!Object.hasOwn(types,v.type)||!v.name||!v.message||
        !/^[a-z0-9!#$%&'*+/=?^_{}|~-]+(?:\.[a-z0-9!#$%&'*+/=?^_{}|~-]+)*@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(v.email))
        return invalid('Please check your name, email address and message.');
      if(v.guests&&!/^[1-9]\d{0,3}$/.test(v.guests)) return invalid('Check the number of guests.');
      if(v.date&&(!/^\d{4}-\d\d-\d\d$/.test(v.date)||!Number.isFinite(Date.parse(v.date))||
        new Date(v.date).toISOString().slice(0,10)!==v.date||v.date<today.format(now)))
        return invalid('Please choose today or a future date.');
      const url='/tour/'+v.tour+'/';
      if(v.tour&&!names.has(url)) return invalid('Please reopen the tour or use the general contact form.');
      const source=v.tour?url:/^\/[a-z0-9/_-]*$/i.test(v.source)?v.source:'/contact/';
      const review=!!v.website||(v.message.match(/https?:\/\/|www\./gi)||[]).length>=3;
      const {token,website,source:discard,...content}=v;
      const fingerprint=mac(JSON.stringify(content));
      const ip=mac(address);
      const ref='TU-'+new Date(now).getUTCFullYear()+'-'+randomBytes(5).toString('hex').toUpperCase();
      const subject='['+ref+'] '+types[v.type]+(v.guests?' | '+v.guests+' guests':'');
      const lines=[subject,'Page: https://tourope.co.uk'+source];
      if(v.tour) lines.push('Tour: '+names.get(url));
      for(const k of ['name','email','country','phone','organisation','date','guests','message'])
        if(v[k]) lines.push(k[0].toUpperCase()+k.slice(1)+': '+v[k]);
      const mail=JSON.stringify({ref,subject,email:v.email,body:lines.join('\r\n')});
      db.exec('BEGIN IMMEDIATE');
      try {
        const previous=db.prepare('SELECT ref FROM requests WHERE fingerprint=? AND created>?').get(fingerprint,now-900000);
        if(previous){db.exec('COMMIT');return reply(200,{reference:previous.ref});}
        if(db.prepare('SELECT count(*) n FROM attempts WHERE ip=? AND ts>?').get(ip,now-3600000).n>=max){
          db.exec('ROLLBACK');
          return reply(429,{message:'Too many requests. Please email us or try again later.'});
        }
        db.prepare('INSERT INTO attempts VALUES (?,?)').run(ip,now);
        db.prepare('INSERT INTO requests(ref,fingerprint,created,mail,state,due) VALUES (?,?,?,?,?,?)')
          .run(ref,fingerprint,now,mail,review?'review':'pending',now);
        db.exec('COMMIT');
      } catch(e){if(db.isTransaction) db.exec('ROLLBACK');throw e;}
      reply(200,{reference:ref});
      if(!review) setImmediate(runQueue);
    } catch {
      if(!res.headersSent) reply(503,{message:'We could not confirm receipt. Please email info@tourope.co.uk.'});
    }
  });
  return {server,drain,runQueue};
}
module.exports={openDB,service,cleanup};
if(require.main===module){
  const dir=fs.realpathSync(process.env.TOUROPE_PRIVATE_DIR||'__missing_private_directory__');
  const web=fs.realpathSync(process.env.TOUROPE_WEB_ROOT||path.join(__dirname,'../site'));
  if(!process.env.TOUROPE_PRIVATE_DIR||!path.relative(web,dir).startsWith('..')&&
     !path.isAbsolute(path.relative(web,dir))) throw Error('Choose a private directory outside web root');
  const db=openDB(dir);
  const [command='serve',ref]=process.argv.slice(2);
  cleanup(db,Date.now());
  if(command==='list') console.table(db.prepare("SELECT ref,datetime(created/1000,'unixepoch') createdUTC,state,tries FROM requests WHERE state!='sent'").all());
  else if(command==='show'){
    const row=db.prepare('SELECT mail FROM requests WHERE ref=?').get(ref);
    if(row?.mail) console.log(JSON.parse(row.mail).body.replace(/[\x00-\x09\x0b-\x1f\x7f]/g,''));
  } else if(command==='release'){
    if(!db.prepare("UPDATE requests SET state='pending',due=0 WHERE ref=? AND state='review'").run(ref).changes) throw Error('No held reference');
  } else if(command==='serve'){
    const credentials=JSON.parse(fs.readFileSync(path.join(dir,'google.json'),'utf8'));
    const key=createHmac('sha256',credentials.refresh_token).update('tu-enquiry-v1').digest();
    const {tours}=JSON.parse(fs.readFileSync(path.join(web,'assets/data/tours.json'),'utf8'));
    const {server,runQueue}=service({db,key,tours,send:makeSender(credentials)});
    server.listen(8787,'127.0.0.1',()=>{runQueue();setInterval(runQueue,60000);});
  } else throw Error('Use serve, list, show REF or release REF');
}
