// 강의설계 스튜디오 서버: 화면(index.html)을 제공하고, 의견과 만든 자료를 data/ 폴더에 저장한다.
// 외부 패키지 없이 Node 18 이상에서 실행: node server/server.js
//
// 저장 방식 (STORAGE)
//   local  : 서버가 도는 컴퓨터의 data/ 폴더에 저장 (기본값)
//   github : GitHub 저장소의 data/ 폴더에 커밋으로 저장. 무료 호스팅처럼 디스크가 지워지는 곳에서 사용.
//            GITHUB_TOKEN(저장소 Contents 읽기·쓰기 권한), GITHUB_REPO(소유자/이름), GITHUB_BRANCH(기본 main) 필요
// 접근 코드 (ACCESS_CODE): 정하면 저장·조회 요청에 이 코드가 있어야 한다. 인터넷에 올릴 때는 꼭 정할 것.
import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
const ALLOW = (process.env.ALLOW_ORIGIN || 'https://iamadreamhelper-netizen.github.io,http://localhost:8787,http://127.0.0.1:8787')
  .split(',').map((s) => s.trim()).filter(Boolean);
const ACCESS_CODE = process.env.ACCESS_CODE || '';
const STORAGE = process.env.STORAGE || 'local';
const GH = { token: process.env.GITHUB_TOKEN || '', repo: process.env.GITHUB_REPO || '', branch: process.env.GITHUB_BRANCH || 'main' };
const GH_API = process.env.GITHUB_API_URL || 'https://api.github.com';
// Claude 주제 제안: ANTHROPIC_API_KEY 가 있으면 서버가 Claude API를 호출한다 (키는 브라우저로 보내지 않음).
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';
const claude = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null;
const SUGGEST_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['topics', 'theories', 'terms'],
  properties: {
    topics: { type: 'array', items: { type: 'string' }, description: '강의주제 후보 3개' },
    theories: { type: 'array', items: { type: 'string' }, description: '찾아볼 이론 방향 3개' },
    terms: { type: 'array', items: { type: 'string' }, description: '"한국어 검색어 / English search term" 형식 3개' },
  },
};
async function suggestTopics(q, who, goal) {
  const msg = await claude.beta.messages.create({
    model: CLAUDE_MODEL, max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SUGGEST_SCHEMA } },
    system: '당신은 교사의 강의 설계를 돕는 교육학 연구자입니다. 교사가 적은 핵심 질문·대상·기대 변화를 보고, ' +
      '그 질문에 답하는 강의주제 후보 3개, 논문과 책에서 찾아볼 교육학 이론 방향 3개, ' +
      '국내(KCI)·국외(OpenAlex) 논문 검색에 쓸 검색어 3개("한국어 / English" 형식)를 제안합니다. 각 항목은 짧은 명사구로, 한국어로 씁니다.',
    messages: [{ role: 'user', content: `핵심 질문이나 배경: ${q}\n대상 학습자: ${who || '(미입력)'}\n강의 후 기대하는 변화: ${goal || '(미입력)'}` }],
  });
  if (msg.stop_reason === 'refusal') throw Object.assign(new Error('Claude가 이 요청에 답하지 않았습니다.'), { code: 502 });
  const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const out = JSON.parse(text);
  const pick = (a) => (Array.isArray(a) ? a.map((x) => String(x).slice(0, 120)).slice(0, 3) : []);
  return { topics: pick(out.topics), theories: pick(out.theories), terms: pick(out.terms) };
}
// KCI(한국학술지인용색인) 국내 논문 검색: KCI_API_KEY 가 있을 때만 동작. 키는 KCI 오픈API(open.kci.go.kr)에서 무료 신청.
// 응답 XML의 태그 이름이 바뀌어도 버티도록 여러 이름을 시도한다.
const KCI_KEY = process.env.KCI_API_KEY || '';
// OpenAlex 무료 키(OPENALEX_API_KEY)가 있으면 화면 대신 서버가 OpenAlex를 호출한다 (키는 브라우저로 보내지 않음)
const OA_KEY = process.env.OPENALEX_API_KEY || '';
// 국내 책: 알라딘 Open API (무료 TTB 키, ALADIN_TTB_KEY). 피인용 정보는 없다
const ALADIN_KEY = process.env.ALADIN_TTB_KEY || '';
async function aladinSearch(q, fromY) {
  const out = new Map();
  for (const term of q.split('|').map((t) => t.trim()).filter(Boolean).slice(0, 4)) {
    const u = new URL('https://www.aladin.co.kr/ttb/api/ItemSearch.aspx');
    Object.entries({ ttbkey: ALADIN_KEY, Query: term, QueryType: 'Keyword', SearchTarget: 'Book', MaxResults: '20', start: '1', Sort: 'Accuracy', output: 'js', Version: '20131101' })
      .forEach(([k, v]) => u.searchParams.set(k, v));
    const r = await fetch(u, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('알라딘 응답 오류 ' + r.status);
    const txt = (await r.text()).trim().replace(/;\s*$/, '');
    let j; try { j = JSON.parse(txt); } catch { throw new Error('알라딘 응답을 읽지 못했습니다'); }
    if (j.errorCode) throw new Error('알라딘: ' + (j.errorMessage || j.errorCode));
    for (const it of j.item || []) {
      const year = Number(String(it.pubDate || '').slice(0, 4)) || null;
      if (year && year < fromY) continue;
      const people = String(it.author || '').split(',').map((a) => a.trim()).filter(Boolean);
      const main = people.filter((a) => /\((지은이|엮은이|저자|글)\)/.test(a));
      const authors = (main.length ? main : people).map((a) => a.replace(/\s*\(.*?\)\s*/g, '').trim()).filter(Boolean).slice(0, 25);
      const isbn = it.isbn13 || it.isbn || '';
      out.set(isbn || it.itemId, {
        id: 'aladin:' + (isbn || it.itemId), side: 'dom', kind: 'book', db: '알라딘', title: String(it.title || '').trim(), year,
        authors, publisher: it.publisher || '', isbn, doi: '', link: it.link || '', cites: null,
        kw: String(it.categoryName || '').split('>').slice(-2).join(', '), abs: (it.description || '') + ' ' + (it.categoryName || ''),
      });
    }
  }
  return [...out.values()];
}
const xmlDecode = (s) => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();
const tagAll = (x, names) => { for (const n of names) { const m = [...x.matchAll(new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`, 'g'))].map((a) => xmlDecode(a[1])).filter(Boolean); if (m.length) return m; } return []; };
const tag1 = (x, names) => tagAll(x, names)[0] || '';
async function kciSearch(q, fromY) {
  const out = new Map();
  for (const term of q.split('|').map((t) => t.trim()).filter(Boolean).slice(0, 4)) {
    const u = new URL('https://open.kci.go.kr/po/openapi/openApiSearch.kci');
    Object.entries({ apiCode: 'articleSearch', key: KCI_KEY, title: term, dateFrom: fromY + '01', displayCount: '50' }).forEach(([k, v]) => u.searchParams.set(k, v));
    const r = await fetch(u, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('KCI 응답 오류 ' + r.status);
    const xml = await r.text();
    const err = tag1(xml, ['error-message', 'errorMessage', 'resultMsg']);
    const recs = xml.match(/<record[\s>][\s\S]*?<\/record>/g) || [];
    if (!recs.length && err) throw new Error('KCI: ' + err);
    for (const x of recs) {
      const title = tag1(x, ['article-title', 'title-group', 'title']);
      if (!title) continue;
      const year = Number(tag1(x, ['pub-year', 'pubYear', 'year'])) || null;
      if (year && year < fromY) continue;
      const doi = tag1(x, ['doi']);
      const id = tag1(x, ['article-id', 'articleId']) || doi || title;
      out.set(id, {
        id: 'kci:' + id, side: 'dom', kind: 'paper', db: 'KCI', title, year,
        authors: tagAll(x, ['author', 'author-name']).slice(0, 25),
        venue: tag1(x, ['journal-name', 'journalName']), publisher: tag1(x, ['publisher-name', 'publisher']),
        volume: tag1(x, ['volume']), issue: tag1(x, ['issue']), fpage: tag1(x, ['fpage']), lpage: tag1(x, ['lpage']),
        doi: doi ? (doi.startsWith('http') ? doi : 'https://doi.org/' + doi) : '',
        link: tag1(x, ['url']) || (doi ? 'https://doi.org/' + doi : ''),
        cites: Number(tag1(x, ['citation-count', 'citationCount', 'citation'])) || 0,
        kw: tagAll(x, ['keyword']).slice(0, 3).join(', '),
        abs: tag1(x, ['abstract']),
      });
    }
  }
  return [...out.values()];
}
// ③ 키워드 후보: 화면이 만든 요청문(선택한 자료 목록 포함)을 그대로 Claude에 보낸다
const KW_SCHEMA = { type: 'object', additionalProperties: false, required: ['keywords'], properties: { keywords: { type: 'array', items: {
  type: 'object', additionalProperties: false, required: ['word', 'type', 'source'], properties: { word: { type: 'string' }, type: { type: 'string', enum: ['지식', '방법', '해결책'] }, source: { type: 'string' } } } } } };
async function suggestKeywords(prompt) {
  const msg = await claude.beta.messages.create({
    model: CLAUDE_MODEL, max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: KW_SCHEMA } },
    system: '당신은 교사의 강의 설계를 돕는 교육학 연구자입니다. 교사가 고른 논문·책 목록에서 질문에 답하는 강의 핵심 키워드를 한국어 짧은 명사구로 뽑고, 근거 자료 번호를 [번호] 형식으로 붙입니다.',
    messages: [{ role: 'user', content: prompt }],
  });
  if (msg.stop_reason === 'refusal') throw Object.assign(new Error('Claude가 이 요청에 답하지 않았습니다.'), { code: 502 });
  const out = JSON.parse(msg.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
  return { keywords: (out.keywords || []).slice(0, 16).map((k) => ({ word: clip(k.word, 60), type: clip(k.type, 10), source: clip(k.source, 60) })) };
}
// ② 지식·방법·해결책 정리: 화면이 만든 요청문(체크한 자료와 초록)을 Claude에 보낸다
const INS_SCHEMA = { type: 'object', additionalProperties: false, required: ['items'], properties: { items: { type: 'array', items: {
  type: 'object', additionalProperties: false, required: ['n', '지식', '방법', '해결책'],
  properties: { n: { type: 'integer' }, '지식': { type: 'string' }, '방법': { type: 'string' }, '해결책': { type: 'string' } } } } } };
async function suggestInsights(prompt) {
  const msg = await claude.beta.messages.create({
    model: CLAUDE_MODEL, max_tokens: 8000,
    betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: INS_SCHEMA } },
    system: '당신은 교사의 강의 설계를 돕는 교육학 연구자입니다. 각 자료의 초록에서 교사의 질문과 밀접한 지식·방법·해결책을 한국어 짧은 구절로 정리합니다. 초록에 없는 내용은 지어내지 않고 빈 문자열로 둡니다.',
    messages: [{ role: 'user', content: prompt }],
  });
  if (msg.stop_reason === 'refusal') throw Object.assign(new Error('Claude가 이 요청에 답하지 않았습니다.'), { code: 502 });
  return JSON.parse(msg.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
}
const MAX_BODY = 20 * 1024 * 1024;
const KINDS = ['script', 'deck', 'map', 'keywords'];
const STATIC = { '/': 'index.html', '/index.html': 'index.html', '/README.md': 'README.md', '/vendor/htm-preact.js': 'vendor/htm-preact.js' };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8', '.json': 'application/json; charset=utf-8', '.hwpx': 'application/hwp+zip' };

if (STORAGE === 'github' && (!GH.token || !/^[\w.-]+\/[\w.-]+$/.test(GH.repo))) {
  console.error('STORAGE=github 에는 GITHUB_TOKEN 과 GITHUB_REPO(소유자/이름)가 필요합니다.'); process.exit(1);
}
if (STORAGE === 'github' && !ACCESS_CODE) {
  console.error('인터넷 배포(STORAGE=github)에는 ACCESS_CODE 가 필요합니다. 아무나 저장소에 쓰지 못하게 하기 위함입니다.'); process.exit(1);
}

const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
const newId = () => stamp() + '-' + crypto.randomBytes(3).toString('hex');
const ID_RE = /^\d{8}-\d{6}-[0-9a-f]{6}$/;
const clip = (v, n) => String(v ?? '').slice(0, n);

// ---- 저장소 계층: rel 은 data/ 아래 상대 경로 (예: feedback/xxx.json) ----
const ghApi = async (method, p, body) => {
  const r = await fetch(`${GH_API}/repos/${GH.repo}/contents/data/${p}` + (method === 'GET' ? `?ref=${encodeURIComponent(GH.branch)}` : ''), {
    method, headers: { Authorization: `Bearer ${GH.token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'lecture-design-studio', 'X-GitHub-Api-Version': '2022-11-28' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('GitHub 저장 실패 ' + r.status);
  return r.json();
};
const store = STORAGE === 'github' ? {
  async save(rel, buf, what) { await ghApi('PUT', rel, { message: `data: ${what} 저장 (${path.basename(rel)})`, content: buf.toString('base64'), branch: GH.branch }); },
  async list(dir) { const j = await ghApi('GET', dir); return Array.isArray(j) ? j.filter((e) => e.type === 'file').map((e) => e.name) : []; },
  async read(rel) { const j = await ghApi('GET', rel); if (!j || !j.content) throw new Error('missing'); return Buffer.from(j.content, 'base64'); },
} : {
  async save(rel, buf) { const f = path.join(DATA, rel); await fs.mkdir(path.dirname(f), { recursive: true }); await fs.writeFile(f, buf); },
  async list(dir) { try { return await fs.readdir(path.join(DATA, dir)); } catch { return []; } },
  async read(rel) { return fs.readFile(path.join(DATA, rel)); },
};
const listIds = async (dir, ext) => (await store.list(dir)).filter((n) => n.endsWith(ext)).sort().reverse();
const saveJson = (rel, rec, what) => store.save(rel, Buffer.from(JSON.stringify(rec, null, 2) + '\n', 'utf8'), what);

function cors(req, res) {
  const o = req.headers.origin;
  if (o && ALLOW.includes(o)) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-Access-Code');
  }
}
function send(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); }
function codeOk(req) {
  if (!ACCESS_CODE) return true;
  const a = Buffer.from(String(req.headers['x-access-code'] || '')), b = Buffer.from(ACCESS_CODE);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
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

async function handle(req, res) {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const p = new URL(req.url, 'http://x').pathname;

  if (p === '/api/health') return send(res, 200, { ok: true, needsCode: !!ACCESS_CODE, storage: STORAGE, claude: !!claude, kci: !!KCI_KEY, openalex: !!OA_KEY, books: !!ALADIN_KEY });
  if (p.startsWith('/api/') && !codeOk(req)) return send(res, 401, { error: '접근 코드가 맞지 않습니다.' });

  if (p === '/api/suggest' && req.method === 'POST') {
    if (!claude) return send(res, 503, { error: '서버에 ANTHROPIC_API_KEY 가 없어 Claude 제안을 쓸 수 없습니다.' });
    const b = await readJson(req);
    const q = clip(b.q, 3000).trim();
    if (!q) return send(res, 400, { error: '핵심 질문이나 배경을 먼저 적어주세요.' });
    try { return send(res, 200, await suggestTopics(q, clip(b.who, 200), clip(b.goal, 500))); }
    catch (e) { console.error('suggest:', e.message); return send(res, 502, { error: 'Claude 호출 실패: ' + (e.status === 401 ? 'API 키가 맞지 않습니다.' : e.message) }); }
  }
  if (p === '/api/insights' && req.method === 'POST') {
    if (!claude) return send(res, 503, { error: '서버에 ANTHROPIC_API_KEY 가 없어 Claude 정리를 쓸 수 없습니다.' });
    const prompt = clip((await readJson(req)).prompt, 40000).trim();
    if (!prompt) return send(res, 400, { error: '요청문이 비어 있습니다.' });
    try { return send(res, 200, await suggestInsights(prompt)); }
    catch (e) { console.error('insights:', e.message); return send(res, 502, { error: 'Claude 호출 실패: ' + (e.status === 401 ? 'API 키가 맞지 않습니다.' : e.message) }); }
  }
  if (p === '/api/keywords' && req.method === 'POST') {
    if (!claude) return send(res, 503, { error: '서버에 ANTHROPIC_API_KEY 가 없어 Claude 제안을 쓸 수 없습니다.' });
    const prompt = clip((await readJson(req)).prompt, 20000).trim();
    if (!prompt) return send(res, 400, { error: '요청문이 비어 있습니다.' });
    try { return send(res, 200, await suggestKeywords(prompt)); }
    catch (e) { console.error('keywords:', e.message); return send(res, 502, { error: 'Claude 호출 실패: ' + (e.status === 401 ? 'API 키가 맞지 않습니다.' : e.message) }); }
  }
  if (p === '/api/openalex' && req.method === 'GET') {
    if (!OA_KEY) return send(res, 503, { error: '서버에 OPENALEX_API_KEY 가 없습니다.' });
    const q = new URL(req.url, 'http://x').searchParams;
    const u = new URL('https://api.openalex.org/works');
    for (const k of ['filter', 'sort', 'per_page', 'select']) if (q.get(k)) u.searchParams.set(k, clip(q.get(k), 2000));
    u.searchParams.set('api_key', OA_KEY);
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(20000) });
      const body = await r.text();
      res.writeHead(r.status, { 'Content-Type': 'application/json; charset=utf-8' });
      if (!r.ok) {
        // OpenAlex가 준 이유를 함께 알려준다 (키 값은 빼고)
        let why = ''; try { const j = JSON.parse(body); why = String(j.message || j.error || '').slice(0, 200); } catch { why = body.slice(0, 200); }
        why = why.split(OA_KEY).join('***');
        console.error('openalex:', r.status, why);
        return res.end(JSON.stringify({ error: 'OpenAlex ' + r.status + (r.status === 429 ? ' 한도 초과' : r.status === 401 || r.status === 403 ? ' 키 거부' : ' 오류') + (why ? ': ' + why : '') }));
      }
      return res.end(body);
    } catch (e) { return send(res, 502, { error: 'OpenAlex 연결 실패: ' + e.message }); }
  }
  if (p === '/api/books' && req.method === 'GET') {
    if (!ALADIN_KEY) return send(res, 503, { error: '서버에 ALADIN_TTB_KEY 가 없습니다.' });
    const u = new URL(req.url, 'http://x');
    const q = clip(u.searchParams.get('q'), 300).trim();
    const fromY = Math.max(1950, Math.min(2100, Number(u.searchParams.get('from')) || new Date().getFullYear() - 5));
    if (!q) return send(res, 400, { error: '검색어가 비어 있습니다.' });
    try { return send(res, 200, await aladinSearch(q, fromY)); }
    catch (e) { console.error('books:', e.message); return send(res, 502, { error: e.message }); }
  }
  if (p === '/api/kci' && req.method === 'GET') {
    if (!KCI_KEY) return send(res, 503, { error: '서버에 KCI_API_KEY 가 없습니다.' });
    const u = new URL(req.url, 'http://x');
    const q = clip(u.searchParams.get('q'), 300).trim();
    const fromY = Math.max(1950, Math.min(2100, Number(u.searchParams.get('from')) || new Date().getFullYear() - 5));
    if (!q) return send(res, 400, { error: '검색어가 비어 있습니다.' });
    try { return send(res, 200, await kciSearch(q, fromY)); }
    catch (e) { console.error('kci:', e.message); return send(res, 502, { error: e.message }); }
  }
  if (p === '/api/feedback' && req.method === 'POST') {
    const b = await readJson(req);
    const text = clip(b.text, 5000).trim();
    if (!text) return send(res, 400, { error: '의견 내용이 비어 있습니다.' });
    const rec = { id: newId(), createdAt: new Date().toISOString(), name: clip(b.name, 100), screen: clip(b.screen, 50), text };
    await saveJson(`feedback/${rec.id}.json`, rec, '의견');
    return send(res, 201, { id: rec.id });
  }
  if (p === '/api/feedback' && req.method === 'GET') {
    const out = [];
    for (const n of (await listIds('feedback', '.json')).slice(0, 50)) out.push(JSON.parse((await store.read(`feedback/${n}`)).toString('utf8')));
    return send(res, 200, out);
  }
  if (p === '/api/materials' && req.method === 'POST') {
    const b = await readJson(req);
    if (!KINDS.includes(b.kind)) return send(res, 400, { error: 'kind는 ' + KINDS.join(', ') + ' 중 하나여야 합니다.' });
    const rec = { id: newId(), createdAt: new Date().toISOString(), kind: b.kind, title: clip(b.title, 200), content: b.content ?? null };
    await saveJson(`materials/${b.kind}/${rec.id}.json`, rec, b.kind);
    return send(res, 201, { id: rec.id, kind: rec.kind });
  }
  if (p === '/api/materials/hwpx' && req.method === 'POST') {
    const buf = await readBody(req);
    if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) return send(res, 400, { error: 'HWPX(zip) 파일이 아닙니다.' });
    const id = newId();
    await store.save(`materials/hwpx/${id}.hwpx`, buf, 'hwpx');
    return send(res, 201, { id, kind: 'hwpx' });
  }
  if (p === '/api/materials' && req.method === 'GET') {
    const out = [];
    for (const k of [...KINDS, 'hwpx']) {
      for (const n of await listIds(`materials/${k}`, k === 'hwpx' ? '.hwpx' : '.json')) {
        out.push({ kind: k, id: n.replace(/\.(json|hwpx)$/, ''), file: `data/materials/${k}/${n}` });
      }
    }
    out.sort((a, b) => (a.id < b.id ? 1 : -1));
    return send(res, 200, out.slice(0, 200));
  }
  const m = p.match(/^\/api\/materials\/(\w+)\/([\w-]+)$/);
  if (m && req.method === 'GET') {
    const [, k, id] = m;
    if (![...KINDS, 'hwpx'].includes(k) || !ID_RE.test(id)) return send(res, 404, { error: '없는 자료입니다.' });
    const ext = k === 'hwpx' ? '.hwpx' : '.json';
    let buf;
    try { buf = await store.read(`materials/${k}/${id}${ext}`); } catch { return send(res, 404, { error: '없는 자료입니다.' }); }
    res.writeHead(200, { 'Content-Type': TYPES[ext], ...(k === 'hwpx' ? { 'Content-Disposition': `attachment; filename="${id}.hwpx"` } : {}) });
    return res.end(buf);
  }
  if (req.method === 'GET' && STATIC[p]) {
    const f = path.join(ROOT, STATIC[p]);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    return res.end(await fs.readFile(f));
  }
  send(res, 404, { error: 'not found' });
}

http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    console.error(e.message);
    send(res, e.code === 413 ? 413 : e.code === 400 ? 400 : 500, { error: e.code === 413 ? '파일이 너무 큽니다 (20MB 제한).' : e.code === 400 ? '요청 형식이 잘못되었습니다.' : '서버 오류: ' + e.message });
  });
}).listen(PORT, HOST, () => console.log(`강의설계 서버: http://${HOST}:${PORT}  저장: ${STORAGE === 'github' ? GH.repo + ' (data/)' : DATA}  접근코드: ${ACCESS_CODE ? '사용' : '없음'}`));
