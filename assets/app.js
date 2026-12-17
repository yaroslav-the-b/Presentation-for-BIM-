/* ══════════════════════════════════════════════════════════════
   app.js — навигация по презентации, интерфейс, загрузка модели
   ══════════════════════════════════════════════════════════════ */
import { Viewer, PALETTE } from './viewer.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const shade = (hex, k = .8) => '#' + hex.replace('#','').match(/../g).map(h => Math.max(0, Math.round(parseInt(h, 16) * k)).toString(16).padStart(2, '0')).join('');
const fmt = (n) => Math.round(n).toLocaleString('ru-RU').replace(/,/g, ' ');
const fmt2 = (n) => n.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });


/* ─────────────────────── deck ─────────────────────── */
const deck = $('#deck');
const slides = $$('.slide');
const dotsBox = $('#dots');
const hudNum = $('#hudNum');
const hudTotal = $('#hudTotal');
const progressBar = $('#progressBar');
let cur = -1;
let locked = false;

slides.forEach((s, i) => {
  const b = document.createElement('button');
  b.className = 'dot';
  b.innerHTML = `<span>${s.dataset.title || ''}</span><i></i>`;
  b.addEventListener('click', () => go(i));
  dotsBox.appendChild(b);
});

function go(i) {
  i = Math.max(0, Math.min(slides.length - 1, i));
  if (i === cur) return;
  const prev = cur;
  cur = i;
  locked = true;
  setTimeout(() => { locked = false; }, 900);

  slides.forEach((s, k) => {
    s.classList.toggle('is-active', k === i);
    s.classList.toggle('is-past', k < i);
  });
  deck.style.transform = `translate3d(${-i * 100}vw,0,0)`;

  $$('.dot', dotsBox).forEach((d, k) => d.classList.toggle('on', k === i));
  hudNum.textContent = String(i + 1).padStart(2, '0');
  if (hudTotal) hudTotal.textContent = String(slides.length).padStart(2, '0');
  document.body.dataset.slide = i;
  progressBar.style.width = `${((i + 1) / slides.length) * 100}%`;

  onSlide(i, prev);
}

function onSlide(i, prev) {
  // видео ставим на паузу, когда уходим со слайда
  const vid = $('#vizVideo');
  if (vid && !vid.hidden && !slides[i].classList.contains('slide--video')) vid.pause();
  // ...и запускаем без звука, когда слайд открыт
  if (vid && slides[i].classList.contains('slide--video') && vid.getAttribute('src')) {
    vid.muted = true;
    const pr = vid.play();
    if (pr && pr.catch) pr.catch(() => {});
  }

  const hudEl = $('.hud');
  if (hudEl) {
    const quiet = /slide--(hero|viewer|end|video)/.test(slides[i].className);
    hudEl.style.display = quiet ? 'none' : '';
  }

  if (!viewer || !viewer.loaded) return;
  const stage = slides[i].querySelector('[data-stage]');
  if (stage) {
    viewer.attach(stage);
    viewer.active = true;
    const kind = stage.dataset.stage;
    if (kind !== 'rebar' && viewer.rebarSolo) { viewer.restoreAll(); syncLayers(); }
    if (kind === 'hero' || kind === 'end') viewer.setSlabTranslucent(false);
    if (kind === 'hero') {
      viewer.frame('hero', prev === -1);
      viewer.setAutoRotate(true);
      viewer.mode = 'hero';
    } else if (kind === 'end') {
      viewer.setAutoRotate(true);
      viewer.frame('hero', true);
      viewer.mode = 'hero';
    } else if (kind === 'rebar') {
      if (!viewer.rebarSolo) viewer.showRebar();
      applyRebarView(0, true);
      syncLayers();
    } else {
      if (viewer.rebarSolo) { viewer.restoreAll(); syncLayers(); }
      viewer.setSlabTranslucent(false);
      viewer.setAutoRotate(userRotate);
      viewer.resize();
      viewer.frame('iso', true);          // одинаковый вид при любом входе на слайд
      viewer.mode = 'viewer';
    }
  } else {
    viewer.active = true;
    setTimeout(() => { if (cur !== i || !slides[cur].querySelector('[data-stage]')) viewer.active = false; }, 1000);
  }
  setTimeout(() => viewer.resize(), 60);
  setTimeout(() => viewer.resize(), 950);
}

