// 비밀번호 화면: covers.enc를 풀 수 있어야 앱이 열린다.
const KEY = 'ort-pass';
export const norm = t => t.toLowerCase().replace(/[^a-z0-9]/g, '');

async function decrypt(file, password) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: file.slice(0, 16), iterations: 600000 },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: file.slice(16, 28) }, key, file.slice(28));
}

function parse(buffer) {
  const size = new DataView(buffer).getUint32(0, true);
  const { stages, covers } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  let offset = 4 + size;
  const list = covers.map(([title, length, stage]) => {
    const blob = new Blob([new Uint8Array(buffer, offset, length)], { type: 'image/jpeg' });
    offset += length;
    return { title, blob, stage };
  });
  return { stages, covers: list, byTitle: new Map(list.map(c => [norm(c.title), c.blob])) };
}

export async function unlock() {
  const screen = document.getElementById('lock'), form = screen.querySelector('form');
  const input = form.querySelector('input'), status = screen.querySelector('p'), submit = form.querySelector('button');
  status.textContent = '불러오는 중…';
  const res = await fetch('covers.enc');
  if (!res.ok) { status.textContent = '자료를 불러오지 못했습니다. 새로 고침해 주세요.'; throw new Error(res.status); }
  const file = new Uint8Array(await res.arrayBuffer());

  const attempt = async password => {
    status.textContent = '확인 중…'; submit.disabled = true;
    try {
      const data = parse(await decrypt(file, password));
      try { localStorage.setItem(KEY, password); } catch {}
      screen.hidden = true;
      return data;
    } catch {
      status.textContent = '비밀번호가 맞지 않습니다.';
      return null;
    } finally { submit.disabled = false; }
  };

  const saved = localStorage.getItem(KEY);
  if (saved) {
    const data = await attempt(saved);
    if (data) return data;
  }
  status.textContent = '비밀번호를 입력해 주세요.';
  submit.disabled = false;
  return new Promise(ok => form.onsubmit = async e => {
    e.preventDefault();
    const data = await attempt(input.value.trim());
    if (data) ok(data);
  });
}
