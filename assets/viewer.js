/* ══════════════════════════════════════════════════════════════
   viewer.js — IFC-модель в браузере (three.js)
   Собственный бинарный формат IFCP v2, собранный из IFC (web-ifc).
   ══════════════════════════════════════════════════════════════ */
import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';

const fmt = (n) => n.toLocaleString('ru-RU').replace(/,/g, ' ');

/* палитра под светлую тему */
export const PALETTE = {
  columns: '#5b7fa9', beams: '#3f6591', members: '#2d5280', slabs: '#aeb9c3',
  walls: '#aeb9c3', foundation: '#8d99a4', rebar: '#173f63', rebar_floor: '#4a6f96', stairs: '#a7b4c1',
  openings: '#7b8d9f', other: '#98a2ac',
};

export class Viewer {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'display:block;width:100%;height:100%;outline:none';
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas, antialias: true, alpha: true, powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.localClippingEnabled = true;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.4, 4000);
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.rotateSpeed = 0.7;
    this.controls.zoomSpeed = 0.9;
    this.controls.panSpeed = 0.8;
    this.controls.autoRotateSpeed = 0.42;
    this.controls.maxPolarAngle = Math.PI * 0.93;
    this.controls.minDistance = 6;
    this.controls.maxDistance = 900;

    this.lights();
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();

    this.clip = new THREE.Plane(new THREE.Vector3(0, -1, 0), 200);
    this.clipB = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e6);
    // вертикальная рамка: отсекает всё за пределами квадрата (для ростверка)
    this.bx0 = new THREE.Plane(new THREE.Vector3(1, 0, 0), 1e6);
    this.bx1 = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 1e6);
    this.bz0 = new THREE.Plane(new THREE.Vector3(0, 0, 1), 1e6);
    this.bz1 = new THREE.Plane(new THREE.Vector3(0, 0, -1), 1e6);
    this.boxPlanes = [this.bx0, this.bx1, this.bz0, this.bz1];
    this.state = { cats: [], grid: false, storey: null, cut: 1, explode: 0, explodeOn: false };
    this.groups = [];      // {mesh, c, s, i, ic, y}
    this.meshes = [];
    this.gridObjs = [];
    this.selection = null;
    this.loaded = false;
    this.active = false;
    this.stage = null;
    this.mode = 'idle';
    this._t = 0;
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  lights() {
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xcfc7ba, 1.15));
    const key = new THREE.DirectionalLight(0xfff4e6, 1.95);
    key.position.set(90, 190, 110);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xdfe9ff, 0.6);
    fill.position.set(-120, 60, -90);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffe3bd, 0.4);
    rim.position.set(-40, -80, 120);
    this.scene.add(rim);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.2));
  }

  /* ─────────────── загрузка ─────────────── */
  async load(url, onProgress, fileBlob) {
    let buffer;
    if (fileBlob) {
      buffer = await fileBlob.arrayBuffer();
      onProgress && onProgress(1);
    } else {
      buffer = await this._fetchWithProgress(url, onProgress);
    }
    this.parse(buffer);
    this.build();
  }

  async _fetchWithProgress(url, onProgress) {
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const total = +(res.headers.get('content-length') || 0);
    if (!res.body || !total) {
      const ab = await res.arrayBuffer();
      onProgress && onProgress(1);
      return ab;
    }
    const reader = res.body.getReader();
    const chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      onProgress && onProgress(Math.min(got / total, 0.999));
    }
    const out = new Uint8Array(got);
    let o = 0;
    for (const c of chunks) { out.set(c, o); o += c.length; }
    onProgress && onProgress(1);
    return out.buffer;
  }

  parse(buf) {
    const dv = new DataView(buf);
    const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
    if (magic !== 'IFCP') throw new Error('Неверный формат модели');
    const metaLen = dv.getUint32(8, true);
    const gridLen = dv.getUint32(12, true);
    this.meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 16, metaLen)));

    let off = 16 + metaLen;
    const nv = this.meta.verts, ni = this.meta.tris * 3;
    let posBytes = buf.slice(off, off + nv * 12);
    this.pos = new Float32Array(posBytes);
    off += nv * 12;
    let idxBytes = buf.slice(off, off + ni * 4);
    this.idx = new Uint32Array(idxBytes);
    off += ni * 4;
    this.gridData = gridLen ? new Float32Array(buf.slice(off, off + gridLen)) : null;
  }

  /* ─────────────── построение сцены ─────────────── */
  build() {
    const m = this.meta;
    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.posAttr = new THREE.BufferAttribute(this.pos, 3);
    this.posAttr.setUsage(THREE.StaticDrawUsage);

    let idxMin = 0, idxMax = m.tris * 3;
    this.byCat = [];
    this.rebarCat = m.cats.findIndex(c => c.key === 'rebar');

    m.cats.forEach((c, i) => {
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(PALETTE[c.key] || c.color),
        roughness: 0.74, metalness: 0.12, flatShading: true,
        side: THREE.DoubleSide,
        clippingPlanes: [this.clip, this.clipB, ...this.boxPlanes], clipIntersection: false,
      });
      if (c.key === 'slabs') { mat.roughness = 0.9; mat.metalness = 0.04; }
      if (c.key === 'rebar') { mat.roughness = 0.78; mat.metalness = 0.08; }
      this.byCat[i] = mat;
      this.byCatGhost = this.byCatGhost || [];
      this.byCatGhost[i] = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x6f6a62), transparent: true, opacity: 0.055,
        depthWrite: false, side: THREE.DoubleSide, clippingPlanes: [this.clip, this.clipB, ...this.boxPlanes],
      });
      // армирование по умолчанию выключено: 3,4 млн треугольников и визуальный шум
      this.state.cats[i] = c.key !== 'rebar' && c.key !== 'rebar_floor';
      this.defaultCats = this.defaultCats || [];
      this.defaultCats[i] = this.state.cats[i];
    });

    // минимальный/максимальный индекс для быстрого поиска
    const elems = m.elems;
    this.elemStarts = elems.map(e => e.i);

    for (const g of m.groups) {
      const sub = this.idx.subarray(g.i, g.i + g.ic);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', this.posAttr);
      geo.setIndex(new THREE.BufferAttribute(sub, 1));
      // bbox группы по элементам
      let b0 = [1e9, 1e9, 1e9], b1 = [-1e9, -1e9, -1e9];
      for (const e of elems) {
        if (e.i < g.i) continue;
        if (e.i >= g.i + g.ic) break;
        for (let k = 0; k < 3; k++) {
          if (e.b[k] < b0[k]) b0[k] = e.b[k];
          if (e.b[k + 3] > b1[k]) b1[k] = e.b[k + 3];
        }
      }
      geo.boundingBox = new THREE.Box3(new THREE.Vector3(...b0), new THREE.Vector3(...b1));
      geo.boundingSphere = geo.boundingBox.getBoundingSphere(new THREE.Sphere());

      const mesh = new THREE.Mesh(geo, this.byCat[g.c]);
      mesh.userData = { c: g.c, s: g.s, i: g.i, ic: g.ic };
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.root.add(mesh);
      this.groups.push({ mesh, c: g.c, s: g.s, i: g.i, ic: g.ic });
      this.meshes.push(mesh);
    }

    // сетка IFC (слой ifc_grid) — отдельно, по умолчанию выключена
    if (this.gridData && m.gridRanges) {
      const gmat = new THREE.LineBasicMaterial({ color: 0x4f7ba8, transparent: true, opacity: 0.55, depthWrite: false, depthTest: false });
      this.gridMat = gmat;
      for (const r of m.gridRanges) {
        const arr = this.gridData.subarray(r.f * 3, (r.f + r.n * 2) * 3);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
        const line = new THREE.LineSegments(geo, gmat);
        line.userData = { storey: r.s };
        line.visible = false;
        line.frustumCulled = false;
        // слой ifc_grid отключён в презентации: объекты не добавляются в сцену
        this.gridObjs.push(line);
      }
    }

    // bbox / центр
    const bb = m.bbox;
    this.box = new THREE.Box3(new THREE.Vector3(bb[0], bb[1], bb[2]), new THREE.Vector3(bb[3], bb[4], bb[5]));
    this.center = this.box.getCenter(new THREE.Vector3());
    this.size = this.box.getSize(new THREE.Vector3());

    // мягкая тень под моделью (на светлом фоне нужна «опора»)
    const cvs = document.createElement('canvas'); cvs.width = cvs.height = 256;
    const c2 = cvs.getContext('2d');
    const rg = c2.createRadialGradient(128, 128, 6, 128, 128, 126);
    rg.addColorStop(0, 'rgba(24,38,52,.26)');
    rg.addColorStop(.40, 'rgba(24,38,52,.13)');
    rg.addColorStop(.72, 'rgba(24,38,52,.04)');
    rg.addColorStop(1, 'rgba(24,38,52,0)');
    c2.fillStyle = rg; c2.fillRect(0, 0, 256, 256);
    const shTex = new THREE.CanvasTexture(cvs);
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false, toneMapped: false }));
    sh.rotation.x = -Math.PI / 2;
    sh.scale.set(this.size.x * 2.3, this.size.z * 2.3, 1);
    sh.position.set(this.center.x, this.box.min.y + 0.08, this.center.z);
    sh.renderOrder = -1;
    this.scene.add(sh);

    // Y-уровни этажей (по элементам)
    this.storeyY = m.storeys.map((s, i) => {
      let sum = 0, n = 0;
      for (const e of m.elems) if (e.s === i) { sum += (e.b[1] + e.b[4]) / 2; n++; }
      return n ? sum / n : this.center.y;
    });
    // монотонно возрастающий порядок по Y
    this.storeyOrder = m.storeys.map((s, i) => i).sort((a, b) => this.storeyY[a] - this.storeyY[b]);

    this.selection = new THREE.Box3Helper(new THREE.Box3(), 0x2f5a86);
    this.selection.material.depthTest = false;
    this.selection.material.transparent = true;
    this.selection.material.opacity = 0.9;
    this.selection.visible = false;
    this.scene.add(this.selection);

    // сетка по умолчанию — уровень 0.000
    const groundIdx = m.storeys.reduce((best, s, i) => Math.abs(s.z) < Math.abs(m.storeys[best].z) ? i : best, 0);
    const gridStoreys = new Set(this.gridObjs.map(o => o.userData.storey));
    this.gridDefault = gridStoreys.has(groundIdx) ? groundIdx : (this.gridObjs[0] ? this.gridObjs[0].userData.storey : null);

    this.loaded = true;
    this.setCut(1);
    this.frame('iso', true);
  }

  /* ─────────────── кадрирование ─────────────── */
  frame(kind = 'iso', instant = false) {
    const c = this.center.clone();
    const s = this.size;
    const diag = Math.hypot(s.x, s.y, s.z);
    const fov = this.camera.fov * Math.PI / 180;
    let dist = (diag / 2) / Math.tan(fov / 2) * 1.12;
    const fitH = (h) => (h / 2) / Math.tan(fov / 2);
    let pos;
    switch (kind) {
      case 'front': pos = new THREE.Vector3(c.x, c.y + s.y * 0.02, c.z + fitH(s.y) * 1.22); break;
      case 'side': pos = new THREE.Vector3(c.x + fitH(s.y) * 1.1, c.y + s.y * 0.02, c.z); break;
      case 'top': pos = new THREE.Vector3(c.x + 0.01, c.y + fitH(Math.max(s.x, s.z)) * 1.12, c.z + 0.01); break;
      case 'bottom': pos = new THREE.Vector3(c.x, c.y - dist, c.z + 0.02); break;
      case 'closeup': {
        const y = c.y + s.y * 0.12;
        return this._flyTo(new THREE.Vector3(c.x + 42, y + 14, c.z + 42), new THREE.Vector3(c.x, y, c.z), instant);
      }
      case 'hero': {
        const d2 = fitH(s.y) * 1.26;
        pos = new THREE.Vector3(c.x + d2 * 0.52, c.y - s.y * 0.03, c.z + d2 * 0.80);
        const dir = pos.clone().sub(c).normalize();
        const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
        const vw = 2 * d2 * Math.tan(fov / 2) * this.camera.aspect;
        const off = right.multiplyScalar(vw * 0.175);
        pos.add(off);
        return this._flyTo(pos, c.clone().add(off), instant);
      }
      default: // iso
        pos = new THREE.Vector3(c.x + dist * 0.62, c.y + dist * 0.36, c.z + dist * 0.72);
    }
    this._flyTo(pos, c, instant);
  }

  _flyTo(pos, target, instant = false) {
    this._fly = instant ? null : {
      p0: this.camera.position.clone(), p1: pos.clone(),
      t0: this.controls.target.clone(), t1: target.clone(), t: 0,
    };
    if (instant) {
      this.camera.position.copy(pos);
      this.controls.target.copy(target);
      this.controls.update();
    }
  }

  /* ─────────────── состояние ─────────────── */
  apply() {
    const st = this.state;
    const onlyStorey = st.storey;
    const ghostAll = st.grid;   // режим координации: прозрачная модель + сетка
    for (const g of this.groups) {
      const catOn = st.cats[g.c];
      const solo = onlyStorey != null && g.s !== onlyStorey;
      const heavy = g.c === this.rebarCat;
      g.mesh.visible = catOn && !((solo || ghostAll) && heavy);
      g.mesh.material = (solo || ghostAll) ? this.byCatGhost[g.c] : this.byCat[g.c];
      g.mesh.renderOrder = (solo || ghostAll) ? -1 : 0;
      // взрыв-схема
      if (st.explode > 0) {
        const order = this.storeyOrder.indexOf(g.s);
        const mid = (this.storeyOrder.length - 1) / 2;
        g.mesh.position.y = (order - mid) * st.explode * 1.9;
      } else {
        g.mesh.position.y = 0;
      }
      g.mesh.updateMatrix();
    }
    const gridStorey = onlyStorey != null ? onlyStorey : this.gridDefault;
    for (const gm of this.byCatGhost) if (gm) gm.opacity = ghostAll ? 0.1 : 0.055;
    for (const l of this.gridObjs) {
      l.visible = st.grid && l.userData.storey === gridStorey;
    }
    // счётчик
    let n = 0;
    for (const e of this.meta.elems) {
      if (!st.cats[e.c]) continue;
      if (onlyStorey != null && e.s !== onlyStorey) continue;
      n++;
    }
    this.visibleCount = n;
    this.onVisibilityChange && this.onVisibilityChange(n);
  }

  setCategory(i, on) { this.state.cats[i] = on; this.apply(); }

  setStorey(i) { this.state.storey = i; this.apply(); }

  setGrid(on) { this.state.grid = on; this.apply(); }

  setCut(v) { // 0..1 -> высота
    const st = this.state;
    st.cut = v;
    if (v >= 0.999) {
      this.clip.constant = 1e6;
      this.cutY = null;
    } else {
      const y0 = this.box.min.y, y1 = this.box.max.y;
      const y = y0 + (y1 - y0) * v;
      this.clip.constant = y;
      this.cutY = y;
    }
    this.frameCut();
    this.onCutChange && this.onCutChange(v, this.cutY);
  }

  /* режим «только армирование» на 1–2 уровне */
  showRebar() {
    const st = this.meta.storeys;
    const z1 = st[1] ? st[1].z : 0;
    const z3 = st[3] ? st[3].z : z1 + 8;
    if (!this.rebarSolo) this._savedCats = this.state.cats.slice();
    this.rebarSolo = true;
    const wallCat = this.meta.cats.findIndex(c => c.key === 'walls');
    const floorCat = this.meta.cats.findIndex(c => c.key === 'rebar_floor');
    this.state.cats = this.state.cats.map((_, i) => i === this.rebarCat || i === floorCat || i === wallCat);
    // стены — прозрачные, чтобы арматура читалась
    const wm = this.byCat[wallCat];
    if (wm) {
      if (wm.userData.origOpacity == null) wm.userData.origOpacity = wm.opacity;
      wm.transparent = true; wm.opacity = 0.03; wm.depthWrite = false; wm.needsUpdate = true;
    }
    this.state.storey = null;
    this.state.explode = 0;
    if (this.controls) this.controls.autoRotateSpeed = 1.0;
    // полоса 0,000 … +8,000: стержни стен и армирование по площади
    this.setRebarView(0);
    this.apply();
    this.setAutoRotate(true);
    this.mode = 'rebar';
  }

  /* прозрачность отдельной категории (для видов армирования) */
  setGhost(key, op) {
    const i = this.meta.cats.findIndex(c => c.key === key);
    const m = i >= 0 ? this.byCat[i] : null;
    if (!m) return;
    if (m.userData.origOpacity == null) m.userData.origOpacity = m.opacity;
    m.userData.forcedOpacity = op;
    m.transparent = op < 0.999;
    m.opacity = op;
    m.depthWrite = op >= 0.999;
    m.needsUpdate = true;
  }

  /* варианты кадра на слайде армирования: 0 — 1–2 этажи, 1 — ростверк и плита */
  setRebarView(k) {
    const st = this.meta.storeys;
    const z1 = st[1] ? st[1].z : 0;             // 0.000
    const z3 = st[3] ? st[3].z : z1 + 8;        // +8.000
    this.rebarView = k;
    const steep = [0.40, 0.86, 0.32];
    const mid = [0.55, 0.58, 0.62];
    const wallCat = this.meta.cats.findIndex(c => c.key === 'walls');
    const slabCat = this.meta.cats.findIndex(c => c.key === 'slabs');
    const floorCat = this.meta.cats.findIndex(c => c.key === 'rebar_floor');
    // фундамент: только арматура и бетон свай/ростверка — ни стен, ни перекрытий, ни лестниц
    this.state.cats = this.state.cats.map((_, i) =>
      i === this.rebarCat || i === floorCat || (k === 1 ? i === slabCat : i === wallCat));
    this.setGhost('walls', 0.03);
    this.setGhost('slabs', k === 1 ? 0.2 : 1);
    if (k === 1) {
      // сваи (−22,9 … −9), ростверк и плита на −8,000; закладные выше −4,6 не попадают
      this.setBand(-22.9, -3.9, 34, mid);
    } else {
      this.setBand(z1 + 0.02, z3, 29, steep);
    }
    this.apply();
  }

  restoreAll() {
    this.rebarSolo = false;
    this.setGhost('slabs', 1);
    const wallCat = this.meta.cats.findIndex(c => c.key === 'walls');
    const wm = this.byCat[wallCat];
    if (wm && wm.userData.origOpacity != null) {
      wm.opacity = wm.userData.origOpacity; wm.transparent = false; wm.depthWrite = true; wm.needsUpdate = true;
    }
    this.state.cats = (this._savedCats && this._savedCats.length === this.state.cats.length)
      ? this._savedCats.slice()
      : this.state.cats.map(() => true);
    this.state.storey = null;
    this.state.explode = 0;
    if (this.controls) this.controls.autoRotateSpeed = 0.42;
    this.setBand(null);
    this.apply();
  }

  /* видимая полоса по высоте: y0..y1 (для армирования) */
  setBand(y0, y1, focusR, dirVec, box) {
    if (y0 == null) {
      this.clip.constant = 1e6;
      this.clipB.constant = 1e6;
    } else {
      this.clip.constant = y1;
      this.clipB.constant = -y0;
    }
    if (box && box.length === 4) {
      this.bx0.constant = -box[0];
      this.bx1.constant = box[1];
      this.bz0.constant = -box[2];
      this.bz1.constant = box[3];
    } else {
      this.bx0.constant = 1e6; this.bx1.constant = 1e6;
      this.bz0.constant = 1e6; this.bz1.constant = 1e6;
    }
    this.band = y0 == null ? null : [y0, y1];
    this.frameBand(y0, y1, focusR, dirVec);
  }

  frameBand(y0, y1, focusR, dirVec) {
    if (!this.camera) return;
    const lo = y0 == null ? this.box.min.y : y0;
    const hi = y0 == null ? this.box.max.y : y1;
    const R = focusR ? focusR * 2 : Math.max(this.size.x, this.size.z);
    const c = this.camera, ctr = this.controls ? this.controls.target : new THREE.Vector3();
    const d0 = dirVec || [0.54, 0.60, 0.78];
    const dir = new THREE.Vector3(d0[0], d0[1], d0[2]).normalize();
    // честный фит по горизонтали и вертикали с учётом пропорций холста
    const W = R * 1.14;
    const H = (hi - lo) * 1.7 + W * 0.34;
    const vf = Math.tan(THREE.MathUtils.degToRad(c.fov / 2));
    const hf = vf * (c.aspect || 1.4);
    const dist = Math.max((H * 0.5) / vf, (W * 0.5) / hf) * 0.94;
    const target = new THREE.Vector3(this.center.x, lo + (hi - lo) * 0.58, this.center.z);
    if (this.controls) this.controls.target.copy(target);
    c.position.copy(target).add(dir.multiplyScalar(dist));
    c.lookAt(target);
    c.updateProjectionMatrix();
  }

  /* кадрирование камеры по видимой части разреза */
  frameCut() {
    if (!this.camera) return;
    const y0 = this.box.min.y;
    const y1 = this.cutY != null ? this.cutY : this.box.max.y;
    const h = Math.max(6, y1 - y0);
    const c = this.camera, ctr = this.controls ? this.controls.target : new THREE.Vector3();
    const dir = new THREE.Vector3().subVectors(c.position, ctr);
    if (dir.lengthSq() < 1e-6) dir.set(0.7, 0.45, 0.9);
    dir.normalize();
    const dist = (h * 0.62) / Math.tan(THREE.MathUtils.degToRad(c.fov / 2)) * 1.32;
    const target = new THREE.Vector3(this.center.x, (y0 + y1) / 2, this.center.z);
    if (this.controls) this.controls.target.copy(target);
    c.position.copy(target).add(dir.multiplyScalar(dist));
    c.lookAt(target);
    c.updateProjectionMatrix();
  }

  /* плиты: полупрозрачные на слайде модели, плотные на титуле */
  setSlabTranslucent(on) {
    const ci = this.meta.cats.findIndex(c => c.key === 'slabs');
    const m = this.byCat[ci];
    if (!m) return;
    m.transparent = !!on;
    m.opacity = on ? 0.42 : 1;
    m.depthWrite = !on;
    m.needsUpdate = true;
  }

  setExplode(v) {
    this.state.explode = v;
    if (v > 0.001) this.state.storey = null;
    this.apply();
  }

  setAutoRotate(on) { this.controls.autoRotate = on; }

  /* ─────────────── оболочка: радиус по этажам ─────────────── */
  envelope() {
    const slabCat = this.meta.cats.findIndex(c => c.key === 'slabs');
    const wallCat = this.meta.cats.findIndex(c => c.key === 'walls');
    let ax = 0, az = 0, n = 0;
    for (const e of this.meta.elems) { ax += (e.b[0] + e.b[3]) / 2; az += (e.b[2] + e.b[5]) / 2; n++; }
    ax /= n; az /= n;
    const out = new Map();
    for (const g of this.groups) {
      if (g.c !== slabCat && g.c !== wallCat) continue;
      let mx = out.get(g.s) || 0;
      for (let k = g.i; k < g.i + g.ic; k++) {
        const v = this.idx[k];
        const d = Math.hypot(this.pos[v * 3] - ax, this.pos[v * 3 + 2] - az);
        if (d > mx) mx = d;
      }
      out.set(g.s, mx);
    }
    return { axis: [ax, az], radii: out };
  }

  /* ─────────────── выбор элемента ─────────────── */
  pick(clientX, clientY) {
    if (!this.loaded) return null;
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.meshes.filter(m => m.visible && m.material !== this.byCatGhost[m.userData.c]), false);
    if (!hits.length) return this.clearSelection();
    const hit = hits[0];
    const g = hit.object.userData;
    const gi = g.i + hit.faceIndex * 3;
    // бинарный поиск элемента
    let lo = 0, hi = this.meta.elems.length - 1, found = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const e = this.meta.elems[mid];
      if (gi < e.i) hi = mid - 1;
      else if (gi >= e.i + e.ic) lo = mid + 1;
      else { found = e; break; }
    }
    if (!found) return null;
    const b = found.b;
    this.selection.box.min.set(b[0], b[1], b[2]);
    this.selection.box.max.set(b[3], b[4], b[5]);
    this.selection.visible = true;
    this.selected = found;
    return found;
  }

  clearSelection() {
    this.selection && (this.selection.visible = false);
    this.selected = null;
    return null;
  }

  /* ─────────────── сцена / рендер ─────────────── */
  attach(stage) {
    if (this.stage === stage) return;
    this.stage = stage;
    stage.appendChild(this.canvas);
    if (!this._bound) {
      this._bound = true;
      this.canvas.addEventListener('pointerdown', (ev) => { this._down = [ev.clientX, ev.clientY]; });
      this.canvas.addEventListener('pointerup', (ev) => {
        if (!this._down) return;
        const dx = ev.clientX - this._down[0], dy = ev.clientY - this._down[1];
        this._down = null;
        if (Math.hypot(dx, dy) < 5) this.onPick && this.onPick(this.pick(ev.clientX, ev.clientY));
      });
      this.canvas.addEventListener('pointerleave', () => { this._down = null; });
    }
    this.resize();
  }

  resize() {
    if (!this.stage) return;
    const w = this.stage.clientWidth || 1, h = this.stage.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  _loop(t) {
    requestAnimationFrame(this._loop);
    const dt = Math.min((t - (this._t || t)) / 1000, 0.05);
    this._t = t;

    if (this._fly) {
      const f = this._fly;
      f.t = Math.min(f.t + dt / 0.9, 1);
      const e = f.t < 0.5 ? 4 * f.t ** 3 : 1 - Math.pow(-2 * f.t + 2, 3) / 2;
      this.camera.position.lerpVectors(f.p0, f.p1, e);
      this.controls.target.lerpVectors(f.t0, f.t1, e);
      if (f.t >= 1) this._fly = null;
    }
    if (!this.active) return;
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