/* ─────────── виды на слайде армирования ─────────── */
const REBAR_VIEWS = [
  {
    kicker: 'Армирование · 1–2 уровень',
    title: 'Армирование<br>1–2 уровня',
    body: 'Стены ядра прозрачные, перекрытия и лестницы скрыты. В кадре — арматура стен ядра и армирование по площади на отметках 0,000 … +8,000. Модель вращается вокруг оси башни.',
    hint: 'Видимая полоса ограничена отметками 0,000 … +8,000'
  },
  {
    kicker: 'Армирование · ростверк',
    title: 'Армирование<br>фундамента',
    body: 'Сваи, ростверк и фундаментная плита: каркасы свай до −22,900, нижняя и верхняя сетки плиты на −8,000, усиление под колонны. Бетон показан полупрозрачным, закладные детали и крепёж скрыты.',
    hint: 'Видимая полоса ограничена отметками −22,900 … −3,900'
  }
];
let rebarView = 0;

function applyRebarView(k, drive) {
  k = Math.max(0, Math.min(REBAR_VIEWS.length - 1, k));
  rebarView = k;
  const d = REBAR_VIEWS[k];
  const t = $('#rebarTitle'), b = $('#rebarBody'), h = $('#rebarHint');
  if (t) t.innerHTML = d.title;
  if (b) b.textContent = d.body;
  if (h) h.textContent = d.hint;
  const kick = slides[4] && slides[4].querySelector('.slide-head .dim:last-child');
  if (kick) kick.textContent = d.kicker;
  $$('.rebar-tab').forEach((el, i) => {
    const on = i === k;
    el.classList.toggle('is-on', on);
    el.style.background = on ? '#2f5a86' : '#f1f4f7';
    const bb = el.querySelector('b'), ss = el.querySelector('span');
    if (bb) bb.style.color = on ? '#ffffff' : '#1d2733';
    if (ss) { ss.style.color = on ? 'rgba(255,255,255,.78)' : '#8a959f'; }
    el.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  if (drive && viewer && viewer.loaded) viewer.setRebarView(k);
}

$$('.rebar-tab').forEach((el) => {
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    applyRebarView(Number(el.dataset.view), true);
  });
});
window.__rebarView = (k) => applyRebarView(k, true);

let touchX = 0, touchY = 0;
window.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; touchY = e.touches[0].clientY; }, { passive: true });
window.addEventListener('touchend', (e) => {
  const dx = e.changedTouches[0].clientX - touchX;
  const dy = e.changedTouches[0].clientY - touchY;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) go(cur + (dx < 0 ? 1 : -1));
}, { passive: true });

window.addEventListener('keydown', (e) => {
  if (!deckIsReady) return;
  const lb = $('#lightbox');
  if (!lb.hidden) { if (e.key === 'Escape' || e.key === ' ') closeLightbox(); return; }
  switch (e.key) {
    case 'ArrowRight': case 'PageDown': case ' ': e.preventDefault(); go(cur + 1); break;
    case 'ArrowLeft': case 'PageUp': e.preventDefault(); go(cur - 1); break;
    case 'ArrowDown':
      e.preventDefault();
      if (cur === 4 && rebarView < REBAR_VIEWS.length - 1) applyRebarView(rebarView + 1, true);
      else go(cur + 1);
      break;
    case 'ArrowUp':
      e.preventDefault();
      if (cur === 4 && rebarView > 0) applyRebarView(rebarView - 1, true);
      else go(cur - 1);
      break;
    case 'Home': go(0); break;
    case 'End': go(slides.length - 1); break;
    case 'f': case 'F': case 'а': case 'А':
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
      else document.exitFullscreen?.();
      break;
    case 'a': case 'A': case 'ф': case 'Ф':
      if (slides[cur] && slides[cur].classList.contains('slide--viewer')) { userRotate = !userRotate; viewer.setAutoRotate(userRotate); syncRotateBtn(); }
      break;
  }
});

/* ─────────────────────── viewer ─────────────────────── */
let viewer = null;
let userRotate = true;
let deckIsReady = false;

