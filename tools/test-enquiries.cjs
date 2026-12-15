'use strict';
// No Google connections. Real HTTP and SQLite, fake OAuth and Gmail.
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const {service,openDB,cleanup}=require('../server/enquiries.cjs');
const {makeSender,mailbox}=require('../server/gmail.cjs');
const {tours}=require('../site/assets/data/tours.json');
test('same-origin enquiry, validation, held messages, duplicate, restart and Gmail retry',async t=>{
  const dir=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'tu-test-'));
  let store=openDB(dir),now=Date.now(),down=true,success=[],tokens=0;
  const sender=makeSender({client_id:'test',client_secret:'fake',refresh_token:'fake'},async(url,opts)=>{
    if(url==='https://oauth2.googleapis.com/token'){
      tokens++;
      assert.equal(opts.body.get('grant_type'),'refresh_token');
      return Response.json({access_token:'mock',expires_in:3600});
    }
    assert.equal(url,'https://gmail.googleapis.com/gmail/v1/users/info%40tourope.co.uk/messages/send');
    assert.equal(opts.headers.Authorization,'Bearer mock');
    if(down)return new Response('',{status:503});
    success.push(Buffer.from(JSON.parse(opts.body).raw,'base64url').toString());
    return Response.json({id:'message'});
  });
  function build(){return service({db:store,send:sender,tours,key:'local-test',max:4,clock:()=>now});}
  const app=build();
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{app.server.close();store.close();fs.unlinkSync(dir+'/tu-node.sqlite');fs.rmdirSync(dir);});
  const url='http://127.0.0.1:'+app.server.address().port+'/api/enquiry';
  const token=(await (await fetch(url)).json()).token;
  const sample={token,type:'tour',name:'Test Guest',email:'guest@example.invalid',tour:'london-in-3-days-tour',
    guests:'5',date:'2035-09-01',message:'Five guests, please. İzmir'};
  async function post(overrides={},code=200,origin='https://tourope.co.uk'){
    const res=await fetch(url,{method:'POST',headers:{Origin:origin,'X-Tourope-IP':'127.0.0.1'},
      body:new URLSearchParams({...sample,...overrides})});
    const result=await res.json();
    assert.equal(res.status,code,JSON.stringify(result));
    return result.reference;
  }
  await post({},422);now+=2500;
  await post({token:'bad'},403);await post({},403,'https://example.invalid');
  for (const values of [{name:''},{tour:'unknown'},{type:'constructor'},{email:'guest@local'},
    {email:'guest@example.invalid\r\nBcc: other@example.invalid'},{guests:'0'},{date:'2031-02-29'},
    {message:'  '},{to:'attacker@example.invalid'}])await post(values,422);
  const ref=await post();
  assert.match(ref,/^TU-\d{4}-[A-F0-9]{10}$/);
  assert.equal(await post(),ref);
  await new Promise(r=>setImmediate(r));
  assert.equal(store.prepare('SELECT state FROM requests').get().state,'pending');
  down=false;
  await post({website:'trap',message:'Bot'});
  await post({message:'https://a.invalid https://b.invalid https://c.invalid'});
  await post({type:'school',tour:'',message:'School visit'});
  await post({message:'Rate limit'},429);
  assert.equal(store.prepare("SELECT count(*) n FROM requests WHERE state='review'").get().n,2);
  now+=310000;
  store.close();store=openDB(dir);
  await build().drain();
  assert.equal(success.length,2);
  const mime=success.find(m=>m.includes(ref));
  assert(mime.includes('From: Tourope UK <'+mailbox+'>\r\nTo: '+mailbox+'\r\nReply-To: guest@example.invalid'));
  const body=Buffer.from(mime.split('\r\n\r\n')[1],'base64').toString();
  assert(body.includes('London in 3 Days Tour')&&body.includes('İzmir'));
  assert.equal(store.prepare("SELECT count(*) n FROM requests WHERE state='sent' AND mail IS NULL").get().n,2);
  assert.equal(tokens,1);
  now+=31*86400000;cleanup(store,now);
  assert.equal(store.prepare('SELECT count(*) n FROM requests').get().n,0);
});
test('front end uses the new service',()=>{
  for(const f of ['site/contact/index.html','tools/enquiry.html'])assert.match(fs.readFileSync(f,'utf8'),/action="\/api\/enquiry"/);
  assert.equal(fs.readFileSync('src/assets/js/static-forms.js','utf8'),fs.readFileSync('site/assets/js/static-forms.js','utf8'));
});
