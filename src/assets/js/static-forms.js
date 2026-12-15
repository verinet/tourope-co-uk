(function () {
  'use strict';
  const form = document.getElementById('tu-form');
  if (!form) return;
  const fields = form.elements;
  const field = name => fields.namedItem(name);
  const status = document.getElementById('tu-status');
  const button = form.querySelector('button');
  const query = new URLSearchParams(location.search);
  const tour = query.get('tour');
  const type = field('type');
  const summary = document.getElementById('tu-tour');
  function report(text) {
    status.textContent = text;
    status.focus();
  }
  function update() {
    const travel = !['general', 'trade'].includes(type.value);
    const organisation = ['school','corporate','trade','group'].includes(type.value);
    for (const key of ['organisation','date','guests']) {
      const hide = key === 'organisation' ? !organisation : !travel;
      field(key).disabled = hide;
      field(key).parentElement.hidden = hide;
    }
    field('message').placeholder = ({
      transfer: 'Which airport, pick-up point and destination? How much luggage?',
      school: 'Tell us the age range, learning aims and preferred destinations.',
      hotel: 'Which area, how many nights and what room types?',
      trade: 'Tell us about your agency and how we could work together.'
    })[type.value] || 'Tell us about your plans or ask us a question.';
  }
  type.onchange = update;
  if (tour || query.get('type') === 'tour') type.value = 'tour';
  const source = document.referrer ? new URL(document.referrer) : null;
  field('source').value = source && source.origin === location.origin ? source.pathname : '/contact/';
  field('date').value = query.get('date') || '';
  const guests = query.get('guests');
  if (/^[1-9]\d{0,3}$/.test(guests)) field('guests').value = guests;
  if (query.get('keywords')) field('message').value = 'Please check availability for ' + query.get('keywords').slice(0,150) + '.';
  update();
  async function request(options) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(form.action, {cache:'no-store', signal:controller.signal, ...options});
      if (!response.headers.get('content-type')?.includes('application/json')) throw Error();
      return await response.json();
    } finally { clearTimeout(timer); }
  }
  async function prepare() {
    const data = await request({});
    if (!data.token) throw Error();
    field('token').value = data.token;
    button.disabled = false;
  }
  async function init() {
    if (tour) {
      try {
        const catalogue = await (await fetch('/assets/data/tours.json')).json();
        const item = catalogue.tours.find(t => t.url === '/tour/' + tour + '/');
        if (!item) throw Error();
        field('tour').value = tour;
        summary.textContent = 'Tour: ' + item.title;
      } catch {
        summary.textContent = 'Please include the tour name in your message.';
      }
      summary.hidden = false;
    }
    try { await prepare(); }
    catch { status.textContent = 'The form is temporarily unavailable. Please email us below.'; }
  }
  form.onsubmit = async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    status.textContent = 'Sending your enquiry…';
    try {
      const result = await request({method:'POST',body:new URLSearchParams(new FormData(form))});
      if (result.reference) {
        form.reset();
        form.hidden = true;
        report('Thank you. We’ve received your enquiry. Your reference is ' + result.reference + '.');
        return;
      }
      if (result.refresh) await prepare();
      report(result.message || 'Please check your details and try again.');
    } catch {
      report('We could not confirm receipt. Your details are still here. Please retry or email us below.');
    }
    button.disabled = false;
  };
  init();
})();