/* ─────────────────────── загрузка модели ─────────────────────── */
const boot = $('#boot');
const bootBar = $('#bootBar');
const bootPct = $('#bootPct');
const bootMsg = $('#bootMsg');
const bootErr = $('#bootErr');

function setProgress(p) {
  bootBar.style.width = `${(p * 100).toFixed(1)}%`;
  bootPct.textContent = `${Math.round(p * 100)} %`;
}

async function start(fileBlob) {
  viewer = new Viewer();
  try {
    if (!fileBlob) {
      bootMsg.textContent = 'Загрузка модели…';
    }
    await viewer.load('assets/model.bin', setProgress, fileBlob);
  } catch (err) {
    console.error(err);
    bootMsg.textContent = 'Модель не загружена';
    bootErr.hidden = false;
    return;
  }
  bootMsg.textContent = 'Сборка сцены…';
  viewer.onVisibilityChange = (n) => { $('#visCount').textContent = `${fmt(n)} эл.`; };
  viewer.onPick = onPick;
  viewer.onCutChange = (v, y) => {
    const lab = $('#cutLabel');
    const zero = viewer.storeyY[1] ?? 0;
    lab.textContent = v >= 0.999 ? 'полный' : `${y - zero >= 0 ? '+' : '−'}${fmt2(Math.abs(y - zero))} м`;
  };

  window.__viewer = viewer;
  window.__go = go;
  buildLayerList();
  buildBars();
  buildProfile();
  buildGallery('ar', '#gridAR');
  buildGallery('kr', '#gridKR');
  wireUI();
  viewer.apply();

  deckIsReady = true;
  boot.classList.add('done');
  go(0);
  requestAnimationFrame(() => viewer.attach($('[data-stage="hero"]')));
  viewer.active = true;
  viewer.frame('hero', true);
}

$('#bootFile').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  bootErr.hidden = true;
  setProgress(0.05);
  await start(f);
});

/* ─────────────────────── слои ─────────────────────── */
function buildLayerList() {
  const ul = $('#layerList');
  ul.innerHTML = '';
  viewer.meta.cats.forEach((c, i) => {
    if (!c.count) return;
    const li = document.createElement('li');
    li.innerHTML = `<button class="layer-row" aria-pressed="true" data-cat="${i}">
      <span class="swatch" style="background:${shade(PALETTE[c.key] || c.color)}"></span>
      <span class="layer-name">${c.label}</span>
      <span class="cnt">${fmt(c.count)}</span></button>`;
    ul.appendChild(li);
  });
  $$('.layer-row', ul).forEach(btn => {
    btn.addEventListener('click', () => {
      layersTouched = true;
      const i = +btn.dataset.cat;
      const on = btn.getAttribute('aria-pressed') !== 'true';
      btn.setAttribute('aria-pressed', on);
      viewer.setCategory(i, on);
    });
  });
}

/* ─────────────────────── этажи / разрезы ─────────────────────── */
function storeyLabelFor(i) {
  const s = viewer.meta.storeys[i];
  return s ? s.name.replace(/\s*\(.*\)/, '') : '—';
}

