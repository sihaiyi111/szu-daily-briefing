// 用专用 Edge 配置访问公文通：首次 login 手动登录并“信任此设备”，之后 refresh 无头复用
// 用法: node browser.js login | node browser.js refresh
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const DIR = __dirname;
const PROFILE = path.join(DIR, 'edge-profile');
const PORT = 9333;
const BOARD = process.env.SZU_URL || 'https://www1.szu.edu.cn/board/';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const COOKIE_FILE = path.join(DIR, 'cookies.json');

const mode = process.argv[2] === 'login' ? 'login' : 'refresh';
const headless = mode === 'refresh';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitPort(timeoutMs = 25000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (r.ok) return await r.json();
    } catch (e) { /* not ready */ }
    await sleep(500);
  }
  throw new Error('CDP port timeout');
}

function launch() {
  const args = [
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${PROFILE}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    '--disable-background-networking',
  ];
  if (headless) args.push('--headless=new', '--disable-gpu');
  args.push(BOARD);
  const child = spawn(EDGE, args, { detached: true, stdio: 'ignore' });
  child.unref();
  return child.pid;
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((res, rej) => {
      this.ws.onopen = res;
      this.ws.onerror = () => rej(new Error('ws error'));
    });
    this.ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      }
    };
  }
  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('timeout ' + method)); }
      }, 30000);
    });
  }
  close() { try { this.ws.close(); } catch (e) {} }
}

async function pageWs() {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const page = list.find((t) => t.type === 'page');
  if (!page) throw new Error('no page target');
  return page.webSocketDebuggerUrl;
}

async function inspect(client) {
  const r = await client.send('Runtime.evaluate', {
    expression: `JSON.stringify({href: location.href, title: document.title, text: (document.body?document.body.innerText:'').slice(0,200), len: document.documentElement.outerHTML.length})`,
    returnByValue: true,
  });
  return JSON.parse(r.result.value);
}

function saveCookies(cookies) {
  const jar = {};
  for (const c of cookies) {
    const d = c.domain || '';
    const hosts = [];
    if (d.includes('www1')) hosts.push('www1.szu.edu.cn');
    else if (d.includes('authserver')) hosts.push('authserver.szu.edu.cn');
    else if (d.endsWith('szu.edu.cn')) hosts.push('www1.szu.edu.cn', 'authserver.szu.edu.cn');
    for (const h of hosts) {
      jar[h] = jar[h] || {};
      jar[h][c.name] = String(c.value).replace(/[\r\n]/g, '');
    }
  }
  fs.writeFileSync(COOKIE_FILE, JSON.stringify(jar, null, 2));
  return Object.fromEntries(Object.entries(jar).map(([h, v]) => [h, Object.keys(v).length]));
}

(async () => {
  fs.mkdirSync(PROFILE, { recursive: true });
  global.__edgePid = launch();
  const ver = await waitPort();
  const ws = await pageWs();
  const client = new CDP(ws);
  await client.send('Page.enable');
  await client.send('Network.enable');
  let info = { href: 'about:blank', title: '', text: '', len: 0 };
  for (let attempt = 0; attempt < 4; attempt++) {
    try { await client.send('Page.navigate', { url: BOARD }); } catch (e) {}
    await sleep(3500);
    try { info = await inspect(client); } catch (e) { continue; }
    if (info.href && !/^chrome-error:/.test(info.href) && info.href !== 'about:blank') break;
  }

  const deadline = Date.now() + (mode === 'login' ? 8 * 60 * 1000 : 20000);
  while (Date.now() < deadline) {
    info = await inspect(client);
    const onLogin = /authserver\.szu\.edu\.cn/.test(info.href);
    const ok = !onLogin && info.len > 5000 && /公文通/.test(info.text + info.title);
    if (ok) break;
    await sleep(mode === 'login' ? 3000 : 1500);
    if (mode === 'refresh' && Date.now() > deadline) break;
  }

  const onLogin = /authserver\.szu\.edu\.cn/.test(info.href);
  const good = !onLogin && info.len > 5000 && /公文通/.test(info.text + info.title);
  if (!good) {
    console.log(JSON.stringify({ ok: false, needLogin: true, mode, href: info.href, title: info.title }));
    if (mode === 'refresh') {
      try { await client.send('Browser.close'); } catch (e) {}
      try { execSync(`taskkill /PID ${global.__edgePid} /T /F`, { stdio: 'ignore' }); } catch (e) {}
    }
    client.close();
    process.exit(2);
  }

  const { cookies } = await client.send('Network.getAllCookies');
  const counts = saveCookies(cookies);
  fs.writeFileSync(path.join(DIR, 'board.html'), await client.send('Runtime.evaluate', {
    expression: 'document.documentElement.outerHTML', returnByValue: true,
  }).then((r) => r.result.value));
  console.log(JSON.stringify({ ok: true, mode, href: info.href, title: info.title, cookies: counts }));

  try { await client.send('Browser.close'); } catch (e) {}
  try { execSync(`taskkill /PID ${global.__edgePid} /T /F`, { stdio: 'ignore' }); } catch (e) {}
  client.close();
  process.exit(0);
})().catch((e) => {
  if (global.__edgePid) { try { execSync(`taskkill /PID ${global.__edgePid} /T /F`, { stdio: 'ignore' }); } catch (x) {} }
  console.log(JSON.stringify({ ok: false, error: e.message }));
  process.exit(1);
});


