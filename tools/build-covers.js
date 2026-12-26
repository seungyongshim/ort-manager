// Open Library에서 표지를 받아 비밀번호로 암호화한 covers.enc를 만든다.
// 원본 이미지와 비밀번호는 저장소 밖(상위 폴더)에 둔다.
// 사용: node tools/build-covers.js   (비밀번호를 바꾸려면 ../ort-password.txt를 고친 뒤 다시 실행)
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const repo = path.resolve(__dirname, '..');
const cache = path.resolve(repo, '../ort-covers');
const passwordFile = path.resolve(repo, '../ort-password.txt');
const headers = { 'user-agent': 'generic-client' };
const norm = t => t.toLowerCase().replace(/[^a-z0-9]/g, '');

// 단계별 대표 이야기책. 기억에 의존한 배치이므로 보유 세트와 대조해 고친다.
const STAGE_TITLES = {
  '1': ['Six in a Bed', 'Fun at the Beach', 'A Good Trick', 'The Pancake', 'Who Is It?', 'The Journey'],
  '1+': ['Floppy Floppy', 'The Headache', 'Hats', 'Big Feet', 'Up and Down', 'Reds and Blues'],
  '2': ['A New Dog', 'New Trainers', 'What a Bad Dog!', "The Toys' Party", 'The Dream', 'The Go-kart', 'The Water Fight', 'The Foggy Day'],
  '3': ['The Rope Swing', 'By the Stream', 'On the Sand', 'The Egg Hunt', "Kipper's Balloon", "Kipper's Birthday", 'Nobody Got Wet', 'Poor Old Mum!'],
  '4': ['House for Sale', 'The New House', 'Come In!', 'The Secret Room', 'The Play', 'The Storm', 'The Balloon', 'The Wedding', 'The Camcorder', 'The Weather Vane'],
  '5': ['The Magic Key', 'Pirate Adventure', 'The Dragon Tree', 'Gran', 'Castle Adventure', 'Village in the Snow', 'The Great Race', 'The Whatsit', 'Underground Adventure', 'Vanishing Cream'],
  '6': ['In the Garden', 'Kipper and the Giant', 'The Outing', 'Land of the Dinosaurs', 'Robin Hood', 'The Treasure Chest', 'The Laughing Princess', 'Rotten Apples'],
  '7': ['Red Planet', 'Lost in the Jungle', 'The Broken Roof', 'The Lost Key', 'The Willow Pattern Plot', 'Submarine Adventure', 'The Bully', 'The Hunt for Gold', 'Chinese Adventure', 'The Motorway'],
  '8': ['The Kidnappers', 'Viking Adventure', 'The Rainbow Machine', 'The Flying Carpet', 'A Day in London', 'Victorian Adventure', 'Christmas Adventure', 'The Flying Elephant'],
  '9': ['Green Island', 'Storm Castle', 'Superdog', 'The Litter Queen', 'The Quest', 'Survival Adventure']
};

async function search() {
  const all = new Map();
  for (const q of ['"oxford reading tree"', 'publisher:oxford author:"roderick hunt"']) {
    for (let page = 1; page <= 30; page++) {
      const u = 'https://openlibrary.org/search.json?' + new URLSearchParams(
        { q, fields: 'key,title,cover_i,author_name', limit: '100', page });
      const res = await fetch(u, { headers });
      if (!res.ok) throw new Error(`검색 실패 ${res.status}`);
      const { docs } = await res.json();
      docs.forEach(d => all.set(d.key, d));
      if (docs.length < 100) break;
    }
  }
  return [...all.values()];
}

async function download(id) {
  const file = path.join(cache, `${Number(id)}.jpg`);
  if (fs.existsSync(file)) return fs.readFileSync(file);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`https://covers.openlibrary.org/b/id/${Number(id)}-M.jpg?default=false`, { headers });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(res.status);
      const data = Buffer.from(await res.arrayBuffer());
      if (data[0] !== 0xff || data[1] !== 0xd8) return null; // JPEG만
      fs.writeFileSync(file, data);
      return data;
    } catch { await new Promise(r => setTimeout(r, 2000 * (attempt + 1))); }
  }
  return null;
}