function wireUI() {
  const range = $('#storeyRange');
  const n = viewer.meta.storeys.length;
  range.max = n - 1;
  range.value = n - 1;
  range.disabled = false;

  range.addEventListener('input', () => {
    const i = +range.value;
    if (i >= n - 1) { viewer.setStorey(null); $('#storeyLabel').textContent = 'все'; }
    else { viewer.setStorey(i); $('#storeyLabel').textContent = storeyLabelFor(i); }
  });

  $('#storeyAll').addEventListener('click', () => {
    range.value = n - 1;
    viewer.setStorey(null);
    $('#storeyLabel').textContent = 'все';
    viewer.setCut(1);
    $('#cutRange').value = 100;
  });

  $('#storeyOnly').addEventListener('click', () => {
    const i = +range.value;
    const y = viewer.storeyY[i] ?? viewer.center.y;
    const y0 = viewer.box.min.y, y1 = viewer.box.max.y;
    const v = (y - y0) / (y1 - y0);
    viewer.setStorey(null);
    viewer.setCut(Math.min(Math.max(v, 0.02), 0.995));
    $('#cutRange').value = Math.round(Math.min(Math.max(v, 0.02), 0.995) * 100);
    $('#storeyLabel').textContent = 'все';
    range.value = n - 1;
  });

  const cut = $('#cutRange');
  cut.addEventListener('input', () => {
    const v = +cut.value / 100;
    viewer.setCut(v);
    if (v < 0.999) { viewer.setStorey(null); range.value = n - 1; $('#storeyLabel').textContent = 'все'; }
  });

  const ex = $('#explodeRange');
  ex.addEventListener('input', () => {
    const v = +ex.value / 100;
    $('#explodeLabel').textContent = String(ex.value);
    viewer.setExplode(v);
    if (v > 0) { range.value = n - 1; $('#storeyLabel').textContent = 'все'; viewer.setCut(1); cut.value = 100; }
  });

  const gRow = $('#gridRow');
  if (gRow) gRow.addEventListener('click', () => {
    const on = gRow.getAttribute('aria-pressed') !== 'true';
    gRow.setAttribute('aria-pressed', on);
    viewer.setGrid(on);
    $('#gridHint').innerHTML = on
      ? 'Разбивочные оси включены: модель становится полупрозрачной.'
      : 'Разбивочные оси не показываются.';
  });

  $('#btnRotate').addEventListener('click', () => {
    userRotate = !userRotate;
    viewer.setAutoRotate(userRotate);
    syncRotateBtn();
  });
  $('#btnReset').addEventListener('click', () => { viewer.clearSelection(); hideInfo(); });

  $$('#viewbar button').forEach(b => {
    b.addEventListener('click', () => {
      $$('#viewbar button').forEach(x => x.classList.toggle('on', x === b));
      const v = b.dataset.view;
      if (v === 'bottom') { // «План»: вид сверху + сечение выше уровня этажа
        const k = Math.round(viewer.meta.storeys.length * 0.42);
        const y = (viewer.storeyY[k] ?? viewer.center.y) + 1.3;
        const y0 = viewer.box.min.y, y1 = viewer.box.max.y;
        const f = Math.min(Math.max((y - y0) / (y1 - y0), 0.03), 0.98);
        viewer.setCut(f);
        $('#cutRange').value = Math.round(f * 100);
        viewer.setStorey(null);
        viewer.frame('top', false);
      } else if (v === 'closeup') {
        viewer.setCut(1); $('#cutRange').value = 100;
        viewer.frame('closeup', false);
      } else {
        viewer.setCut(1); $('#cutRange').value = 100;
        viewer.frame(v, false);
      }
    });
  });
}

function syncRotateBtn() {
  const b = $('#btnRotate');
  b.setAttribute('aria-pressed', userRotate);
}

/* ─────────────────────── выбор элемента ─────────────────────── */
function onPick(el) {
  const card = $('#infoCard');
  if (!el) { hideInfo(); return; }
  const RU = {
    IFCBEAM: 'Балка', IFCSLAB: 'Перекрытие', IFCWALL: 'Стена', IFCWALLSTANDARDCASE: 'Стена',
    IFCMEMBER: 'Связь', IFCPLATE: 'Пластина', IFCSTAIR: 'Лестница', IFCSTAIRFLIGHT: 'Лестничный марш',
    IFCREINFORCINGBAR: 'Арматурный стержень', IFCREINFORCINGMESH: 'Арматурная сетка',
    IFCCOLUMN: 'Колонна', IFCFOOTING: 'Фундамент', IFCPILE: 'Свая',
    IFCBUILDINGELEMENTPROXY: 'Элемент модели', IFCRAMP: 'Пандус', IFCRAILING: 'Ограждение',
  };
  $('#infoType').textContent = RU[el.t] || 'Элемент модели';
  const parts = String(el.n || '').split(':');
  let nm = parts.length > 2 ? parts[parts.length - 2] : (el.n || '—');
  if (!nm) nm = parts[0] || '—';
  $('#infoName').textContent = nm.trim();
  const st = viewer.meta.storeys[el.s];
  $('#infoStorey').textContent = st ? st.name : '—';
  const b = el.b;
  $('#infoSize').textContent =
    `${fmt2(b[3] - b[0])} × ${fmt2(b[5] - b[2])} × ${fmt2(b[4] - b[1])} м`;
  $('#infoGuid').textContent = el.g || '—';
  $('#infoGuid').title = el.g || '';
  card.hidden = false;
}

