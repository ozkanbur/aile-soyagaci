/* ==========================================================================
   AİLE KİTAPÇIĞI YAZDIRMA (print-book.js)
   Kalabalık aileler için okunur çıktı:
   - Genel bakış : kök çiftin her çocuğu bir sütun, alt kuşaklar alt alta (1 sayfa)
   - Kitapçık    : genel bakış + her çocuğun kendi aile sayfası
   - Tek aile    : seçilen kişinin aile sayfası
   - Ekran       : ekranda görünen ağaç (PrintManager)
   ========================================================================== */

const PrintBook = {
  MARGIN_MM: 6,
  PAPER: { A4: [297, 210], A3: [420, 297] },
  MIN_FONT_MM: 2.1,   // bundan küçük yazı okunmaz; aile sayfası bölünür
  MAX_FONT_MM: 4.6,

  /* ---------------- Veri ---------------- */

  buildIndex() {
    const people = Database.cache.people || {};
    const kids = {}, spouses = {}, parents = {};
    const add = (map, k, v) => {
      if (!map[k]) map[k] = [];
      if (!map[k].includes(v)) map[k].push(v);
    };
    Object.values(Database.cache.relationships || {}).forEach(r => {
      if (!people[r.from] || !people[r.to]) return;
      if (r.type === 'parent') { add(kids, r.from, r.to); add(parents, r.to, r.from); }
      else if (r.type === 'spouse') { add(spouses, r.from, r.to); add(spouses, r.to, r.from); }
    });
    const birth = id => people[id].birthDate || '9999';
    Object.values(kids).forEach(list => list.sort((a, b) => birth(a).localeCompare(birth(b))));
    this.ix = { people, kids, spouses, parents };
  },

  /** Kişinin ve eşlerinin çocukları (yaşa göre) */
  kidsOf(id) { return this.ix.kids[id] || []; },
  spousesOf(id) { return this.ix.spouses[id] || []; },

  /** Kişi + eşleri + tüm alt kuşak ve eşleri */
  members(id, out = new Set()) {
    if (out.has(id)) return out;
    out.add(id);
    this.spousesOf(id).forEach(s => out.add(s));
    const walk = pid => this.kidsOf(pid).forEach(k => {
      if (out.has('v:' + k)) return;
      out.add('v:' + k);
      out.add(k);
      this.spousesOf(k).forEach(s => out.add(s));
      walk(k);
    });
    walk(id);
    return new Set(Array.from(out).filter(x => !x.startsWith('v:')));
  },

  /** En çok kişiyi kapsayan, üstünde ebeveyn kaydı olmayan kişi */
  defaultRoot() {
    let best = null, size = -1;
    this.rootCandidates().forEach(id => {
      const n = this.members(id).size;
      if (n > size) { size = n; best = id; }
    });
    return best;
  },

  rootCandidates() {
    const seen = new Set();
    return Object.keys(this.ix.people).filter(id => {
      if ((this.ix.parents[id] || []).length || !this.kidsOf(id).length || seen.has(id)) return false;
      this.spousesOf(id).forEach(s => seen.add(s)); // eşi ayrıca listeleme
      return true;
    });
  },

  /* ---------------- Metin ---------------- */

  esc(s) { return Utils.escapeHtml(s); },
  upper(s) { return (s || '').toLocaleUpperCase('tr-TR'); },
  full(id) { return People.getFullName(this.ix.people[id]); },

  /**
   * Kişi + eşleri, HTML olarak. Soyadı yalnızca bir üstte yazandan (ctx) farklıysa
   * ve eşlerde tekrar etmeden yazılır: "Emine & Hasan Yılmaz"
   */
  couple(id, ctx, bold = true) {
    const all = [id].concat(this.spousesOf(id)).map(x => this.ix.people[x]);
    const labels = all.map((p, i) => {
      const next = all[i + 1];
      const show = p.lastName && p.lastName !== ctx && !(next && next.lastName === p.lastName);
      return this.esc(show ? `${p.firstName} ${p.lastName}` : p.firstName);
    });
    return { self: bold ? `<b>${labels[0]}</b>` : labels[0], rest: labels.slice(1).join(', ') };
  },

  years(id) {
    const p = this.ix.people[id];
    const b = (p.birthDate || '').slice(0, 4), d = (p.deathDate || '').slice(0, 4);
    if (d) return `${b || '?'}–${d}`;
    return b;
  },

  coupleTitle(id) {
    return [id].concat(this.spousesOf(id)).map(x => this.ix.people[x].firstName).join(' & ');
  },

  avatar(id, cls) {
    const p = this.ix.people[id];
    const initial = `<span>${this.esc(this.upper((p.firstName || '?').charAt(0)))}</span>`;
    const img = p.photoUrl ? `<img src="${this.esc(p.photoUrl)}" alt="" onerror="this.remove()">` : '';
    return `<i class="pb-av ${cls || ''} ${p.gender === 'female' ? 'f' : 'm'}">${initial}${img}</i>`;
  },

  /* ---------------- Sayfa parçaları ---------------- */

  coupleBox(id, cls) {
    return `<div class="pb-couple ${cls || ''}">${[id].concat(this.spousesOf(id)).map(x => `
      <div class="pb-person">${this.avatar(x, 'lg')}<div><b>${this.esc(this.full(x))}</b><small>${this.years(x)}</small></div></div>`).join('<em>&amp;</em>')}</div>`;
  },

  /** Alt kuşakları alt alta, girintili yazar */
  descend(id, withPhoto, depth = 0, path = []) {
    const list = this.kidsOf(id).filter(k => !path.includes(k));
    if (!list.length || depth > 6) return '';
    return `<ul>${list.map(k => {
      const c = this.couple(k, this.ix.people[id].lastName), y = this.years(k);
      return `<li><div class="pb-li">${withPhoto ? this.avatar(k, 'sm') : ''}<div>${c.self}${c.rest ? ` &amp; ${c.rest}` : ''}${y ? ` <small>${y}</small>` : ''}</div></div>${this.descend(k, withPhoto, depth + 1, path.concat(k))}</li>`;
    }).join('')}</ul>`;
  },

  page(title, sub, top, body, foot) {
    return `<section class="pb-page"><div class="pb-in">
      <header><h1>${this.esc(title)}</h1><p>${this.esc(sub)}</p></header>
      ${top}<div class="pb-trunk"></div>
      <div class="pb-grid">${body}</div>
    </div><footer><span>${this.esc(CONFIG.FAMILY_NAME)}</span><span>${this.esc(foot)}</span></footer></section>`;
  },

  /** Tek çocuklu üst kuşakları atlayıp dallanmanın başladığı kişiye iner */
  branchPoint(rootId) {
    const chain = [rootId];
    let cur = rootId;
    while (this.kidsOf(cur).length === 1 && this.kidsOf(this.kidsOf(cur)[0]).length && !chain.includes(this.kidsOf(cur)[0])) {
      cur = this.kidsOf(cur)[0];
      chain.push(cur);
    }
    return chain;
  },

  overviewPage(rootId, pageOf) {
    const chain = this.branchPoint(rootId);
    const heads = this.kidsOf(chain[chain.length - 1]);
    const top = chain.map(id => this.coupleBox(id, 'root')).join('<div class="pb-trunk"></div>');
    const cols = heads.map(h => {
      const c = this.couple(h, this.familySurname);
      return `<div class="pb-col"><div class="pb-head">${this.avatar(h, 'md')}${c.self}
        ${c.rest ? `<small>&amp; ${c.rest}</small>` : ''}<small>${this.years(h)}</small>
        ${pageOf[h] ? `<strong>→ sayfa ${pageOf[h]}</strong>` : ''}</div>${this.descend(h, false)}</div>`;
    }).join('');
    const n = this.members(rootId).size;
    return this.page(`${CONFIG.FAMILY_NAME} SOYAĞACI`, `${n} kişi · ${CONFIG.APP_SLOGAN}`, top, cols, this.today());
  },

  card(id, ctx) {
    const c = this.couple(id, ctx, false);
    return `<div class="pb-card"><div class="pb-avs">${[id].concat(this.spousesOf(id)).map(x => this.avatar(x, 'xl')).join('')}</div>
      <b>${c.self}${c.rest ? ` &amp; ${c.rest}` : ''}</b><small>${this.years(id)}</small>${this.descend(id, true)}</div>`;
  },

  familyPage(id, ids, part) {
    const par = this.ix.parents[id] || [];
    const sub = par.length ? `${par.map(x => this.full(x)).join(' & ')} ailesinden` : CONFIG.APP_SLOGAN;
    return this.page(`${this.upper(this.coupleTitle(id))} AİLESİ`, sub + (part ? ` · ${part}` : ''),
      this.coupleBox(id), ids.map(k => this.card(k, this.ix.people[id].lastName)).join(''), this.today());
  },

  today() {
    return new Date().toLocaleDateString('tr-TR', { year: 'numeric', month: 'long', day: 'numeric' });
  },

  /* ---------------- Sayfaya sığdırma ---------------- */

  /** Yazıyı sayfaya sığan en büyük boya getirir; sığan boyu (mm) döndürür */
  fit(section) {
    const inner = section.querySelector('.pb-in');
    const grid = section.querySelector('.pb-grid');
    const n = grid.children.length;
    const ok = () => inner.scrollHeight <= inner.clientHeight + 1 && inner.scrollWidth <= inner.clientWidth + 1;
    let best = { f: 0, c: Math.min(n, 9) };
    for (let c = Math.min(n, 12); c >= Math.max(1, Math.min(n, 3)); c--) {
      grid.style.setProperty('--cols', c);
      let lo = best.f, hi = this.MAX_FONT_MM;
      section.style.fontSize = (lo + 0.05) + 'mm';
      if (!ok()) continue;                    // bu sütun sayısı daha iyi olamaz
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2;
        section.style.fontSize = mid + 'mm';
        if (ok()) lo = mid; else hi = mid;
      }
      best = { f: lo, c };
    }
    grid.style.setProperty('--cols', best.c);
    section.style.fontSize = Math.max(best.f, 0.5) + 'mm';
    return best.f;
  },

  appendPage(root, html) {
    root.insertAdjacentHTML('beforeend', html);
    const el = root.lastElementChild;
    return { el, font: this.fit(el) };
  },

  /** Aile sayfasını ekler; yazı çok küçülecekse çocukları birden çok sayfaya böler */
  appendFamily(root, id) {
    const kids = this.kidsOf(id);
    for (let parts = 1; parts <= kids.length; parts++) {
      const size = Math.ceil(kids.length / parts);
      const made = [];
      for (let i = 0; i < kids.length; i += size) {
        const label = parts > 1 ? `${i / size + 1}. bölüm` : '';
        made.push(this.appendPage(root, this.familyPage(id, kids.slice(i, i + size), label)));
      }
      if (parts === kids.length || made.every(m => m.font >= this.MIN_FONT_MM)) return made.map(m => m.el);
      made.forEach(m => m.el.remove());
    }
    return [];
  },

  /** Çıktıyı #print-root içine kurar */
  build({ mode, paper, rootId, familyId }) {
    this.buildIndex();
    const [pw, ph] = this.PAPER[paper] || this.PAPER.A4;
    let root = document.getElementById('print-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'print-root';
      document.body.appendChild(root);
    }
    root.innerHTML = '';
    root.className = 'pb-root pb-measuring';
    root.style.width = (pw - this.MARGIN_MM * 2) + 'mm';
    root.style.height = 'auto';
    root.style.setProperty('--ph', (ph - this.MARGIN_MM * 2 - 0.6) + 'mm');

    const focus = mode === 'family' ? familyId : rootId;
    this.familySurname = (this.ix.people[focus] || {}).lastName || '';
    let overviewFont = this.MAX_FONT_MM;

    if (mode === 'family') {
      this.appendFamily(root, familyId);
    } else {
      const pageOf = {};
      const chain = this.branchPoint(rootId);
      const heads = this.kidsOf(chain[chain.length - 1]);
      if (mode === 'book') {
        const withKids = heads.filter(h => this.kidsOf(h).length);
        withKids.forEach(h => {
          pageOf[h] = root.children.length + 2;   // 1. sayfa genel bakış
          this.appendFamily(root, h);
        });
      }
      const ov = this.appendPage(root, this.overviewPage(rootId, pageOf));
      overviewFont = ov.font;
      root.insertBefore(ov.el, root.firstChild);
    }

    const pages = Array.from(root.children);
    if (pages.length > 1) {
      pages.forEach((p, i) => { p.querySelector('footer span:last-child').textContent = `${i + 1} / ${pages.length}`; });
    }

    let style = document.getElementById('print-page-style');
    if (!style) {
      style = document.createElement('style');
      style.id = 'print-page-style';
      document.head.appendChild(style);
    }
    style.textContent = `@page { size: ${paper} landscape; margin: ${this.MARGIN_MM}mm; }`;
    root.classList.remove('pb-measuring');
    return { pages: pages.length, overviewFont };
  },

  /* ---------------- Pencere ---------------- */

  openDialog() {
    this.buildIndex();
    const root = this.defaultRoot();
    if (!root) {   // hiç ebeveyn ilişkisi yoksa yalnızca ekran çıktısı anlamlı
      PrintManager.triggerPrint();
      return;
    }
    const opt = id => `<option value="${this.esc(id)}">${this.esc([id].concat(this.spousesOf(id)).map(x => this.full(x)).join(' & '))}</option>`;
    const rootSel = document.getElementById('print-root-select');
    rootSel.innerHTML = this.rootCandidates()
      .sort((a, b) => this.members(b).size - this.members(a).size).map(opt).join('');
    rootSel.value = root;

    const famSel = document.getElementById('print-family-select');
    const parentsList = Object.keys(this.ix.people).filter(id => this.kidsOf(id).length)
      .sort((a, b) => this.full(a).localeCompare(this.full(b), 'tr'));
    famSel.innerHTML = parentsList.map(opt).join('');
    const heads = this.kidsOf(this.branchPoint(root).slice(-1)[0]).filter(h => this.kidsOf(h).length);
    famSel.value = parentsList.includes(App.currentCenterPersonId) ? App.currentCenterPersonId : (heads[0] || root);

    this.updateDialog();
    Modal.open('#print-modal');
  },

  readDialog() {
    const pick = n => (document.querySelector(`input[name="${n}"]:checked`) || {}).value;
    return {
      mode: pick('print-mode'),
      paper: pick('print-paper'),
      rootId: document.getElementById('print-root-select').value,
      familyId: document.getElementById('print-family-select').value
    };
  },

  updateDialog() {
    const o = this.readDialog();
    const show = (id, on) => { document.getElementById(id).style.display = on ? '' : 'none'; };
    show('print-root-row', o.mode === 'overview' || o.mode === 'book');
    show('print-family-row', o.mode === 'family');
    show('print-paper-row', o.mode !== 'screen');

    let info = 'Yalnızca ekranda açık olan kartlar basılır.';
    if (o.mode !== 'screen') {
      const total = Object.keys(this.ix.people).length;
      const n = this.members(o.mode === 'family' ? o.familyId : o.rootId).size;
      info = `Bu çıktıda ${n} kişi yer alacak.`;
      if (o.mode !== 'family' && total > n) {
        info += ` Bu kökten gelmeyen ${total - n} kişi (örneğin eşlerin anne babaları) girmez; onlar için kökü değiştirin.`;
      }
      info += ' Yazdırma penceresinde yönü “Yatay” seçin.';
    }
    document.getElementById('print-info').textContent = info;
  },

  waitImages(root) {
    const loads = Array.from(root.querySelectorAll('img')).filter(i => !i.complete)
      .map(i => new Promise(res => { i.addEventListener('load', res); i.addEventListener('error', res); }));
    return Promise.race([Promise.all(loads), new Promise(res => setTimeout(res, 4000))]);
  },

  async start() {
    const o = this.readDialog();
    Modal.close('#print-modal');
    if (o.mode === 'screen') {
      PrintManager.triggerPrint();
      return;
    }
    try {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      const res = this.build(o);
      if (res.overviewFont < this.MIN_FONT_MM && o.paper === 'A4') {
        Utils.showToast('Aile çok kalabalık, genel bakış A4’te küçük kalabilir. A3 daha rahat okunur.', 'info');
      }
      await this.waitImages(document.getElementById('print-root'));
      document.body.classList.add('is-printing', 'is-printing-book');
      PrintManager.isPrepared = true;   // PrintManager kendi posterini üstüne kurmasın
      setTimeout(() => window.print(), 200);
    } catch (err) {
      console.error('Yazdırma hatası:', err);
      PrintManager.cleanup();
      Utils.showToast('Yazdırma hazırlanamadı: ' + err.message, 'error');
    }
  }
};
