import * as db from './db.js';

const $ = id => document.getElementById(id);
const fail = message => { $('error').textContent = message; $('error').hidden = false; };
addEventListener('unhandledrejection', e => fail('오류: ' + (e.reason?.message || e.reason)));
$('error').onclick = () => $('error').hidden = true;

const { createShelf, STAGES } = await import('./shelf.js').catch(e => {
  fail('3D 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.'); throw e;
});

const KEY = 'ort-reads';
let reads = {};
try { reads = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}

await db.open();
const info = new Map((await db.all()).map(r => [r.id, r]));
const record = id => {
  if (!info.has(id)) info.set(id, { id, title: '', cover: null, recordings: [], words: [] });
  return info.get(id);
};

let selected = null, tab = 'read', recorder = null, card = null, urls = [];
const shelf = createShelf(book => { if (book) select(book); else close(); });

const url = blob => { const u = URL.createObjectURL(blob); urls.push(u); return u; };
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const button = (text, onclick, className = '') => el('button', { type: 'button', textContent: text, onclick, className });
const save = r => db.put(r);

function select(book) {
  stopRecording();
  selected = book; card = null;
  render();
}
function close() {
  stopRecording();
  selected = null; card = null;
  speechSynthesis?.cancel();
  render();
}

function render() {
  urls.forEach(URL.revokeObjectURL); urls = [];
  const done = Object.keys(reads).length;
  $('total').textContent = `읽은 책 ${done} / ${shelf.total}`;
  $('panel').hidden = !selected;
  const r = selected && record(selected.id);
  shelf.update(reads, selected?.id, r?.cover);
  if (!selected) return;
  $('title').textContent = r.title || `Stage ${STAGES[selected.stage][0]} · ${selected.n}번 책`;
  $('thumb').hidden = !r.cover;
  if (r.cover) $('thumb').src = url(r.cover);
  for (const b of $('tabs').children) b.classList.toggle('on', b.dataset.tab === tab);
  $('body').replaceChildren(...{ read: readTab, record: recordTab, words: wordTab, book: bookTab }[tab](r));
}

/* 읽기 */
function change(delta) {
  const v = Math.max(0, (reads[selected.id] || 0) + delta);
  if (v) reads[selected.id] = v; else delete reads[selected.id];
  try { localStorage.setItem(KEY, JSON.stringify(reads)); } catch { fail('저장 공간이 부족합니다.'); }
  render();
}
const readTab = () => [
  el('p', { textContent: `지금까지 ${reads[selected.id] || 0}회 읽음` }),
  el('div', { className: 'row' }, button('−1', () => change(-1)), button('읽었어요 +1', () => change(1), 'primary'))
];