function hideInfo() { $('#infoCard').hidden = true; }
$('#infoClose').addEventListener('click', () => { hideInfo(); viewer.clearSelection(); });

/* ─────────────────────── профиль / этажность ─────────────────────── */
function buildProfile() {
  const svg = $('#profileSvg');
  if (!svg) return;                     // слайд 03 использует разрез с листа
  const NS = 'http://www.w3.org/2000/svg';
  const meta = viewer.meta;
  const radii = viewer.envelope().radii;

  const rows = meta.storeys.map((s, i) => ({ i, z: s.z, name: s.name, r: radii.get(i) || 0, n: s.count })).filter(r => r.n > 0);
  // заполняем уровни без плит интерполяцией
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].r > 0.6) continue;
    let a = i - 1, b = i + 1;
    while (a >= 0 && rows[a].r < 0.6) a--;
    while (b < rows.length && rows[b].r < 0.6) b++;
    if (a >= 0 && b < rows.length) rows[i].r = (rows[a].r + rows[b].r) / 2;
    else if (a >= 0) rows[i].r = rows[a].r;
    else if (b < rows.length) rows[i].r = rows[b].r;
  }
  rows.sort((p, q) => p.z - q.z);

  const W = 620, H = 690, pad = 34;
  const zMin = rows[0].z, zMax = rows[rows.length - 1].z;
  const maxR = Math.max(...rows.map(r => r.r));
  const cx = 296;
  const sY = (H - pad * 2) / (zMax - zMin);
  const sX = (cx - 118) / maxR;
  const s = Math.min(sX, sY);
  const Y = (z) => H - pad - (z - zMin) * s;
  const X = (r, sign) => cx + sign * r * s;

  const el = (n, a = {}, txt) => {
    const e = document.createElementNS(NS, n);
    for (const k in a) e.setAttribute(k, a[k]);
    if (txt != null) e.textContent = txt;
    return e;
  };
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = '';

  // горизонтальные линии сетки
  for (let k = 1; k < 4; k++) {
    const y = pad + (H - pad * 2) * k / 4;
    svg.appendChild(el('line', { x1: 40, y1: y, x2: W - 26, y2: y, stroke: 'rgba(23,24,27,.05)', 'stroke-width': 1 }));
  }

  // силуэт оболочки
  let d = `M ${X(rows[0].r, -1).toFixed(1)} ${Y(rows[0].z).toFixed(1)}`;
  for (const r of rows) d += ` L ${X(r.r, -1).toFixed(1)} ${Y(r.z).toFixed(1)}`;
  for (let i = rows.length - 1; i >= 0; i--) d += ` L ${X(rows[i].r, 1).toFixed(1)} ${Y(rows[i].z).toFixed(1)}`;
  d += ' Z';
  svg.appendChild(el('path', { d, fill: 'rgba(47,90,134,.09)', stroke: 'rgba(47,90,134,.85)', 'stroke-width': 1.8 }));

  // линии перекрытий
  rows.forEach(r => {
    svg.appendChild(el('line', {
      x1: X(r.r, -1), y1: Y(r.z), x2: X(r.r, 1), y2: Y(r.z),
      stroke: 'rgba(23,24,27,.24)', 'stroke-width': 0.9,
    }));
  });

  // отметки
  const step = 4;
  let lastY = -1e9;
  rows.forEach((r, k) => {
    if (k % step !== 0 && k !== rows.length - 1) return;
    const y = Y(r.z);
    if (Math.abs(y - lastY) < 14) return;
    lastY = y;
    svg.appendChild(el('line', { x1: X(r.r, 1) + 5, y1: y, x2: X(r.r, 1) + 13, y2: y, stroke: 'rgba(23,24,27,.26)', 'stroke-width': .8 }));
    const t = el('text', {
      x: X(r.r, 1) + 18, y: y + 3.4, fill: '#6e737a',
      'font-family': "'JetBrains Mono',Consolas,monospace", 'font-size': 10, 'letter-spacing': '.02em',
    }, `${r.z >= 0 ? '+' : '−'}${Math.abs(r.z).toFixed(3)}`);
    svg.appendChild(t);
    const t2 = el('text', {
      x: cx, y: y - 5, fill: 'rgba(23,24,27,.26)', 'text-anchor': 'middle',
      'font-family': "'JetBrains Mono',Consolas,monospace", 'font-size': 8.5,
    }, `${k}`);
    if (k > 0) svg.appendChild(t2);
  });

  // диаметры
  const baseK = rows.findIndex(r => Math.abs(r.z) < 0.01);
  let waistK = 0;
  rows.forEach((r, k) => { if (r.z > 20 && r.z < 120 && r.r < rows[waistK].r) waistK = k; });
  let topK = rows.length - 1;
  const rMax = Math.max(...rows.map(r => r.r));
  while (topK > 2 && rows[topK].r < rMax * 0.85) topK--;
  const pick = [baseK < 0 ? 1 : baseK, waistK, topK];
  pick.forEach((k, idx) => {
    const r = rows[k];
    const y = Y(r.z) - (idx === 0 ? 26 : 16);
    const p1 = X(r.r, -1), p2 = X(r.r, 1);
    svg.appendChild(el('line', { x1: p1, y1: y, x2: p2, y2: y, stroke: 'rgba(23,24,27,.34)', 'stroke-width': .8, 'stroke-dasharray': '4 4' }));
    svg.appendChild(el('line', { x1: p1, y1: y - 4, x2: p1, y2: y + 4, stroke: 'rgba(23,24,27,.34)', 'stroke-width': .8 }));
    svg.appendChild(el('line', { x1: p2, y1: y - 4, x2: p2, y2: y + 4, stroke: 'rgba(23,24,27,.34)', 'stroke-width': .8 }));
    svg.appendChild(el('text', {
      x: cx, y: idx === 2 ? y + 16 : y - 7, fill: '#2f5a86', 'text-anchor': 'middle',
      'font-family': "'JetBrains Mono',Consolas,monospace", 'font-size': 10,
    }, `Ø ${fmt2(r.r * 2)} м`));
  });

  // осевая
  svg.appendChild(el('line', { x1: cx, y1: pad - 14, x2: cx, y2: H - pad + 10, stroke: 'rgba(23,24,27,.13)', 'stroke-width': .8, 'stroke-dasharray': '9 6' }));

  // подпись снизу: 0.000
  const z0 = rows.find(r => Math.abs(r.z) < 0.01);
  if (z0) {
    svg.appendChild(el('line', { x1: 40, y1: Y(0), x2: W - 26, y2: Y(0), stroke: 'rgba(47,90,134,.32)', 'stroke-width': .8 }));
    svg.appendChild(el('text', {
      x: W - 26, y: Y(0) - 6, fill: 'rgba(47,90,134,.9)', 'text-anchor': 'end',
      'font-family': "'JetBrains Mono',Consolas,monospace", 'font-size': 9,
    }, 'УРОВЕНЬ 0.000'));
  }
}

