// three.js 3D 책장. ORT는 얇아 책등이 없으므로, 표지를 비스듬히 겹쳐 꽂는다.
import * as THREE from 'three';

// 단계별 권수는 임시값. 보유 세트 목록을 받으면 교체한다.
export const STAGES = [
  ['1', '#b79ad6'], ['1+', '#f29ac0'], ['2', '#e0483e'], ['3', '#f4cf3a'], ['4', '#6fc3e8'],
  ['5', '#4caf50'], ['6', '#f08c2e'], ['7', '#2fb8ac'], ['8', '#8e5bb5'], ['9', '#c9a227']
];
export const PER_STAGE = 24;
const PER_ROW = 12, ROWS = PER_STAGE / PER_ROW;
const GAP = 2.6, SPACING = 0.95, W = 1.45, H = 1.9, TILT = 0.4, TOP = 2.1;

export function createShelf(onPick) {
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
  const markGeo = new THREE.CircleGeometry(0.17, 5);
  const markMat = new THREE.MeshBasicMaterial({ color: '#ffd93b' });
  const books = [];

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

  STAGES.forEach(([name, color], s) => {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: .6 });
    for (let n = 0; n < PER_STAGE; n++) {
      const row = s * ROWS + Math.floor(n / PER_ROW), y = -row * GAP;
      const x = (n % PER_ROW - (PER_ROW - 1) / 2) * SPACING;
      const b = addMesh(bookGeo, mat, x, y, 0);
      b.userData = { id: name + '-' + (n + 1), stage: s, n: n + 1 };
      const face = new THREE.Mesh(faceGeo, paintFace('', n + 1, color));
      face.position.z = .022;
      const mark = new THREE.Mesh(markGeo, markMat);
      mark.position.set(-W / 2 + .22, H / 2 - .22, .03);
      mark.visible = false;
      b.add(face, mark);
      books.push(b);
    }
    for (let r = 0; r < ROWS; r++) {
      const y = -(s * ROWS + r) * GAP;
      addMesh(new THREE.BoxGeometry(width, .34, 1.6), wood, 0, y - H / 2 - .17, 0);
      addMesh(new THREE.BoxGeometry(width, GAP, .2), back, 0, y, -.9);
    }
    addMesh(new THREE.PlaneGeometry(1.5, .33), label('Stage ' + name, color),
      -width / 2 + .85, -s * ROWS * GAP - H / 2 - .17, .81);
  });

  const byId = new Map(books.map(b => [b.userData.id, b]));
  async function setFace(id, title, cover) {
    const b = byId.get(id), data = b.userData;
    if ((data.title || '') === title && (data.cover || null) === cover) return;
    data.title = title; data.cover = cover;
    const image = cover ? await createImageBitmap(cover).catch(() => null) : null;
    if (data.title === title && data.cover === cover) {
      const face = b.children[0];
      face.material.map.dispose(); face.material.dispose();
      face.material = paintFace(title, data.n, STAGES[data.stage][1], image);
      draw();
    }
    image?.close();
  }

  let camY = 0, queued = false, viewH = 10;
  const bottom = -(STAGES.length * ROWS - 1) * GAP - 1.8;

  function draw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      camera.position.y = camY;
      renderer.render(scene, camera);
    });
  }
  const scrollTo = y => { camY = Math.min(TOP - viewH / 2, Math.max(bottom + viewH / 2, y)); draw(); };

  // 선택한 책은 앞으로 나와 정면을 본다
  function update(reads, selectedId) {
    for (const b of books) {
      const picked = b.userData.id === selectedId;
      b.rotation.y = picked ? 0 : TILT;
      b.position.z = picked ? 1.3 : 0;
      b.scale.setScalar(picked ? 1.12 : 1);
      b.children[1].visible = reads[b.userData.id] > 0;
    }
    draw();
  }

  const ray = new THREE.Raycaster(), point = new THREE.Vector2();
  const el = renderer.domElement;
  const unitsPerPixel = () => viewH / innerHeight;
  let start = null;
  el.addEventListener('pointerdown', e => {
    if (!e.isPrimary) return;
    start = { x: e.clientX, y: e.clientY, camY, moved: false };
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', e => {
    if (!start || !e.isPrimary) return;
    const dy = e.clientY - start.y;
    if (Math.hypot(e.clientX - start.x, dy) > 8) start.moved = true;
    if (start.moved) scrollTo(start.camY + dy * unitsPerPixel());
  });
  el.addEventListener('pointerup', e => {
    if (!start || !e.isPrimary) return;
    if (!start.moved) {
      point.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      ray.setFromCamera(point, camera);
      onPick(ray.intersectObjects(books, false)[0]?.object.userData || null);
    }
    start = null;
  });
  el.addEventListener('pointercancel', () => start = null);
  el.addEventListener('wheel', e => scrollTo(camY - e.deltaY * unitsPerPixel()), { passive: true });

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
  camY = TOP - viewH / 2;
  addEventListener('resize', resize);
  resize();

  return {
    update, setFace, books: books.map(b => b.userData), total: books.length,
    goto: s => scrollTo(-s * ROWS * GAP + TOP - viewH / 2)
  };
}