/* 녹음 */
async function startRecording(r) {
  if (!navigator.mediaDevices || !window.MediaRecorder) return fail('이 브라우저는 녹음을 지원하지 않습니다.');
  const pending = recorder = { cancelled: false };
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { recorder = null; return fail('마이크 권한이 필요합니다. 설정 > Safari > 마이크를 확인해 주세요.'); }
  if (pending.cancelled) return stream.getTracks().forEach(t => t.stop());
  const media = new MediaRecorder(stream), chunks = [];
  media.ondataavailable = e => chunks.push(e.data);
  media.onstop = async () => {
    stream.getTracks().forEach(t => t.stop());
    r.recordings.unshift({ date: Date.now(), blob: new Blob(chunks, { type: media.mimeType }) });
    await save(r);
    if (selected?.id === r.id) render();
  };
  media.start();
  recorder = media;
  render();
}
function stopRecording() {
  if (!recorder) return;
  if (recorder instanceof window.MediaRecorder) recorder.stop(); else recorder.cancelled = true;
  recorder = null;
}
function recordTab(r) {
  const recording = recorder && recorder.state === 'recording';
  const main = recording
    ? button('■ 녹음 끝내기', () => { stopRecording(); render(); }, 'danger wide')
    : button('● 녹음 시작', () => { if (!recorder) startRecording(r); }, 'primary wide');
  const list = r.recordings.map((rec, i) => el('li', {},
    el('small', { textContent: new Date(rec.date).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' }) }),
    el('audio', { controls: true, src: url(rec.blob) }),
    button('삭제', async () => {
      if (!confirm('이 녹음을 삭제할까요?')) return;
      r.recordings.splice(i, 1); await save(r); render();
    })));
  return [main, el('ul', {}, ...list)];
}

/* 단어 */
function speak(text) {
  if (!window.speechSynthesis) return fail('이 브라우저는 발음 듣기를 지원하지 않습니다.');
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-GB'; u.rate = .85;
  speechSynthesis.speak(u);
}
function nextCard(r, previous) {
  // 모르는 단어를 먼저, 방금 본 단어는 건너뛴다
  let pool = r.words.filter(w => !w.known);
  if (!pool.length) pool = r.words;
  const others = pool.filter(w => w !== previous);
  const list = others.length ? others : pool;
  return { word: list[Math.floor(Math.random() * list.length)], open: false };
}
function wordTab(r) {
  if (card) {
    const answer = async known => { card.word.known = known; await save(r); card = nextCard(r, card.word); render(); };
    return [
      el('div', { className: 'card' }, el('strong', { textContent: card.word.en }),
        el('span', { textContent: card.open ? card.word.ko || '(뜻 없음)' : '' })),
      el('div', { className: 'row' }, button('🔊 듣기', () => speak(card.word.en)),
        button('뜻 보기', () => { card.open = true; render(); })),
      el('div', { className: 'row' }, button('몰라요', () => answer(false), 'danger'), button('알아요', () => answer(true), 'primary')),
      button('카드 끝내기', () => { card = null; render(); }, 'wide')
    ];
  }
  const en = el('input', { placeholder: '영어 단어', autocapitalize: 'off', lang: 'en' });
  const ko = el('input', { placeholder: '뜻' });
  const form = el('form', { className: 'row' }, en, ko, el('button', { textContent: '추가', className: 'primary' }));
  form.onsubmit = async e => {
    e.preventDefault();
    if (!en.value.trim()) return;
    r.words.push({ en: en.value.trim(), ko: ko.value.trim(), known: false });
    await save(r); render();
  };
  const list = r.words.map((w, i) => el('li', {},
    button('🔊', () => speak(w.en)),
    el('span', { textContent: `${w.known ? '✓ ' : ''}${w.en} — ${w.ko}` }),
    button('삭제', async () => { r.words.splice(i, 1); await save(r); render(); })));
  const start = r.words.length ? [button(`카드 학습 (${r.words.length}개)`, () => { card = nextCard(r); render(); }, 'wide')] : [];
  return [form, ...start, el('ul', {}, ...list)];
}

/* 책 정보: 제목과 표지 (기기에만 저장) */
async function shrink(blob) {
  const img = await createImageBitmap(blob);
  const scale = Math.min(1, 600 / img.height);
  const c = el('canvas', { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  img.close();
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('이미지 변환 실패')), 'image/jpeg', .85));
}
async function setCover(r, blob) {
  r.cover = await shrink(blob);
  await save(r); render();
}
async function searchCovers(r, title, results) {
  results.textContent = '찾는 중…';
  try {
    const q = new URLSearchParams({ title, fields: 'title,cover_i', limit: '20' });
    const res = await fetch('https://openlibrary.org/search.json?' + q);
    if (!res.ok) throw new Error(res.status);
    const found = (await res.json()).docs.filter(d => d.cover_i);
    if (!found.length) return results.textContent = '표지를 찾지 못했습니다. 직접 촬영해 주세요.';
    results.replaceChildren(...found.map(d => {
      const src = `https://covers.openlibrary.org/b/id/${d.cover_i}`;
      const pick = button('', async () => {
        try {
          const img = await fetch(src + '-L.jpg');
          if (!img.ok) throw new Error(img.status);
          await setCover(r, await img.blob());
        } catch { fail('표지를 내려받지 못했습니다.'); }
      });
      pick.append(el('img', { src: src + '-S.jpg', alt: d.title }), el('small', { textContent: d.title }));
      return pick;
    }));
  } catch { results.textContent = '검색에 실패했습니다. 인터넷 연결을 확인해 주세요.'; }
}
function bookTab(r) {
  const title = el('input', { value: r.title, placeholder: '영어 책 제목', lang: 'en' });
  const results = el('div', { className: 'covers' });
  const keepTitle = async () => { r.title = title.value.trim(); await save(r); $('title').textContent = r.title || `${selected.n}번 책`; };
  title.onchange = keepTitle;
  const file = el('input', { type: 'file', accept: 'image/*', hidden: true });
  file.onchange = () => file.files[0] && setCover(r, file.files[0]);
  return [
    title,
    el('div', { className: 'row' },
      button('웹에서 표지 찾기', async () => {
        await keepTitle();
        if (r.title) searchCovers(r, r.title, results); else results.textContent = '제목을 먼저 입력해 주세요.';
      }, 'primary'),
      button('표지 촬영·선택', () => file.click())),
    file, results
  ];
}

/* 백업: 모든 기록을 파일 하나로 */
const toData = blob => new Promise((ok, no) => {
  const f = new FileReader();
  f.onload = () => ok(f.result); f.onerror = () => no(f.error);
  f.readAsDataURL(blob);
});
const fromData = async data => (await fetch(data)).blob();

$('export').onclick = async () => {
  const books = await Promise.all([...info.values()].map(async r => ({
    ...r,
    cover: r.cover && await toData(r.cover),
    recordings: await Promise.all(r.recordings.map(async x => ({ date: x.date, blob: await toData(x.blob) })))
  })));
  const a = el('a', {
    href: URL.createObjectURL(new Blob([JSON.stringify({ reads, books })], { type: 'application/json' })),
    download: `ort-backup-${new Date().toISOString().slice(0, 10)}.json`
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};
$('import').onclick = () => $('file').click();
$('file').onchange = async () => {
  const f = $('file').files[0];
  if (!f || !confirm('백업 파일의 기록으로 같은 책의 기록을 덮어씁니다. 계속할까요?')) return;
  try {
    const data = JSON.parse(await f.text());
    for (const b of data.books) {
      // 백업 안의 data: URL만 허용한다
      const blob = v => { if (!String(v).startsWith('data:')) throw new Error('형식 오류'); return fromData(v); };
      const r = {
        id: b.id, title: b.title || '', words: b.words || [],
        cover: b.cover ? await blob(b.cover) : null,
        recordings: await Promise.all((b.recordings || []).map(async x => ({ date: x.date, blob: await blob(x.blob) })))
      };
      await save(r); info.set(r.id, r);
    }
    Object.assign(reads, data.reads);
    localStorage.setItem(KEY, JSON.stringify(reads));
    render();
  } catch { fail('백업 파일을 읽지 못했습니다.'); }
  $('file').value = '';
};

STAGES.forEach(([name, color], s) => {
  const b = button(name, () => { close(); shelf.goto(s); });
  b.style.background = color;
  $('stages').append(b);
});
for (const b of $('tabs').children) b.onclick = () => { stopRecording(); tab = b.dataset.tab; card = null; render(); };
$('close').onclick = close;
render();
