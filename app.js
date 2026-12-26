import * as db from './db.js';
import { unlock, norm } from './lock.js';

const $ = id => document.getElementById(id);
const fail = message => { $('error').textContent = message; $('error').hidden = false; };
addEventListener('unhandledrejection', e => fail('오류: ' + (e.reason?.message || e.reason)));
$('error').onclick = () => $('error').hidden = true;

const { createShelf, STAGES, PER_STAGE } = await import('./shelf.js').catch(e => {
  fail('3D 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.'); throw e;
});

const bundle = await unlock();
const titleOf = (r, book) => r.title || book.title;
// 직접 넣은 표지가 있으면 그것을, 없으면 제목이 같은 표지를 쓴다
const coverOf = (r, book) => r.cover || bundle.byTitle.get(norm(titleOf(r, book))) || null;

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
// 단계 책장: 배치한 제목을 먼저, 이어서 단계가 확인된 표지. 확인 못 한 것은 "기타"에 꽂는다.
const curated = STAGES.map(([name], stage) => Array.from({ length: PER_STAGE }, (_, i) =>
  ({ id: `${name}-${i + 1}`, stage, n: i + 1, title: bundle.stages[name]?.[i] || '' }))
  .filter(b => b.title || info.has(b.id) || reads[b.id]));
const placed = new Set(curated.flat().map(b => norm(b.title)));
const rest = bundle.covers.filter(c => !placed.has(norm(c.title)));
const fromCover = (stage, offset) => (c, i) => ({ id: 'c-' + norm(c.title), stage, n: offset + i + 1, title: c.title });
const sections = STAGES.map(([name, color], stage) => ({
  key: name, label: 'Stage ' + name, color,
  books: [...curated[stage], ...rest.filter(c => c.stage === name).map(fromCover(stage, curated[stage].length))]
}));
const names = new Set(STAGES.map(([name]) => name));
sections.push({
  key: '기타', label: '기타', color: '#e8ded0',
  books: rest.filter(c => !names.has(c.stage)).map(fromCover(STAGES.length, 0))
});
const allBooks = sections.flatMap(s => s.books);
const shelf = createShelf(sections, book => {
  const r = info.get(book.id) || { title: '' };
  return { title: titleOf(r, book), cover: coverOf(r, book) };
}, book => { if (book) select(book); else close(); });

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
  const cover = r && coverOf(r, selected);
  if (selected) shelf.refresh(selected.id);
  shelf.update(reads, selected?.id);
  if (!selected) return;
  $('title').textContent = titleOf(r, selected) || `${selected.n}번 책`;
  $('thumb').hidden = !cover;
  if (cover) $('thumb').src = url(cover);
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
function bookTab(r) {
  const title = el('input', { value: titleOf(r, selected), placeholder: '영어 책 제목으로 표지 찾기', lang: 'en' });
  const results = el('div', { className: 'covers' });
  const show = () => {
    const q = norm(title.value);
    const found = q ? bundle.covers.filter(c => norm(c.title).includes(q)).sort((a, b) => a.title.length - b.title.length).slice(0, 12) : [];
    results.replaceChildren(...found.map(c => {
      const pick = button('', async () => { r.title = c.title; r.cover = null; await save(r); render(); });
      pick.append(el('img', { src: url(c.blob), alt: '' }), el('small', { textContent: c.title }));
      return pick;
    }));
  };
  title.oninput = show;
  title.onchange = async () => {
    r.title = title.value.trim(); await save(r); shelf.refresh(selected.id);
    $('title').textContent = r.title || `${selected.n}번 책`;
  };
  const file = el('input', { type: 'file', accept: 'image/*', hidden: true });
  file.onchange = () => file.files[0] && setCover(r, file.files[0]);
  show();
  return [title, button('표지 직접 촬영·선택', () => file.click(), 'wide'), file, results];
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
    location.reload();
  } catch { fail('백업 파일을 읽지 못했습니다.'); }
  $('file').value = '';
};

sections.forEach(({ key: name, color }, s) => {
  const b = button(name, () => { close(); shelf.goto(s); });
  b.style.background = color;
  $('stages').append(b);
});
for (const b of $('tabs').children) b.onclick = () => { stopRecording(); tab = b.dataset.tab; card = null; render(); };
$('close').onclick = close;
for (const book of allBooks) $('titles').append(el('option', { value: titleOf(info.get(book.id) || { title: '' }, book) }));
$('search').onchange = () => {
  const q = norm($('search').value);
  if (!q) return;
  const name = b => norm(titleOf(info.get(b.id) || { title: '' }, b));
  const book = allBooks.find(b => name(b) === q) || allBooks.find(b => name(b).includes(q));
  if (!book) return fail('그 제목의 책을 찾지 못했습니다.');
  $('search').value = ''; $('search').blur();
  select(book); shelf.reveal(book.id);
};
render();
