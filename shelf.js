// three.js 3D 책장
import * as THREE from 'three';

// 단계별 권수는 임시값. 보유 세트 목록을 받으면 교체한다.
export const STAGES = [
  ['1', '#b79ad6'], ['1+', '#f29ac0'], ['2', '#e0483e'], ['3', '#f4cf3a'], ['4', '#6fc3e8'],
  ['5', '#4caf50'], ['6', '#f08c2e'], ['7', '#2fb8ac'], ['8', '#8e5bb5'], ['9', '#c9a227']
];
export const PER_STAGE = 24;
const GAP = 3.2, SPACING = 0.46;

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
  const width = PER_STAGE * SPACING + 0.8;
  const wood = new THREE.MeshStandardMaterial({ color: '#8a5a36', roughness: .8 });
  const back = new THREE.MeshStandardMaterial({ color: '#4d3222' });
  const bookGeo = new THREE.BoxGeometry(0.4, 2.2, 1.4);
  const bandGeo = new THREE.BoxGeometry(.41, .18, 1.41);
  const bandMat = new THREE.MeshStandardMaterial({ color: '#fff1a8', emissive: '#806a10' });
  const books = [];

  function label(text, color) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 72;
    const g = c.getContext('2d');
    g.fillStyle = color; g.fillRect(0, 0, 256, 72);
    g.fillStyle = '#1d1712'; g.font = 'bold 42px sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 38);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({ map: t });
  }

  STAGES.forEach(([name, color], s) => {
    const y = -s * GAP;
    addMesh(new THREE.BoxGeometry(width, .2, 1.8), wood, 0, y - 1.22, 0);
    addMesh(new THREE.BoxGeometry(width, GAP, .2), back, 0, y, -1);
    addMesh(new THREE.PlaneGeometry(1.8, .5), label('Stage ' + name, color), -width / 2 + 1.1, y - 1.22, .92);
    const mat = new THREE.MeshStandardMaterial({ color, roughness: .6 });
    for (let n = 0; n < PER_STAGE; n++) {
      const b = addMesh(bookGeo, mat, (n - (PER_STAGE - 1) / 2) * SPACING, y, 0);
      b.userData = { id: name + '-' + (n + 1), stage: s, n: n + 1, mat };
      const band = new THREE.Mesh(bandGeo, bandMat);
      band.position.y = .75; b.add(band);
      books.push(b);
    }
  });

  let camY = 0, queued = false, coverMats = null;
  const maxDown = -(STAGES.length - 1) * GAP;

  function draw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      camera.position.y = camY;
      renderer.render(scene, camera);
    });
  }
  const scrollTo = y => { camY = Math.min(0, Math.max(maxDown, y)); draw(); };

  function dropCover() {
    coverMats?.forEach(m => { if (m.map) { m.map.image.close?.(); m.map.dispose(); m.dispose(); } });
    coverMats = null;
  }

  let ticket = 0;
  // 선택한 책은 앞으로 나와 돌아서며 표지를 보여준다
  async function update(reads, selectedId, cover) {
    const mine = ++ticket;
    const bitmap = cover ? await createImageBitmap(cover, { imageOrientation: 'flipY' }).catch(() => null) : null;
    if (mine !== ticket) { bitmap?.close(); return; }
    dropCover();
    for (const b of books) {
      const read = reads[b.userData.id] > 0, picked = b.userData.id === selectedId;
      b.children[0].visible = read && !picked;
      b.rotation.y = picked ? -Math.PI / 2 : 0;
      b.position.z = picked ? 1.6 : read ? .25 : 0;
      b.material = b.userData.mat;
      if (picked && bitmap) {
        const map = new THREE.Texture(bitmap);
        map.flipY = false; map.colorSpace = THREE.SRGBColorSpace; map.needsUpdate = true;
        coverMats = Array(6).fill(b.userData.mat);
        coverMats[0] = new THREE.MeshBasicMaterial({ map });
        b.material = coverMats;
      }
    }
    draw();
  }

  const ray = new THREE.Raycaster(), point = new THREE.Vector2();
  const el = renderer.domElement;
  const unitsPerPixel = () => 2 * camera.position.z * Math.tan(camera.fov * Math.PI / 360) / innerHeight;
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
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    const half = Math.tan(camera.fov * Math.PI / 360);
    camera.position.z = Math.max((width + .6) / (2 * half * camera.aspect), 12);
    camera.updateProjectionMatrix();
    draw();
  }
  addEventListener('resize', resize);
  resize();

  return { update, goto: s => scrollTo(-s * GAP), total: books.length };
}
