// 강의설계 스튜디오 서버: 화면(index.html)을 제공하고, 의견과 만든 자료를 data/ 폴더에 저장한다.
// 외부 패키지 없이 Node 18 이상에서 실행: node server/server.js
import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
// 다른 주소(GitHub Pages 등)에서 이 서버를 부를 때 허용할 출처. 쉼표로 여러 개.
const ALLOW = (process.env.ALLOW_ORIGIN || 'https://iamadreamhelper-netizen.github.io,http://localhost:8787,http://127.0.0.1:8787')
  .split(',').map((s) => s.trim()).filter(Boolean);
const MAX_BODY = 20 * 1024 * 1024; // 이미지가 든 PT 자료를 고려해 20MB
const KINDS = ['script', 'deck', 'map', 'keywords'];
const STATIC = { '/': 'index.html', '/index.html': 'index.html', '/README.md': 'README.md',
  '/vendor/htm-preact.js': 'vendor/htm-preact.js' };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8', '.json': 'application/json; charset=utf-8', '.hwpx': 'application/hwp+zip' };

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
const newId = () => stamp() + '-' + crypto.randomBytes(3).toString('hex');
const ID_RE = /^\d{8}-\d{6}-[0-9a-f]{6}$/;
const clip = (v, n) => String(v ?? '').slice(0, n);

function cors(req, res) {
  const o = req.headers.origin;
  if (o && ALLOW.includes(o)) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-Title');
  }
}
function send(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(Object.assign(new Error('too large'), { code: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
const readJson = async (req) => {
  try { return JSON.parse((await readBody(req)).toString('utf8') || '{}'); }
  catch (e) { if (e.code === 413) throw e; throw Object.assign(new Error('bad json'), { code: 400 }); }
};
async function writeJson(dir, rec) {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, rec.id + '.json'), JSON.stringify(rec, null, 2) + '\n', 'utf8');
}
async function list(dir, ext) {
  let names = [];
  try { names = await fs.readdir(dir); } catch { return []; }
  return names.filter((n) => n.endsWith(ext)).sort().reverse();
}

async function handle(req, res) {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;

  if (p === '/api/health') return send(res, 200, { ok: true });

  // 의견: data/feedback/<id>.json
  if (p === '/api/feedback' && req.method === 'POST') {
    const b = await readJson(req);
    const text = clip(b.text, 5000).trim();
    if (!text) return send(res, 400, { error: '의견 내용이 비어 있습니다.' });
    const rec = { id: newId(), createdAt: new Date().toISOString(), name: clip(b.name, 100), screen: clip(b.screen, 50), text };
    await writeJson(path.join(DATA, 'feedback'), rec);
    return send(res, 201, { id: rec.id });
  }
  if (p === '/api/feedback' && req.method === 'GET') {
    const dir = path.join(DATA, 'feedback');
    const out = [];
    for (const n of (await list(dir, '.json')).slice(0, 100)) out.push(JSON.parse(await fs.readFile(path.join(dir, n), 'utf8')));
    return send(res, 200, out);
  }

  // 만든 자료(JSON): data/materials/<kind>/<id>.json
  if (p === '/api/materials' && req.method === 'POST') {
    const b = await readJson(req);
    if (!KINDS.includes(b.kind)) return send(res, 400, { error: 'kind는 ' + KINDS.join(', ') + ' 중 하나여야 합니다.' });
    const rec = { id: newId(), createdAt: new Date().toISOString(), kind: b.kind, title: clip(b.title, 200), content: b.content ?? null };
    await writeJson(path.join(DATA, 'materials', b.kind), rec);
    return send(res, 201, { id: rec.id, kind: rec.kind });
  }
  // 한글 원고 파일: data/materials/hwpx/<id>.hwpx (본문은 파일 바이트 그대로)
  if (p === '/api/materials/hwpx' && req.method === 'POST') {
    const buf = await readBody(req);
    if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) return send(res, 400, { error: 'HWPX(zip) 파일이 아닙니다.' });
    const id = newId(), dir = path.join(DATA, 'materials', 'hwpx');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, id + '.hwpx'), buf);
    return send(res, 201, { id, kind: 'hwpx' });
  }
  if (p === '/api/materials' && req.method === 'GET') {
    const out = [];
    for (const k of [...KINDS, 'hwpx']) {
      const dir = path.join(DATA, 'materials', k);
      for (const n of await list(dir, k === 'hwpx' ? '.hwpx' : '.json')) {
        const id = n.replace(/\.(json|hwpx)$/, '');
        let title = '';
        if (k !== 'hwpx') { try { title = JSON.parse(await fs.readFile(path.join(dir, n), 'utf8')).title; } catch {} }
        out.push({ kind: k, id, title, file: 'data/materials/' + k + '/' + n });
      }
    }
    out.sort((a, b) => (a.id < b.id ? 1 : -1));
    return send(res, 200, out.slice(0, 200));
  }
  // 저장한 자료 하나 받기: /api/materials/<kind>/<id>
  const m = p.match(/^\/api\/materials\/(\w+)\/([\w-]+)$/);
  if (m && req.method === 'GET') {
    const [, k, id] = m;
    if (![...KINDS, 'hwpx'].includes(k) || !ID_RE.test(id)) return send(res, 404, { error: '없는 자료입니다.' });
    const ext = k === 'hwpx' ? '.hwpx' : '.json';
    try {
      const buf = await fs.readFile(path.join(DATA, 'materials', k, id + ext));
      res.writeHead(200, { 'Content-Type': TYPES[ext], ...(k === 'hwpx' ? { 'Content-Disposition': `attachment; filename="${id}.hwpx"` } : {}) });
      return res.end(buf);
    } catch { return send(res, 404, { error: '없는 자료입니다.' }); }
  }

  // 화면 파일 (data/, server/ 는 내보내지 않음)
  if (req.method === 'GET' && STATIC[p]) {
    const f = path.join(ROOT, STATIC[p]);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    return res.end(await fs.readFile(f));
  }
  send(res, 404, { error: 'not found' });
}

http.createServer((req, res) => {
  handle(req, res).catch((e) => send(res, e.code === 413 ? 413 : e.code === 400 ? 400 : 500, { error: e.code === 413 ? '파일이 너무 큽니다 (20MB 제한).' : e.code === 400 ? '요청 형식이 잘못되었습니다.' : '서버 오류' }));
}).listen(PORT, HOST, () => console.log(`강의설계 서버: http://${HOST}:${PORT}  (data: ${DATA})`));