/* ─────────────────────── диаграмма категорий ─────────────────────── */
function buildBars() {
  const box = $('#bars');
  const isRebar = c => c.key === 'rebar' || c.key === 'rebar_floor';
  const cats = viewer.meta.cats.filter(c => c.count > 0 && !isRebar(c))
    .sort((a, b) => b.count - a.count);
  const max = Math.max(...cats.map(c => c.count));
  box.innerHTML = cats.map(c => `
    <div class="bar">
      <div class="bar-top"><span class="bar-name">${c.label}</span><span class="bar-val">${fmt(c.count)}</span></div>
      <span class="track"><i data-w="${(c.count / max * 100).toFixed(1)}" style="background:${shade(PALETTE[c.key] || c.color)}"></i></span>
    </div>`).join('');
  setTimeout(() => $$('#bars .track i').forEach(i => { i.style.width = i.dataset.w + '%'; }), 350);
}

/* ─────────────────────── чертежи ─────────────────────── */
const GALLERIES = {
  ar: [
    { p: 3, cap: 'Ведомости и спецификации' },
    { p: 4, cap: 'Общий вид здания · варианты формы' },
    { p: 6, cap: 'Фасады и аксонометрия' },
    { p: 7, cap: 'Планы этажей и кровли' },
    { p: 8, cap: 'Отделка, экспликация полов' },
  ],
  kr: [
    { p: 3, cap: 'Общие данные и ведомости' },
    { p: 4, cap: 'Схемы балок на +4,000 и +8,000' },
    { p: 5, cap: 'Узлы металлоконструкций' },
    { p: 6, cap: 'Укрупнённые узлы связей' },
    { p: 7, cap: 'Детали узлов и монтажа' },
    { p: 8, cap: 'Раскладка балок по фасаду' },
    { p: 9, cap: 'Армирование ядра и плит' },
    { p: 10, cap: 'Армирование перекрытий' },
    { p: 11, cap: 'Ростверки и фундаменты' },
  ],
};
let LB = [];
let layersTouched = false;
let frameInit = false;

