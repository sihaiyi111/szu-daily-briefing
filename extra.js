// 补充来源：教务部 / 创新创业中心 / 校主页通知公告。输出 extra.json
const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const DIR = __dirname;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function decode(buf, headers) {
  const ct = (headers && headers['content-type']) || '';
  let cs = (ct.match(/charset=([\w-]+)/i) || [])[1];
  if (!cs) cs = (buf.slice(0, 2048).toString('latin1').match(/charset=["']?([\w-]+)/i) || [])[1];
  cs = (cs || 'utf-8').toLowerCase();
  if (/gb2312|gbk|gb18030/.test(cs)) cs = 'gb18030';
  try { return new TextDecoder(cs).decode(buf); } catch (e) { return buf.toString('utf8'); }
}
function get(url) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === 'https:' ? https : http;
    const r = mod.request(u, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9', 'Accept': 'text/html,*/*' },
      rejectUnauthorized: false,
      timeout: 20000,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: decode(Buffer.concat(chunks), res.headers) }));
    });
    r.on('error', reject);
    r.on('timeout', () => r.destroy(new Error('timeout')));
    r.end();
  });
}
function clean(s) {
  return s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}
function today() {
  const n = new Date(Date.now() + 8 * 3600 * 1000);
  return { y: n.getUTCFullYear(), m: n.getUTCMonth() + 1, d: n.getUTCDate() };
}

async function getR(url, retries = 12) {
  let last;
  for (let i = 0; i < retries; i++) {
    try { return await get(url); } catch (e) { last = e; await new Promise((r) => setTimeout(r, 2500)); }
  }
  throw last;
}
const pages = [
  {
    name: '教务部',
    url: 'https://jwb.szu.edu.cn/index/jwtz.htm',
    re: /<a href="([^"]*info\/[^"]+)"[^>]*title="([^"]+)"[\s\S]{0,400}?<span><b>(\d{1,2})<\/b>\s*\/\s*(\d{4})-(\d{1,2})<\/span>/g,
    build: (m) => ({ url: m[1], title: m[2], y: +m[4], mo: +m[5], d: +m[3] }),
  },
  {
    name: '创新创业',
    url: 'https://cxcy.szu.edu.cn/tzgg.htm',
    re: /<a href="(info\/[^"]+)"[^>]*>[\s\S]{0,200}?<div class="sj">\s*(\d{4})-(\d{1,2})-(\d{1,2})\s*<\/div>[\s\S]{0,300}?<p class="bt">([\s\S]*?)<\/p>/g,
    build: (m) => ({ url: m[1], title: clean(m[5]), y: +m[2], mo: +m[3], d: +m[4] }),
  },
  {
    name: '校主页',
    url: 'https://www.szu.edu.cn/index/tzgg.htm',
    re: /<a href="([^"]+)" class="con">[\s\S]{0,400}?<div class="d1">(\d{4})<\/div>\s*<div class="d2">(\d{1,2})-(\d{1,2})<\/div>\s*<\/div>\s*<h4>([\s\S]*?)<\/h4>/g,
    build: (m) => ({ url: m[1], title: clean(m[5]), y: +m[2], mo: +m[3], d: +m[4] }),
  },
];

(async () => {
  const t = today();
  const todayStr = `${t.y}-${String(t.m).padStart(2, '0')}-${String(t.d).padStart(2, '0')}`;
  let from = todayStr, to = todayStr;
  try {
    const w = JSON.parse(fs.readFileSync(path.join(DIR, 'window.json'), 'utf8'));
    if (w.from && w.to) { from = w.from; to = w.to; }
  } catch (e) { /* 没有窗口文件就只看今天 */ }
  const inWindow = (s) => s >= from && s <= to;
  const items = [];
  const errors = [];
  for (const p of pages) {
    try {
      const res = await getR(p.url);
      if (res.status !== 200) { errors.push(`${p.name}: HTTP ${res.status}`); continue; }
      let m;
      p.re.lastIndex = 0;
      while ((m = p.re.exec(res.body))) {
        const it = p.build(m);
        const ds = `${it.y}-${String(it.mo).padStart(2, '0')}-${String(it.d).padStart(2, '0')}`;
        if (!inWindow(ds)) continue;
        items.push({
          source: p.name,
          title: it.title,
          url: new URL(it.url, p.url).href,
          date: ds,
        });
      }
    } catch (e) {
      errors.push(`${p.name}: ${e.message}`);
    }
  }
  const out = { ok: errors.length < pages.length, date: todayStr, window: { from, to }, count: items.length, items, errors };
  fs.writeFileSync(path.join(DIR, 'extra.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify({ ok: out.ok, date: out.date, window: out.window, count: out.count, errors: out.errors }));
})().catch((e) => { console.log(JSON.stringify({ ok: false, error: e.message })); process.exit(1); });

