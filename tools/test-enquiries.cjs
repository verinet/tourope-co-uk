// Offline smoke test. PHP 8.2+ with mbstring and pdo_sqlite. No SMTP or live endpoints.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process');
const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tu-enquiry-'));
const root=path.join(tmp,'site'),mail=path.join(root,'mail'),db=path.join(tmp,'private');
const php=process.env.PHP_EXE||'php';
const args=process.env.PHP_EXE&&process.platform==='win32'?['-n','-d','extension_dir=ext','-d','extension=pdo_sqlite','-d','extension=mbstring']:[];
fs.mkdirSync(mail,{recursive:true});fs.mkdirSync(db);
fs.mkdirSync(path.join(root,'assets/data'),{recursive:true});
fs.copyFileSync('site/assets/data/tours.json',root+'/assets/data/tours.json');
for(const file of ['send.php','retry.php','enquiries.php','review.php'])fs.copyFileSync('site/mail/'+file,mail+'/'+file);
fs.writeFileSync(mail+'/smtp.php',`<?php
function smtp_send($cfg,$to,$subject,$body,$email,$name) {
 if (!file_exists(__DIR__.'/accept')) throw new Exception('simulated outage');
 file_put_contents(__DIR__.'/fake',$body."\\n",FILE_APPEND);
}`);
fs.writeFileSync(mail+'/config.php',`<?php return ['private_dir'=>dirname(__DIR__,2).'/private','enquiry_key'=>str_repeat('t',40),'smtp_secure'=>'tls','to'=>['test@example.invalid'],'allowed_hosts'=>['127.0.0.1'],'max_per_hour'=>4];`);
const port=18000+Math.floor(Math.random()*12000),origin='http://127.0.0.1:'+port;
const server=spawn(php,[...args,'-S','127.0.0.1:'+port,'-t',root],{stdio:['ignore','ignore','pipe']});
let log='';server.stderr.on('data',s=>log+=s);
async function test(){
 const url=origin+'/mail/send.php';
 let token;
 for(let i=0;i<30;i++){
   try {const r=await fetch(url);token=(await r.json()).token;break} catch{await new Promise(r=>setTimeout(r,100))}
 }
 assert(token,log);
 const sample={token,name:'Test Guest',email:'test@example.invalid',type:'tour',tour:'london-in-3-days-tour',message:'Five guests',guests:'5',date:'2031-09-01'};
 async function post(values={},status=200,from=origin){
   const r=await fetch(url,{method:'POST',headers:{Origin:from},body:new URLSearchParams({...sample,...values})});
   const data=await r.json();assert.equal(r.status,status,JSON.stringify(data)+log);return data.reference;
 }
 await post({token:'bad'},403);await post({},403,'https://example.invalid');
 await new Promise(r=>setTimeout(r,2100));
 for(const invalid of [{type:'unknown'},{name:' '},{email:'bad'},{message:''},{guests:0},{date:'2030-02-30'},{tour:'unknown'},{extra:'x'}])await post(invalid,422);
 const ref=await post();assert.match(ref,/^TU-\d{4}-[A-F0-9]{10}$/);assert.equal(await post(),ref);
 assert(!fs.existsSync(mail+'/fake'));
 fs.writeFileSync(mail+'/accept','');
 const sql=code=>execFileSync(php,[...args,'-r',"$db=new PDO('sqlite:../private/enquiries.sqlite');"+code],{cwd:root,encoding:'utf8'});
 sql("$db->exec('UPDATE requests SET due=0');");
 execFileSync(php,[...args,mail+'/retry.php']);
 assert(fs.readFileSync(mail+'/fake','utf8').includes('London in 3 Days Tour'));
 const held=await post({website:'bot',message:'honeypot'});
 await post({message:'https://a.invalid https://b.invalid https://c.invalid'});
 await post({message:'Test school',type:'school',tour:''});
 await post({message:'over limit'},429);
 assert.equal(sql("echo $db->query(\"SELECT COUNT(*) FROM requests WHERE state='review'\")->fetchColumn();"),'2');
 assert.equal(sql("echo $db->query(\"SELECT COUNT(*) FROM requests WHERE state='sent' AND mail IS NULL\")->fetchColumn();"),'2');
 const review=(...opts)=>execFileSync(php,[...args,mail+'/review.php',...opts],{encoding:'utf8'});
 assert(review('list').includes(held));assert(review('show',held).includes('honeypot'));
 assert(review('release',held).includes('Queued'));
 console.log('PASS: validation, source, duplicate, outage, retry, review, rate limit and delivery cleanup');
}
test().catch(e=>{console.error(e,log.slice(-600));process.exitCode=1}).finally(()=>{server.kill();console.log('Isolated test data:',tmp)});
