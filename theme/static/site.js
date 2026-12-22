// Menu, e-mail addresses, publication filters.
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];

  const burger = $('.burger');
  burger.addEventListener('click', () => burger.setAttribute('aria-expanded', burger.parentNode.classList.toggle('open')));
  addEventListener('keydown', e => { if (e.key === 'Escape' && burger.parentNode.classList.contains('open')) { burger.click(); burger.focus(); } });

  // Addresses are written backwards in the page, out of reach of most harvesters.
  for (const a of $$('[data-mail]')) {
    const mail = [...a.dataset.mail].reverse().join('');
    a.href = 'mailto:' + mail;
    if (a.classList.contains('show')) a.textContent = mail;
  }

  const q = $('#q');
  if (!q) return;
  const who = $('#who'), clear = $('#clear'), count = $('#count'), noun = $('#noun'), bars = $$('.bars button');
  const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[øØ]/g, 'o').replace(/[‐–-]/g, ' ').toLowerCase();
  const years = $$('section.year').map(el => ({ el, year: el.dataset.year, papers: $$('li', el).map(li => ({ li, who: li.dataset.who.split(' '), text: fold(li.textContent) + ' ' + el.dataset.year })) }));
  let year = '';

  function filter() {
    const words = fold(q.value).split(/\s+/).filter(Boolean);
    let n = 0;
    for (const y of years) {
      let any = 0;
      for (const p of y.papers) {
        const match = (!who.value || p.who.includes(who.value)) && words.every(w => p.text.includes(w));
        any += match;
        p.li.hidden = !match;
      }
      const shown = any && (!year || y.year === year);
      y.el.hidden = !shown;
      if (shown) n += any;
      const b = bars.find(b => b.dataset.year === y.year);
      b.style.setProperty('--h', any / filter.top);
      b.firstChild.textContent = any || '';
      b.setAttribute('aria-pressed', y.year === year);
    }
    count.textContent = n;
    noun.textContent = n > 1 || !n && !SQ.fr ? noun.dataset.many : noun.dataset.one;
    $('#none').hidden = n > 0;
    clear.hidden = !(q.value || who.value || year);
    const s = new URLSearchParams();
    if (q.value) s.set('q', q.value);
    if (who.value) s.set('who', who.value);
    if (year) s.set('year', year);
    history.replaceState(null, '', (String(s) ? '?' + s : location.pathname) + (String(s) ? '' : location.hash));
  }
  filter.top = Math.max(...years.map(y => y.papers.length));

  q.addEventListener('input', filter);
  who.addEventListener('change', filter);
  for (const b of bars) b.addEventListener('click', () => { year = year === b.dataset.year ? '' : b.dataset.year; filter(); });
  clear.addEventListener('click', () => { q.value = who.value = year = ''; filter(); q.focus(); });
  const start = new URLSearchParams(location.search);
  q.value = start.get('q') || ''; who.value = start.get('who') || ''; year = start.get('year') || '';
  if (who.selectedIndex < 0) who.value = '';
  if (location.search) filter();

  let bib;
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-bib]');
    if (!b) return;
    bib ??= await (await fetch(SQ.bib)).text();
    const from = bib.search(new RegExp('^@\\w+\\{' + b.dataset.bib + ',', 'm'));
    const entry = bib.slice(from, bib.indexOf('\n}', from) + 2);
    await navigator.clipboard.writeText(entry.replace(/(title\s*= )\{(.*)\},/, '$1{{$2}},'));
    const label = b.textContent;
    b.textContent = SQ.copied;
    setTimeout(() => { b.textContent = label; }, 1600);
  });
})();
