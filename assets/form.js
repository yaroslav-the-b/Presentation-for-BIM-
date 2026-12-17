/* Живая анимация формообразования: прямые стержни закручиваются в гиперболоид.
   Стоит на слайде 02 в четвёртой ячейке, поверх стилей презентации. */
import * as THREE from './vendor/three.module.js';

const canvas = document.getElementById('formAnim');
if (canvas) {
  const W = 590, H = 1405;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(W, H, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(23, W / H, 1, 6000);
  camera.position.set(196, 108, 300);
  camera.lookAt(0, 2, 0);

  scene.add(new THREE.HemisphereLight(0xffffff, 0xdfe6ec, 1.05));
  const key = new THREE.DirectionalLight(0xffffff, 2.05); key.position.set(-170, 250, 210); scene.add(key);
  const fill = new THREE.DirectionalLight(0xeaf1f7, 0.9); fill.position.set(210, 40, -90); scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffffff, 0.55); rim.position.set(40, -190, -150); scene.add(rim);

  const HGT = 132, R = 27, N = 30, THETA_MAX = THREE.MathUtils.degToRad(106);
  const group = new THREE.Group();
  scene.add(group);

  const steelA = new THREE.MeshStandardMaterial({ color: '#446b96', roughness: 0.38, metalness: 0.42 });
  const steelB = new THREE.MeshStandardMaterial({ color: '#2b4f7c', roughness: 0.38, metalness: 0.42 });

  /* единичный стержень: тянется масштабом и поворотом, геометрия общая */
  const unit = new THREE.CylinderGeometry(0.5, 0.5, 1, 7, 1);
  const bars = [];
  for (let f = 0; f < 2; f++) {
    for (let i = 0; i < N; i++) {
      const m = new THREE.Mesh(unit, i % 2 ? steelA : steelB);
      m.userData = { a: (i / N) * Math.PI * 2, sign: f === 0 ? 1 : -1, r: 0.52 };
      group.add(m); bars.push(m);
    }
  }

  /* опорные кольца и диск */
  const ringPts = [];
  for (let i = 0; i <= 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    ringPts.push(new THREE.Vector3(Math.cos(a) * R, 0, Math.sin(a) * R));
  }
  const ringGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ringPts), 180, 0.95, 8, true);
  const ringA = new THREE.Mesh(ringGeo, steelB); ringA.position.y = -HGT / 2; group.add(ringA);
  const ringB = new THREE.Mesh(ringGeo, steelB); ringB.position.y = HGT / 2; group.add(ringB);

  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(R * 0.999, R * 0.999, 1.6, 96),
    new THREE.MeshStandardMaterial({ color: '#c2cad2', roughness: 0.9, metalness: 0.02 })
  );
  cap.position.y = HGT / 2 + 0.8; group.add(cap);

  const up = new THREE.Vector3(0, 1, 0);
  const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), dir = new THREE.Vector3();

  function setTheta(theta) {
    for (const m of bars) {
      const { a, sign } = m.userData;
      const a1 = a + sign * theta;
      p0.set(Math.cos(a) * R, -HGT / 2, Math.sin(a) * R);
      p1.set(Math.cos(a1) * R, HGT / 2, Math.sin(a1) * R);
      dir.subVectors(p1, p0);
      const len = dir.length();
      m.position.copy(p0).addScaledVector(dir, 0.5);
      m.quaternion.setFromUnitVectors(up, dir.normalize());
      m.scale.set(m.userData.r * 2, len, m.userData.r * 2);
    }
  }

  /* цикл: цилиндр → гиперболоид → пауза → обратно */
  const T = 9000;                       // период, мс
  let visible = true;
  try {
    const io = new IntersectionObserver((e) => { visible = e[0].isIntersecting; }, { threshold: 0.05 });
    io.observe(canvas);
  } catch (_) { /* нет IntersectionObserver — просто крутим всегда */ }

  let t0 = performance.now(), prevSlide = null;
  function loop(now) {
    requestAnimationFrame(loop);
    /* при входе на слайд 02 начинаем с прямых стержней */
    const cur = document.body.dataset.slide;
    if (cur !== prevSlide) {
      prevSlide = cur;
      if (cur === '1') t0 = now - 0.50 * T;
    }
    if (!visible || document.hidden) return;
    const t = ((now - t0) % T) / T;             // 0..1
    let k;
    if (t < 0.18) k = 1;                              // готовая форма
    else if (t < 0.40) k = 1 - easeInOut((t - 0.18) / 0.22);   // раскручивается
    else if (t < 0.52) k = 0;                          // стержневой цилиндр
    else if (t < 0.80) k = easeInOut((t - 0.52) / 0.28);       // закручивается
    else k = 1;
    setTheta(THETA_MAX * k);
    window.__formK = k;
    group.rotation.y = now * 0.00012;
    renderer.render(scene, camera);
  }
  function easeInOut(x) { return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; }

  setTheta(THETA_MAX);
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