// 판본의 시리즈 표기("Stage 5" 등)로 단계를 정한다. 표기가 없으면 빈 값.
async function findStages(docs) {
  const file = path.join(cache, 'editions.json');
  const known = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const queue = docs.filter(d => !known[d.cover_i]);
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let d; (d = queue.pop());) {
      try {
        const res = await fetch(`https://openlibrary.org${d.key}/editions.json?limit=50`, { headers });
        if (!res.ok) throw new Error(res.status);
        known[d.cover_i] = (await res.json()).entries.map(e => ({
          text: [e.title, e.subtitle, ...(e.series || []), e.edition_name].filter(Boolean).join(' | '), covers: e.covers || [] }));
      } catch (e) { console.warn('판본 조회 실패', d.key, e.message); }
    }
  }));
  fs.writeFileSync(file, JSON.stringify(known));
  // "Stages 6-7" 같은 묶음 표기는 제외
  const re = /\bstages?\s*(\d+\+?)(?!\s*[-–&\d])/i;
  return d => {
    const editions = known[d.cover_i] || [];
    const sameCover = editions.filter(e => e.covers.includes(d.cover_i));
    const found = [...sameCover, ...editions].map(e => e.text.match(re)?.[1]).find(Boolean) || '';
    return found === '1+' ? found : found.replace('+', '');
  };
}

function password() {
  if (!fs.existsSync(passwordFile)) {
    const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
    const group = () => Array.from({ length: 4 }, () => abc[crypto.randomInt(abc.length)]).join('');
    fs.writeFileSync(passwordFile, [group(), group(), group()].join('-') + '\n');
  }
  const value = fs.readFileSync(passwordFile, 'utf8').replace(/^\uFEFF/, '').trim();
  if (value.length < 8) throw new Error('비밀번호는 8자 이상이어야 합니다.');
  return value;
}

(async () => {
  fs.mkdirSync(cache, { recursive: true });
  const best = new Map();
  const score = d => /hunt|brychta/i.test(d.author_name?.join() || '') ? 1 : 0;
  for (const d of await search()) {
    if (!d.cover_i || /oxford reading tree|\bstages?\b|\bpack\b|teacher|workbook|guide|handbook/i.test(d.title)) continue;
    const key = norm(d.title);
    if (key && (!best.has(key) || score(d) > score(best.get(key)))) best.set(key, d);
  }
  const stageOf = await findStages([...best.values()]);
  const queue = [...best.values()], covers = [];
  console.log('표지 후보', queue.length);
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let d; (d = queue.pop());) {
      const data = await download(d.cover_i);
      if (data) covers.push({ title: d.title, data, stage: stageOf(d) });
    }
  }));
  covers.sort((a, b) => a.title.localeCompare(b.title));

  const have = new Set(covers.map(c => norm(c.title)));
  const missing = Object.values(STAGE_TITLES).flat().filter(t => !have.has(norm(t)));
  console.log('단계 확인', covers.filter(c => c.stage).length);
  console.log('받은 표지', covers.length, '/ 책장 배치 중 표지 없음', missing.length, missing.join(', '));

  // [헤더 길이 4바이트][JSON 헤더][JPEG들] → AES-256-GCM. 파일 = salt(16) + iv(12) + 암호문
  const header = Buffer.from(JSON.stringify({ stages: STAGE_TITLES, covers: covers.map(c => [c.title, c.data.length, c.stage]) }));
  const size = Buffer.alloc(4); size.writeUInt32LE(header.length);
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(password(), salt, 600000, 32, 'sha256');
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(Buffer.concat([size, header, ...covers.map(c => c.data)])), cipher.final(), cipher.getAuthTag()]);
  fs.writeFileSync(path.join(repo, 'covers.enc'), Buffer.concat([salt, iv, body]));
  console.log('covers.enc', ((body.length + 28) / 1e6).toFixed(1), 'MB');
})();
