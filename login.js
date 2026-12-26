// SZU CAS login for 公文通 (board). Uses env SZU_USER / SZU_PASS.
// Usage: node login.js [--dry]
const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const DIR = __dirname;
const COOKIE_FILE = path.join(DIR, 'cookies.json');
const BOARD = 'https://www1.szu.edu.cn/board/';

let jar = {}; // host -> {name: value}
function cookieHeader(host) {
  const m = jar[host] || {};
  return Object.entries(m).map(([k, v]) => `${k}=${v}`).join('; ');
}
function storeCookies(host, setCookie) {
  if (!setCookie) return;
  jar[host] = jar[host] || {};
  for (const line of [].concat(setCookie)) {
    const [pair] = line.split(';');
    const idx = pair.indexOf('=');
    if (idx > 0) jar[host][pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
  }
}

function decode(buf, headers) {
  const ct = (headers && headers['content-type']) || '';
  let cs = (ct.match(/charset=([\w-]+)/i) || [])[1];
  if (!cs) {
    const head = buf.slice(0, 2048).toString('latin1');
    cs = (head.match(/charset=["']?([\w-]+)/i) || [])[1];
  }
  cs = (cs || 'utf-8').toLowerCase();
  if (/gb2312|gbk|gb18030/.test(cs)) cs = 'gb18030';
  try { return new TextDecoder(cs).decode(buf); } catch (e) { return buf.toString('utf8'); }
}

function request(url, opts = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === 'https:' ? https : http;
    const headers = Object.assign({
      'User-Agent': UA,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'zh-CN,zh;q=0.9',
    }, opts.headers || {});
    const ck = cookieHeader(u.host);
    if (ck) headers['Cookie'] = ck;
    const r = mod.request(u, { method: opts.method || 'GET', headers, rejectUnauthorized: false, timeout: 25000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        storeCookies(u.host, res.headers['set-cookie']);
        const buf = Buffer.concat(chunks);
        resolve({ status: res.statusCode, headers: res.headers, body: decode(buf, res.headers), raw: buf, url });
      });
    });
    r.on('error', reject);
    r.on('timeout', () => r.destroy(new Error('timeout ' + url)));
    if (opts.body) r.write(opts.body);
    r.end();
  });
}

function getInput(html, name) {
  const re = new RegExp(`<input[^>]*name="${name}"[^>]*>`, 'i');
  const m = html.match(re);
  if (!m) return '';
  const v = m[0].match(/value="([^"]*)"/i);
  return v ? v[1] : '';
}
function getInputById(html, id) {
  const re = new RegExp(`<input[^>]*id="${id}"[^>]*>`, 'i');
  const m = html.match(re);
  if (!m) return '';
  const v = m[0].match(/value="([^"]*)"/i);
  return v ? v[1] : '';
}

const AES_CHARS = 'ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz2345678';
function randomString(n) {
  let s = '';
  for (let i = 0; i < n; i++) s += AES_CHARS.charAt(Math.floor(Math.random() * AES_CHARS.length));
  return s;
}
// CryptoJS: AES-CBC, key = utf8(salt), iv = utf8(random16), plaintext = random64 + password, PKCS7, base64
function encryptPassword(password, salt) {
  if (!salt) return password;
  const key = Buffer.from(salt, 'utf8');
  const iv = Buffer.from(randomString(16), 'utf8');
  const data = Buffer.from(randomString(64) + password, 'utf8');
  const c = crypto.createCipheriv('aes-128-cbc', key, iv);
  return Buffer.concat([c.update(data), c.final()]).toString('base64');
}

