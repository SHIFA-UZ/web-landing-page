const I18N = TRANSLATIONS;
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = document.documentElement, reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const store = { get: k => { try { return localStorage.getItem(k); } catch (_) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} } };
  const qp = new URLSearchParams(location.search); let lang = I18N[qp.get('lang')] ? qp.get('lang') : I18N[store.get('shifa-lang')] ? store.get('shifa-lang') : 'en';
  const has = k => k in I18N[lang] || k in I18N.en;
  const t = k => I18N[lang][k] ?? I18N.en[k] ?? k;
  const flat = k => t(k).replace(/<br\s*\/?>/g, ' ');
  const parts = k => t(k).split(/<br\s*\/?>/);
  const img = (n, alt, on) => `<img src="assets/images/screens/${n}.webp" class="${on ? 'on' : ''}" alt="${alt}" decoding="async">`;
  const check = '<svg width="20" height="20"><use href="#check"/></svg>';
  const FX = root.dataset.fx === 'plus';

  /* ---------- theme ---------- */
  const saved = qp.get('theme') || store.get('shifa-theme'); if (saved === 'dark' || saved === 'light') root.dataset.theme = saved;
  $('#theme-toggle').addEventListener('click', () => {
    const cur = root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    root.dataset.theme = cur === 'dark' ? 'light' : 'dark'; store.set('shifa-theme', root.dataset.theme); delete root.dataset.vt; });

  /* ---------- phones that cycle through real screens ---------- */
  $$('.phone[data-cycle]').forEach(ph => {
    const names = ph.dataset.cycle.split(',');
    ph.innerHTML = '<span class="frame"><span class="scr">' + names.map((n, i) => img(n, ph.dataset.alt, i === 0)).join('') + '</span></span>';
    if (names.length < 2 || reduce) return;
    let i = 0; const imgs = $$('img', ph);
    setInterval(() => { if (!ph.offsetParent) return; imgs[i].classList.remove('on'); i = (i + 1) % imgs.length; imgs[i].classList.add('on'); }, 3200);
  });

  /* ---------- feature showcase with autoplay ---------- */
  const SETS = { p: { alt: 'Shifa patient app: ', cls: '', ns: 'patients', items: [['booking', 'p-book'], ['video', 'p-video'], ['records', 'p-docs'], ['chat', 'p-ai'], ['reminders', 'p-remind'], ['aireports', 'p-report']] },
                 d: { alt: 'Shifa doctor app: ', cls: ' is-doc', ns: 'doctors', items: [['patients', 'd-patients'], ['analytics', 'd-analytics'], ['prescription', 'd-rx'], ['video', 'd-video'], ['ehr', 'd-ehr'], ['calendar', 'd-cal']] } };
  const shows = {};
  for (const [key, set] of Object.entries(SETS)) {
    const el = $('#show-' + key), K = (it, f) => `${set.ns}.${it[0]}.${f}`;
    el.innerHTML = `<div class="tabs" role="tablist">${set.items.map((it, i) => `<button role="tab" id="tab-${key}-${i}" aria-selected="${i === 0}" tabindex="${i ? -1 : 0}"></button>`).join('')}</div>
      <div class="show-stage"><div class="disc"></div><div class="phone${set.cls}"><span class="frame"><span class="scr">${set.items.map((it, i) => img(it[1], set.alt + it[0], i === 0)).join('')}</span></span></div></div>
      <div class="show-copy" role="tabpanel"></div>`;
    const tabs = $$('[role=tab]', el), imgs = $$('img', el), copy = $('.show-copy', el);
    let cur = 0, timer, paused = false;
    const fill = i => { const it = set.items[i]; copy.innerHTML = `<h3>${flat(K(it, 'heading'))}</h3><ul>${['b1', 'b2', 'b3'].filter(b => has(K(it, b))).map(b => `<li>${check}<span>${t(K(it, b))}</span></li>`).join('')}</ul>`; };
    const labels = () => { tabs.forEach((tb, i) => tb.textContent = flat(K(set.items[i], 'label'))); fill(cur); };
    const arm = () => { clearTimeout(timer); tabs.forEach(x => x.classList.remove('run')); if (reduce || paused || !el.offsetParent) return; void tabs[cur].offsetWidth; tabs[cur].classList.add('run'); timer = setTimeout(() => pick((cur + 1) % tabs.length), 5000); };
    const pick = i => { cur = i;
      tabs.forEach((x, j) => { x.setAttribute('aria-selected', j === i); x.tabIndex = j === i ? 0 : -1; });
      imgs.forEach((im, j) => im.classList.toggle('on', j === i));
      copy.classList.add('swap'); setTimeout(() => { fill(i); copy.classList.remove('swap'); }, reduce ? 0 : 180);
      if (innerWidth < 1000 && el.offsetParent) tabs[i].parentElement.scrollTo({ left: tabs[i].offsetLeft - 20, behavior: 'smooth' });
      arm(); };
    tabs.forEach((x, i) => { x.addEventListener('click', () => { paused = true; pick(i); });
      x.addEventListener('keydown', e => { const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (!d) return; e.preventDefault(); paused = true; const n = (i + d + tabs.length) % tabs.length; pick(n); tabs[n].focus(); }); });
    if (FX && !reduce && matchMedia('(min-width:1101px) and (min-height:700px)').matches) { const blk = el.closest('.blk'); blk.classList.add('scrolly'); paused = true; let tick = false;
      const span = () => blk.offsetHeight - innerHeight;
      addEventListener('scroll', () => { if (tick || !el.offsetParent) return; tick = true; requestAnimationFrame(() => { tick = false; if (span() <= 0) return;
        const p = Math.min(.999, Math.max(0, -blk.getBoundingClientRect().top / span())), i = Math.floor(p * tabs.length); if (i !== cur) pick(i); }); }, { passive: true });
      tabs.forEach((x, i) => x.addEventListener('click', () => window.scrollTo({ top: blk.getBoundingClientRect().top + scrollY + span() * (i + .5) / tabs.length, behavior: 'smooth' }))); }
    shows[key] = { arm, labels };
  }

  /* ---------- pricing + testimonials (rendered from the tables) ---------- */
  const renderTickets = () => { const f = (p, n) => Array.from({ length: n }, (_, i) => `<li>${check}<span>${t(`pricing.${p}.f${i + 1}`)}</span></li>`).join('');
    const price = p => `${lang === 'en' ? t(`pricing.${p}.currency`) + t(`pricing.${p}.amount`) : t(`pricing.${p}.amount`) + ' ' + t(`pricing.${p}.currency`)}<small>${t(`pricing.${p}.period`)}</small>`;
    $('#tickets').innerHTML = [['', 'basic', t('pricing.basic.name'), '', f('basic', 5), price('basic')],
      [' pro', 'pro', `${t('pricing.pro.name')} <span class="pill">${t('pricing.pro.badge')}</span>`, '', f('pro', 9), price('pro')],
      ['', 'enterprise', t('pricing.enterprise.name'), `<p class="soft" style="max-width:44em">${t('pricing.enterprise.banner')}</p>`, f('enterprise', 9), t('pricing.enterprise.amount')]]
      .map(x => `<article class="ticket${x[0]} in" data-r><div class="main"><h3>${x[2]}</h3>${x[3]}<ul>${x[4]}</ul></div><div class="stub"><p class="price">${x[5]}</p><a class="btn" href="#about" data-go="about" data-scroll="contact">${t(`pricing.${x[1]}.cta`)}</a></div></article>`).join(''); };
  const LOGOS = ['c-dr_mamurov', 'c-bellodente', 'c-billur_dent', 'c-safina_dent'];
  const renderQuotes = () => { $('#quotes').innerHTML = LOGOS.map((l, i) => `<figure class="quote in" data-r><blockquote>${t(`testimonials.q${i + 1}.text`)}</blockquote><figcaption><img src="assets/images/clinics/${l.slice(2)}.webp" width="200" height="200" loading="lazy" alt=""><span><b>${t(`testimonials.q${i + 1}.name`)}</b><span class="soft">${t(`testimonials.q${i + 1}.clinic`)}</span></span></figcaption></figure>`).join(''); };

  /* ---------- live booking ---------- */
  const SLOTS = ['09:30', '10:30', '11:00', '11:30', '13:00', '13:30', '14:00', '14:30'];
  const BASE = [['09:10', 'Jasur Karimov', 'clinic', 'r1', 'now'], ['10:00', 'Malika Yusupova', 'video', 'r2', 'confirmed'], ['12:00', 'Shahlo Mirzayeva', 'clinic', 'r3', 'confirmed'], ['16:00', 'Otabek Qodirov', 'clinic', 'r4', 'confirmed']];
  let booked = null, type = 'clinic', confirmTimer;
  const rowsEl = $('#rows'), slotsEl = $('#slots'), note = $('#patient-note');
  const renderRows = () => { const all = booked ? [...BASE, booked].sort((a, b) => a[0].localeCompare(b[0])) : BASE;
    rowsEl.innerHTML = all.map(r => `<div class="row${r[5] ? ' new' : ''}" style="view-transition-name:${r[5] ? 'newrow' : 'r' + r[0].replace(':', '')}"><time>${r[0]}</time><div><b>${r[1]}</b><span class="d">${t('demo.' + r[2])} · ${t('demo.' + r[3])}</span></div><span class="tag">${t('demo.' + r[4])}</span></div>`).join('');
    $('#kpi-visits').textContent = all.length;
    note.textContent = booked ? t('demo.booked').replace('{t}', booked[0]) : t('demo.pick'); };
  const vt = fn => (document.startViewTransition && !reduce) ? document.startViewTransition(fn) : fn();
  slotsEl.innerHTML = SLOTS.map(s => `<button id="slot-${s.replace(':', '')}" aria-pressed="false">${s}</button>`).join('');
  slotsEl.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return;
    clearTimeout(confirmTimer); booked = [b.textContent, 'Malika Rahimova', type, 'new', 'requested', true];
    $$('button', slotsEl).forEach(x => x.setAttribute('aria-pressed', x === b));
    root.dataset.vt = 'inpage'; vt(renderRows);
    confirmTimer = setTimeout(() => { booked[4] = 'confirmed'; renderRows(); }, 1400); });
  const types = { clinic: $('#type-clinic'), video: $('#type-video') };
  for (const [k, b] of Object.entries(types)) b.addEventListener('click', () => { type = k; Object.values(types).forEach(x => x.setAttribute('aria-pressed', x === b)); if (booked) { booked[2] = k; renderRows(); } });

  /* ---------- Shifa AI chat: cycles the site's three examples ---------- */
  const q = $('#chat-q'), a = $('#chat-a'); let chatN = 1, chatT, chatI, chatLoop;
  const play = animate => { clearTimeout(chatT); clearInterval(chatI); q.textContent = t(`ai.widget.msg${chatN}.user`);
    const words = t(`ai.widget.msg${chatN}.ai`).split(' ').map(w => `<span class="w${animate ? '' : ' on'}">${w}</span>`).join(' ');
    if (!animate) { a.innerHTML = words; return; }
    a.innerHTML = '<span class="dots"><i></i><i></i><i></i></span>';
    chatT = setTimeout(() => { a.innerHTML = words; const ws = $$('.w', a); let i = 0; chatI = setInterval(() => { if (i >= ws.length) return clearInterval(chatI); ws[i++].classList.add('on'); }, 40); }, 900); };
  const startChat = () => { if (chatLoop || reduce) return; play(true); chatLoop = setInterval(() => { if (!a.offsetParent) return; chatN = chatN % 3 + 1; play(true); }, 9000); };

  /* ---------- future: twin hotspots, proposal, loop ---------- */
  const dots = $$('#twin .dot'), hots = $$('#twin .hot'), loop = $$('#loop li'); let hi = 0, li = 0, propKey = null;
  if (!reduce) setInterval(() => { if (!$('#twin').offsetParent) return;
    hi = (hi + 1) % 3; dots.forEach((d, i) => d.classList.toggle('on', i === hi)); hots.forEach((h, i) => h.classList.toggle('on', i === hi));
    }, 2400);
  const nodes = $$('#ring .node'); let loopHold = 0;
  const setLoop = i => { li = i; loop.forEach((l, k) => l.classList.toggle('on', k === i)); nodes.forEach((n, k) => { n.classList.toggle('on', k === i); n.classList.toggle('done', k < i); }); $('#ring').style.setProperty('--p', (i + 1) / 5); };
  [...loop, ...nodes].forEach((el, k) => el.addEventListener('click', () => { loopHold = Date.now() + 12000; setLoop(k % 5); }));
  if (!reduce) setInterval(() => { if ($('#ring').offsetParent && Date.now() > loopHold) setLoop((li + 1) % 5); }, 3600);
  $$('.prop-btns button').forEach(b => b.addEventListener('click', () => { propKey = b.dataset.s; $('#prop-status').textContent = t(propKey); }));

  /* ---------- contact form (prototype) ---------- */
  let formKey = null;
  $('#contact-form').addEventListener('submit', e => { e.preventDefault(); const ok = e.target.checkValidity(); formKey = ok ? 'contact.form.proto' : 'contact.form.invalid';
    $('#form-msg').textContent = t(formKey); $('#form-msg').style.color = ok ? '' : 'var(--error)'; });

  /* ---------- motion-plus: next-page bands, pointer tilt ---------- */
  const NAVKEY = { home: 'nav.product', patients: 'ai.patients', doctors: 'ai.doctors', future: 'nav.future', pricing: 'nav.pricing', about: 'nav.contact' };
  const SEQ = ['home', 'patients', 'doctors', 'future', 'pricing', 'about'];
  if (FX) SEQ.forEach((id, i) => { const nx = SEQ[(i + 1) % SEQ.length]; $('#p-' + id).insertAdjacentHTML('beforeend', `<a class="next" href="#${nx}" data-go="${nx}"><span class="wrap" style="display:block"><small data-i18n="nav.next"></small><b><span data-i18n="${NAVKEY[nx]}"></span><svg><use href="#arrow"/></svg></b></span></a>`); });
  if (FX && !reduce && matchMedia('(hover:hover) and (pointer:fine)').matches) $$('.hero-art,.show-stage').forEach(st => { const fr = () => $('.frame', st);
    st.addEventListener('pointermove', e => { const f = fr(); if (!f) return; const r = st.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5; f.style.transform = `perspective(900px) rotateY(${x * 14}deg) rotateX(${-y * 10}deg)`; });
    st.addEventListener('pointerleave', () => { const f = fr(); if (f) f.style.transform = ''; }); });

  /* ---------- legal pages ---------- */
  const renderLegal = () => { const secs = [], toc = [];
    for (let n = 1; n <= 20; n++) { const g = f => has(`privacy.s${n}.${f}`) ? t(`privacy.s${n}.${f}`) : ''; if (!g('heading')) continue;
      const body = g('body'); toc.push(`<a href="#privacy" data-anchor="pv-${n}">${g('heading')}</a>`);
      secs.push(`<section id="pv-${n}"><h2>${g('heading')}</h2>${g('intro') && `<p>${g('intro')}</p>`}${body && (/<(p|h3|ul)[ >]/.test(body) ? body : `<p>${body}</p>`)}${g('items') && `<ul>${g('items')}</ul>`}${g('outro') && `<p>${g('outro')}</p>`}</section>`); }
    $('#legal-doc').innerHTML = `<p class="lede">${t('privacy.lead')}</p>` + secs.join(''); $('#legal-toc').innerHTML = toc.join(''); };
  document.addEventListener('click', e => { const a = e.target.closest('[data-anchor]'); if (!a) return; e.preventDefault(); e.stopPropagation();
    $$('.toc a').forEach(x => x.classList.toggle('on', x === a)); document.getElementById(a.dataset.anchor)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); });
  document.addEventListener('click', e => { const a = e.target.closest('a[data-page]'); if (!a) return; e.preventDefault(); go(a.dataset.page, null, e); });

  /* ---------- i18n ---------- */
  const applyLang = () => { root.lang = lang;
    $$('[data-i18n]').forEach(el => { const p = el.dataset.part; el.innerHTML = p === undefined ? t(el.dataset.i18n) : (parts(el.dataset.i18n)[+p] ?? ''); });
    $$('[data-i18n-lines]').forEach(el => { let ls = parts(el.dataset.i18nLines); if (el.dataset.part !== undefined) ls = [ls[+el.dataset.part] ?? ls[0]];
      el.innerHTML = ls.map(l => `<span class="ln"><span>${l}</span></span>`).join(''); });
    $$('[data-i18n-ph]').forEach(el => el.placeholder = t(el.dataset.i18nPh));
    $$('[data-i18n-aria]').forEach(el => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
    $$('.lang button').forEach(b => b.setAttribute('aria-pressed', b.dataset.lang === lang));
    renderTickets(); renderQuotes(); renderLegal(); renderRows(); shows.p.labels(); shows.d.labels(); play(false);
    if (propKey) $('#prop-status').textContent = t(propKey); if (formKey) $('#form-msg').textContent = t(formKey); };
  $$('.lang button').forEach(b => b.addEventListener('click', () => { lang = b.dataset.lang; store.set('shifa-lang', lang); applyLang(); }));

  /* ---------- entrances ---------- */
  const io = 'IntersectionObserver' in window && !reduce ? new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; e.target.classList.add('in'); io.unobserve(e.target);
    if (e.target.querySelector('#chat')) startChat(); }), { rootMargin: '0px 0px -10% 0px', threshold: 0.06 }) : null;
  const armPage = page => $$('.blk', page).forEach(b => { $$('[data-r]', b).forEach((el, i) => el.style.setProperty('--i', Math.min(i, 6))); if (io) { b.classList.remove('in'); io.observe(b); } else b.classList.add('in'); });

  /* ---------- router ---------- */
  const ORDER = ['home', 'patients', 'doctors', 'future', 'pricing', 'about', 'privacy', 'delete-account']; let current = null;
  const show = (id, scrollTo) => { current = id;
    $$('.page').forEach(p => p.classList.toggle('is-active', p.id === 'p-' + id));
    $$('.links a').forEach(l => l.dataset.go === id ? l.setAttribute('aria-current', 'page') : l.removeAttribute('aria-current'));
    const tg = scrollTo && document.getElementById(scrollTo); tg ? tg.scrollIntoView() : window.scrollTo(0, 0);
    const cl = $('.links a[aria-current]'), lk = $('.links'); if (cl && lk.scrollWidth > lk.clientWidth) lk.scrollLeft = cl.offsetLeft - lk.clientWidth / 2 + cl.offsetWidth / 2;
    armPage($('#p-' + id)); if (id === 'patients') shows.p.arm(); if (id === 'doctors') shows.d.arm(); };
  const go = (id, scrollTo, ev, fromPop) => {
    if (!ORDER.includes(id)) id = 'home';
    if (id === current) { const tg = scrollTo && document.getElementById(scrollTo); tg ? tg.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }) : window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }); return; }
    root.dataset.nav = ORDER.indexOf(id) < ORDER.indexOf(current) ? 'back' : 'fwd'; delete root.dataset.vt;
    if (ev) { root.style.setProperty('--cx', ev.clientX + 'px'); root.style.setProperty('--cy', ev.clientY + 'px'); }
    if (!fromPop) try { current ? history.pushState(null, '', '#' + id) : history.replaceState(null, '', '#' + id); } catch (_) {}
    (document.startViewTransition && !reduce && current) ? document.startViewTransition(() => show(id, scrollTo)) : show(id, scrollTo);
  };
  document.addEventListener('click', e => { const l = e.target.closest('[data-go]'); if (!l) return; e.preventDefault(); go(l.dataset.go, l.dataset.scroll, e); });
  addEventListener('hashchange', () => go(location.hash.slice(1), null, null, true));
  addEventListener('popstate', () => go(location.hash.slice(1) || 'home', null, null, true));
  applyLang();
  go(location.hash.slice(1) || 'home');
})();
