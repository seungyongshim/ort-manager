// three.js 3D 책장. ORT는 얇아 책등이 없으므로, 표지를 비스듬히 겹쳐 꽂는다.
import * as THREE from 'three';

// 단계별 권수는 임시값. 보유 세트 목록을 받으면 교체한다.
export const STAGES = [
  ['1', '#b79ad6'], ['1+', '#f29ac0'], ['2', '#e0483e'], ['3', '#f4cf3a'], ['4', '#6fc3e8'],
  ['5', '#4caf50'], ['6', '#f08c2e'], ['7', '#2fb8ac'], ['8', '#8e5bb5'], ['9', '#c9a227'],
  ['10', '#e6e6e6'], ['11', '#b7d94c'], ['12', '#d9a066'], ['13', '#b8b8c4'], ['14', '#d88a8a'], ['15', '#8fa8d8'], ['16', '#a9c9a4']
];
export const PER_STAGE = 24;
const PER_ROW = 12, ROWS = PER_STAGE / PER_ROW;
const GAP = 2.6, SPACING = 0.95, W = 1.45, H = 1.9, TILT = 0.4, TOP = 2.1;

// sections: [{ label, color, books }] / getFace(book) → { title, cover }
export function createShelf(sections, getFace, onPick) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  document.body.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#1d1712');
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 200);
  scene.add(new THREE.HemisphereLight('#fff6e8', '#4a3424', 2));
  const sun = new THREE.DirectionalLight('#ffffff', 1.4);
  sun.position.set(4, 8, 10);
  scene.add(sun);

  const addMesh = (geo, mat, x, y, z) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); scene.add(m); return m;
  };
  const width = (PER_ROW - 1) * SPACING + W + 0.8;
  const wood = new THREE.MeshStandardMaterial({ color: '#8a5a36', roughness: .8 });
  const back = new THREE.MeshStandardMaterial({ color: '#4d3222' });
  const bookGeo = new THREE.BoxGeometry(W, H, 0.04);
  const faceGeo = new THREE.PlaneGeometry(W, H);
  const plankGeo = new THREE.BoxGeometry(width, .34, 1.6);
  const backGeo = new THREE.BoxGeometry(width, GAP, .2);
  const markGeo = new THREE.CircleGeometry(0.17, 5);
  const markMat = new THREE.MeshBasicMaterial({ color: '#ffd93b' });
  const rows = [], byId = new Map(), starts = [];

  function texture(canvas) {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  }

  function label(text, color) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 56;
    const g = c.getContext('2d');
    g.fillStyle = color; g.fillRect(0, 0, 256, 56);
    g.fillStyle = '#1d1712'; g.font = 'bold 38px sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 30);
    return new THREE.MeshBasicMaterial({ map: texture(c) });
  }

  // 표지 그림. 표지가 없으면 단계 색 바탕에 제목이나 번호를 적는다.
  function paintFace(title, n, color, image) {
    const c = document.createElement('canvas');
    c.width = image ? 192 : 96; c.height = image ? 252 : 126;
    const g = c.getContext('2d');
    if (image) g.drawImage(image, 0, 0, c.width, c.height);
    else {
      g.fillStyle = color; g.fillRect(0, 0, 96, 126);
      g.fillStyle = '#1d1712'; g.font = 'bold 13px sans-serif'; g.textBaseline = 'top';
      let line = '', y = 34;
      for (const word of (title || String(n)).split(' ')) {
        if (line && g.measureText(line + ' ' + word).width > 84) { g.fillText(line, 8, y, 84); line = ''; y += 17; }
        line = line ? line + ' ' + word : word;
      }
      g.fillText(line, 8, y, 84);
    }
    return new THREE.MeshBasicMaterial({ map: texture(c) });
  }

  sections.forEach(section => {
    const mat = new THREE.MeshStandardMaterial({ color: section.color, roughness: .6 });
    const blank = new THREE.MeshBasicMaterial({ color: section.color });
    const first = rows.length;
    starts.push(first);
    section.books.forEach((book, i) => {
      const row = first + Math.floor(i / PER_ROW);
      const b = addMesh(bookGeo, mat, (i % PER_ROW - (PER_ROW - 1) / 2) * SPACING, -row * GAP, 0);
      b.rotation.y = TILT;
      b.userData = { book, row, color: section.color, blank, shown: null };
      const face = new THREE.Mesh(faceGeo, blank);
      face.position.z = .022;
      const mark = new THREE.Mesh(markGeo, markMat);
      mark.position.set(-W / 2 + .22, H / 2 - .22, .03);
      mark.visible = false;
      b.add(face, mark);
      (rows[row] ||= []).push(b);
      byId.set(book.id, b);
    });
    for (let row = first; row < rows.length; row++) {
      addMesh(plankGeo, wood, 0, -row * GAP - H / 2 - .17, 0);
      addMesh(backGeo, back, 0, -row * GAP, -.9);
    }
    addMesh(new THREE.PlaneGeometry(1.5, .33), label(section.label, section.color),
      -width / 2 + .85, -first * GAP - H / 2 - .17, .81);
  });
  const books = rows.flat();

  // 화면 근처의 표지만 메모리에 올린다 (900권 이상이라 전부 올리면 iPad가 버티지 못한다)
  const loaded = new Set();
  function setMaterial(b, material) {
    const face = b.children[0];
    if (face.material !== b.userData.blank) { face.material.map.dispose(); face.material.dispose(); }
    face.material = material;
  }
  async function load(b) {
    const data = b.userData, ticket = data.shown = {};
    loaded.add(b);
    const { title, cover } = getFace(data.book);
    const image = cover ? await createImageBitmap(cover).catch(() => null) : null;
    if (data.shown === ticket) { setMaterial(b, paintFace(title, data.book.n, data.color, image)); draw(); }
    image?.close();
  }
  function stream() {
    const center = Math.round(-camY / GAP), reach = Math.ceil(viewH / GAP / 2) + 2;
    for (const b of loaded) {
      if (Math.abs(b.userData.row - center) <= reach + 2) continue;
      b.userData.shown = null; setMaterial(b, b.userData.blank); loaded.delete(b);
    }
    for (let r = Math.max(0, center - reach); r <= Math.min(rows.length - 1, center + reach); r++)
      for (const b of rows[r] || []) if (!b.userData.shown) load(b);
  }

  let camY = 0, queued = false, viewH = 10, glide = 0;
  const bottom = -(rows.length - 1) * GAP - 1.8;

  function draw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      camera.position.y = camY;
      renderer.render(scene, camera);
    });
  }
  const scrollTo = y => { camY = Math.min(TOP - viewH / 2, Math.max(bottom + viewH / 2, y)); stream(); draw(); };
  const scrollToRow = row => { cancelAnimationFrame(glide); scrollTo(-row * GAP + TOP - viewH / 2); };

  // 선택한 책은 앞으로 나와 정면을 본다
  function update(reads, selectedId) {
    for (const b of books) {
      const picked = b.userData.book.id === selectedId;
      b.rotation.y = picked ? 0 : TILT;
      b.position.z = picked ? 1.3 : 0;
      b.scale.setScalar(picked ? 1.12 : 1);
      b.children[1].visible = reads[b.userData.book.id] > 0;
    }
    draw();
  }
  function refresh(id) {
    const b = byId.get(id);
    if (b?.userData.shown) load(b);
  }

  const ray = new THREE.Raycaster(), point = new THREE.Vector2();
  const el = renderer.domElement;
  const unitsPerPixel = () => viewH / innerHeight;
  let start = null;
  // 손가락을 튕기면 미끄러지듯 넘어간다
  function fling(speed) {
    let last = performance.now();
    const step = now => {
      const dt = Math.min(now - last, 50); last = now;
      const before = camY;
      scrollTo(camY + speed * dt);
      speed *= Math.exp(-dt / 325);
      if (camY !== before && Math.abs(speed) > .001) glide = requestAnimationFrame(step);
    };
    glide = requestAnimationFrame(step);
  }
  el.addEventListener('pointerdown', e => {
    if (!e.isPrimary) return;
    cancelAnimationFrame(glide);
    start = { x: e.clientX, y: e.clientY, camY, moved: false, lastY: e.clientY, time: e.timeStamp, speed: 0 };
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', e => {
    if (!start || !e.isPrimary) return;
    const dy = e.clientY - start.y;
    if (Math.hypot(e.clientX - start.x, dy) > 8) start.moved = true;
    if (!start.moved) return;
    start.speed = (e.clientY - start.lastY) * unitsPerPixel() / Math.max(e.timeStamp - start.time, 8);
    start.lastY = e.clientY; start.time = e.timeStamp;
    scrollTo(start.camY + dy * unitsPerPixel());
  });
  el.addEventListener('pointerup', e => {
    if (!start || !e.isPrimary) return;
    if (!start.moved) {
      point.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      ray.setFromCamera(point, camera);
      onPick(ray.intersectObjects(books, false)[0]?.object.userData.book || null);
    } else if (e.timeStamp - start.time < 80) fling(start.speed);
    start = null;
  });
  el.addEventListener('pointercancel', () => start = null);
  el.addEventListener('wheel', e => { cancelAnimationFrame(glide); scrollTo(camY - e.deltaY * unitsPerPixel()); }, { passive: true });

  function resize() {
    const top = camY + viewH / 2;
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    const half = Math.tan(camera.fov * Math.PI / 360);
    camera.position.z = Math.max((width + .5) / (2 * half * camera.aspect), 12);
    viewH = 2 * half * camera.position.z;
    camera.updateProjectionMatrix();
    scrollTo(top - viewH / 2);
  }
  camY = TOP - 5;
  addEventListener('resize', resize);
  resize();
  scrollToRow(0);

  return {
    update, refresh, total: books.length,
    goto: section => scrollToRow(starts[section]),
    reveal: id => { const b = byId.get(id); if (b) scrollToRow(b.userData.row); }
  };
}
