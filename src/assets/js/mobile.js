// The original theme calls goto_menu on narrow initial loads only.
(function ($) {
  'use strict';
  const narrow = matchMedia('(max-width: 991px)');
  function setup(menu) {
    if (menu.dataset.responsive) return;
    menu.dataset.responsive = 'true';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'menu-collapse-btn';
    toggle.setAttribute('aria-controls', menu.id);
    toggle.append(document.createElement('span'));
    menu.before(toggle);
    const overlay = document.getElementById('menu-overlay');
    const groups = [];
    menu.querySelectorAll('li.menu-item-has-children').forEach((li, index) => {
      const link = li.querySelector(':scope > a');
      const sub = li.querySelector(':scope > ul');
      if (!link || !sub) return;
      sub.id ||= 'tu-panel-' + index;
      const arrow = document.createElement('button');
      arrow.className = 'menu-icon-arrow';
      arrow.type = 'button';
      arrow.setAttribute('aria-label', link.textContent.trim() + ' submenu');
      arrow.setAttribute('aria-controls', sub.id);
      li.append(arrow);
      function expand(open) {
        sub.hidden = narrow.matches && !open;
        arrow.classList.toggle('expanded', open);
        arrow.setAttribute('aria-expanded', String(open));
        if (narrow.matches) link.setAttribute('aria-expanded', String(open));
        else link.removeAttribute('aria-expanded');
      }
      arrow.onclick = () => expand(sub.hidden);
      if (link.getAttribute('href') === '#') link.addEventListener('click', event => {
        if (narrow.matches) { event.preventDefault(); expand(sub.hidden); }
      });
      groups.push(expand);
    });
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'tu-close';
    close.textContent = 'Close menu ×';
    const row = document.createElement('li');
    row.className = 'tu-close-row';
    row.append(close);
    menu.prepend(row);
    function display(open) {
      menu.classList.toggle('collapsed', narrow.matches);
      menu.classList.toggle('menu-opened', open);
      document.body.classList.toggle('mobile-menu-open', open);
      toggle.classList.toggle('active-btn', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      if (open) { menu.scrollTop = 0; close.focus({preventScroll:true}); }
      else groups.forEach(set => set(false));
    }
    function dismiss() { display(false); toggle.focus({preventScroll:true}); }
    toggle.onclick = () => display(!menu.classList.contains('menu-opened'));
    close.onclick = dismiss;
    overlay?.addEventListener('click', dismiss);
    document.addEventListener('keydown', e => {
      if (!menu.classList.contains('menu-opened')) return;
      if (e.key === 'Escape') dismiss();
      if (e.key === 'Tab') {
        const items = [...menu.querySelectorAll('a,button')].filter(el => el.offsetWidth);
        const last = items[items.length-1];
        if (e.shiftKey && document.activeElement === close) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); close.focus(); }
      }
    });
    narrow.addEventListener('change', () => display(false));
    display(false);
  }
  if ($) $.fn.goto_menu = function () { return this.each(function () { setup(this); }); };
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.theme-primary-menu').forEach(setup);
    const search = document.getElementById('theme-search-btn');
    search?.setAttribute('aria-label', 'Search the site');
    search?.addEventListener('click', () => {
      if (narrow.matches) document.querySelector('#theme-search-form input[type="search"],#theme-search-form input[type="text"]')?.focus();
    });
    for (const [id,label] of Object.entries({'i-dest':'Destination or tour','place-search-time':'Preferred date','i-guest':'Guests','tour-list-keyword-field':'Tour keywords','tl-dropdown-sortby':'Sort tours'})) {
      document.getElementById(id)?.setAttribute('aria-label',label);
    }
    const filters = document.getElementById('tl-filter-form');
    const title = document.querySelector('.tl-sidebar-title');
    if (filters && title) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tu-filters';
      button.setAttribute('aria-controls', filters.id);
      title.after(button);
      function reveal(open) {
        filters.hidden = narrow.matches && !open;
        button.textContent = filters.hidden ? 'Search & filter tours  +' : 'Hide filters  −';
        button.setAttribute('aria-expanded',String(!filters.hidden));
      }
      button.onclick = () => reveal(filters.hidden);
      const done = document.createElement('button');
      done.type = 'button';
      done.className = 'tu-filters';
      done.textContent = 'View results';
      filters.after(done);
      done.onclick = () => {
        reveal(false);
        button.focus({preventScroll:true});
        button.scrollIntoView({block:'start'});
      };
      narrow.addEventListener('change', () => reveal(false));
      reveal(false);
      filters.parentElement.classList.add('tu-ready');
    }
    const link = document.querySelector('.tour-book-form .tu-link');
    const heading = document.querySelector('.tour-title-box .tour-title');
    if (heading && link) {
      const shortcut = link.cloneNode(true);
      shortcut.className = 'tu-enquire';
      heading.after(shortcut);
    }
  });
})(window.jQuery);