async function main() {
  const dry = process.argv.includes('--dry');
  const user = process.env.SZU_USER || '';
  const pass = process.env.SZU_PASS || '';

  // 1. board -> CAS login url
  let cur = await request(BOARD);
  const hops = [`${cur.status} ${cur.url}`];
  let loginUrl = null;
  for (let i = 0; i < 10; i++) {
    if (cur.status === 200) {
      if (cur.body.includes('公文通') && !cur.url.includes('authserver')) {
        fs.writeFileSync(COOKIE_FILE, JSON.stringify(jar, null, 2));
        console.log(JSON.stringify({ ok: true, alreadyLoggedIn: true, cookieHosts: Object.keys(jar) }));
        return;
      }
      break;
    }
    if (cur.status >= 300 && cur.status < 400 && cur.headers.location) {
      const next = new URL(cur.headers.location, cur.url).href;
      hops.push(`-> ${next}`);
      if (next.includes('/authserver/login')) { loginUrl = next; break; }
      cur = await request(next);
      continue;
    }
    break;
  }
  if (!loginUrl) {
    console.log(JSON.stringify({ ok: false, stage: 'resolve', hops }));
    process.exit(2);
  }
  loginUrl = loginUrl.replace(/^http:/, 'https:');

  // 2. fetch login page
  let page = await request(loginUrl);
  for (let i = 0; i < 5 && page.status >= 300 && page.status < 400 && page.headers.location; i++) {
    page = await request(new URL(page.headers.location, page.url).href);
  }
  const html = page.body;
  const execution = getInput(html, 'execution') || 'e1s1';
  const salt = getInputById(html, 'pwdEncryptSalt') || '';
  const lt = getInput(html, 'lt') || '';
  const fields = { username: user, password: encryptPassword(pass, salt), lt, dllt: 'generalLogin', execution, _eventId: 'submit', rmShown: '1', cllt: 'userNameLogin' };

  if (dry) {
    console.log(JSON.stringify({ ok: true, dry: true, loginUrl, salt, execution, hasUser: !!user, pwdEncLen: fields.password.length }));
    return;
  }
  if (!user || !pass) { console.log(JSON.stringify({ ok: false, stage: 'creds', msg: 'missing SZU_USER/SZU_PASS' })); process.exit(3); }

  // 3. POST
  const body = Object.entries(fields).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
  let post = await request(loginUrl, {
    method: 'POST',
    body,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Referer': loginUrl,
      'Origin': 'https://authserver.szu.edu.cn',
    },
  });

  // 4. follow redirects to service / board
  let finalHtml = '';
  let ok = false;
  for (let i = 0; i < 8; i++) {
    if (post.status >= 300 && post.status < 400 && post.headers.location) {
      const next = new URL(post.headers.location, post.url).href;
      post = await request(next);
      continue;
    }
    finalHtml = post.body;
    break;
  }

  const errMatch = finalHtml.match(/id="showErrorTip"[^>]*>([^<]*)</) || finalHtml.match(/class="auth_error[^"]*"[^>]*>([^<]*)</);
  const errText = errMatch ? errMatch[1].trim() : '';
  if (errText) { console.log(JSON.stringify({ ok: false, stage: 'auth', error: errText })); process.exit(4); }
  if (finalHtml.includes('请输入验证码') && finalHtml.includes('captcha')) {
    // could be captcha-required page
  }

  if (!/caslogin/.test(post.url)) { require('fs').writeFileSync(path.join(DIR, 'reauth.html'), finalHtml); }
  // 5. verify board
  const board = await request(BOARD);
  ok = board.status === 200 && board.body.length > 5000;
  if (!ok) fs.writeFileSync(path.join(DIR, "reauth.html"), finalHtml);
  fs.writeFileSync(COOKIE_FILE, JSON.stringify(jar, null, 2));
  if (ok) fs.writeFileSync(path.join(DIR, 'board.html'), board.body);
  console.log(JSON.stringify({
    ok,
    boardStatus: board.status,
    boardLen: board.body.length,
    title: (board.body.match(/<title>([^<]*)<\/title>/) || [])[1] || '',
    cookieHosts: Object.keys(jar),
    dbg: ok ? undefined : {
      postStatus: post.status,
      postUrl: post.url,
      captcha: /验证码/.test(finalHtml),
      pwdErr: /密码|用户名|错误|锁定|过期/.test(finalHtml.slice(0, 4000)),
    },
  }));
  if (!ok) process.exit(5);
}

main().catch((e) => { console.log(JSON.stringify({ ok: false, stage: 'exception', error: e.message })); process.exit(1); });