function buildGallery(key, sel) {
  const grid = $(sel);
  if (!grid) return;
  const list = GALLERIES[key];
  grid.innerHTML = list.map((s, i) => {
    const src = `assets/sheets/${key}_${String(s.p).padStart(2, '0')}.jpg`;
    return `<figure class="sheet" data-k="${key}" data-i="${i}">
      <img src="${src}" alt="${s.cap}" loading="lazy">
      <figcaption class="sheet-cap"><span>${s.cap}</span><span>${String(s.p).padStart(2, '0')}</span></figcaption>
    </figure>`;
  }).join('');
  $$('.sheet', grid).forEach(f => f.addEventListener('click', () => {
    LB = GALLERIES[f.dataset.k];
    openLightbox(+f.dataset.i, f.dataset.k);
  }));
}

function syncLayers() {
  const v = window.__viewer;
  if (!v) return;
  $$('.layer-row[data-cat]').forEach(btn => {
    const i = +btn.dataset.cat;
    btn.setAttribute('aria-pressed', !!v.state.cats[i]);
  });
}

function openLightbox(i, key) {
  const s = LB[i];
  const tag = key === 'kr' ? 'КР' : 'АР';
  $('#lightboxImg').src = `assets/sheets/${key}_${String(s.p).padStart(2, '0')}.jpg`;
  $('#lightboxCap').textContent = `${tag} · лист ${String(s.p).padStart(2, '0')} · ${s.cap}`;
  $('#lightbox').hidden = false;
}
function closeLightbox() { $('#lightbox').hidden = true; }
$('#lightbox').addEventListener('click', closeLightbox);
$('#lightboxClose').addEventListener('click', (e) => { e.stopPropagation(); closeLightbox(); });

/* ─────────────────────── видео ─────────────────────── */
/* Не полагаемся на HEAD-запрос: ставим источник сразу и меняем его только по ошибке.
   Так ролик находится на любом сервере, в том числе без поддержки HEAD. */
function initVideo() {
  const v = $('#vizVideo'), empty = $('#videoEmpty');
  if (!v) return;
  const candidates = ['assets/video/vizualizaciya.mp4', 'assets/video/viz.mp4', 'assets/video/video.mp4'];
  let i = 0, ok = false;

  v.addEventListener('loadedmetadata', () => {
    ok = true;
    v.hidden = false;
    if (empty) empty.hidden = true;
    const sl = v.closest('.slide');
    if (sl && sl.classList.contains('is-active')) {
      v.muted = true;
      const pr = v.play();
      if (pr && pr.catch) pr.catch(() => {});
    }
  });

  v.addEventListener('error', () => {
    if (ok) return;                       // уже играет — ошибку не превращаем в заглушку
    i += 1;
    if (i < candidates.length) {
      v.src = candidates[i];
      v.load();
    } else {
      v.hidden = true;
      if (empty) empty.hidden = false;
    }
  });

  v.src = candidates[0];
  v.load();
}

/* ─────────────────────── увеличение картинок ─────────────────────── */
function openImageLb(src, cap) {
  const lb = $('#lightbox');
  if (!lb) return;
  $('#lightboxImg').src = src;
  $('#lightboxCap').textContent = cap || '';
  lb.hidden = false;
}
document.querySelectorAll('[data-zoom]').forEach((el) => {
  el.addEventListener('click', () => {
    const cap = el.dataset.cap || (el.querySelector('figcaption') || {}).textContent || '';
    openImageLb(el.dataset.zoom, cap.trim());
  });
});

/* ─────────────────────── старт ─────────────────────── */
window.addEventListener('resize', () => viewer && viewer.resize());
initVideo();
start();
