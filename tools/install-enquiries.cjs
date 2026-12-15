// Run after a WordPress rebuild, or to refresh the central contact template.
const fs = require('node:fs');
const path = require('node:path');
process.chdir(path.join(__dirname,'..'));
const site = process.argv[2] || 'site';
const tours = JSON.parse(fs.readFileSync(site+'/assets/data/tours.json')).tours;
const template = fs.readFileSync('tools/enquiry.html','utf8').trim();
const css = '<link rel="stylesheet" href="/assets/js/enquiry.css">';
const js = '<script id="static-forms-js" src="/assets/js/static-forms.js?v=5" defer></script>';
const changes = new Map();
for (const {url} of [{url:'/contact/'}, ...tours]) {
  const file = site + url + 'index.html';
  let s = fs.readFileSync(file,'utf8');
  const contact = url === '/contact/';
  const slug = url.split('/')[2];
  if (!contact && !/^[\w-]+$/.test(slug)) throw Error(url);
  const content = contact ? template :
    '<a class="tu-link" href="/contact/?tour='+slug+'#enquiry">Enquire about this tour</a>' +
    '<p class="tu-note">Ask us about dates, prices and availability.</p>';
  const old = contact ? /<div class="wpcf7 no-js"[^]*?<\/form>\s*<\/div>|<section id="enquiry"[^]*?<\/section>/ :
    /(<div class="tour-book-form">)[^]*?(<\/div>\s*<div class="tour-custumer-support")/;
  if (!old.test(s)) throw Error('Check markup: '+file);
  s = s.replace(old, contact ? content : '$1'+content+'$2')
       .replace(/<script id="static-forms-js"[^>]*><\/script>/g,'')
       .replace(/<link rel="stylesheet" href="\/assets\/js\/enquiry.css">/g,'')
       .replace('</head>',css+'</head>');
  if (contact) s = s.replace('</body>',js+'</body>');
  if (!s.includes(content) || /<form[^>]*wpcf7/.test(s)) throw Error(file);
  changes.set(file,s);
}
for (const [file,s] of changes) fs.writeFileSync(file,s);
for (const file of ['assets/js/enquiry.css','assets/js/static-forms.js','assets/js/static-tour-filter.js',
    'mail/config.example.php','mail/enquiries.php','mail/send.php','mail/smtp.php','mail/retry.php','mail/review.php'])
  fs.copyFileSync('src/'+file,site+'/'+file);
console.log('Updated '+changes.size+' pages.');
