// 解析公文通列表 + 抓当天详情，输出 JSON。用法: node digest.js
const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const DIR = __dirname;
const COOKIE_FILE = path.join(DIR, 'cookies.json');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const BASE = 'https://www1.szu.edu.cn';
const jar = fs.existsSync(COOKIE_FILE) ? JSON.parse(fs.readFileSync(COOKIE_FILE, 'utf8')) : {};

function cookieHeader(host) {
  return Object.entries(jar[host] || {}).map(([k, v]) => `${k}=${v}`).join('; ');
}
function decode(buf, headers) {
  const ct = (headers && headers['content-type']) || '';
  let cs = (ct.match(/charset=([\w-]+)/i) || [])[1];
  if (!cs) cs = (buf.slice(0, 2048).toString('latin1').match(/charset=["']?([\w-]+)/i) || [])[1];
  cs = (cs || 'utf-8').toLowerCase();
  if (/gb2312|gbk|gb18030/.test(cs)) cs = 'gb18030';
  try { return new TextDecoder(cs).decode(buf); } catch (e) { return buf.toString('utf8'); }
}
function get(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === 'https:' ? https : http;
    const headers = { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9' };
    const ck = cookieHeader(u.host);
    if (ck) headers['Cookie'] = ck;
    const r = mod.request(u, { headers, rejectUnauthorized: false, timeout: 25000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 8) {
          return resolve(get(new URL(res.headers.location, url).href, redirects + 1));
        }
        const buf = Buffer.concat(chunks);
        resolve({ status: res.statusCode, headers: res.headers, body: decode(buf, res.headers), url });
      });
    });
    r.on('error', reject);
    r.on('timeout', () => r.destroy(new Error('timeout ' + url)));
    r.end();
  });
}

function stripTags(s) {
  return s.replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<img[^>]*>/gi, ' ')
    .replace(/data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#\d+;/g, ' ').replace(/\s+/g, ' ').trim();
}

async function getR(url, retries = 12) {
  let last;
  for (let i = 0; i < retries; i++) {
    try { return await get(url); } catch (e) { last = e; await new Promise((r) => setTimeout(r, 2500)); }
  }
  throw last;
}
const ROW_RE = /<tr[^>]*>\s*<td align="center" height=32px>(\d+)<\/td>\s*<td align="center" style="font-size: 9pt"><a href="\?infotype=([^"]+)">([^<]+)<\/a><\/td>\s*<td align="center" style="font-size: 9pt"><a href=# onclick="[^"]*from_username\.value='([^']+)'[^"]*">([^<]+)<\/a><\/td>\s*<td align="left"><b>·<\/b>&nbsp;<a target=_blank class=fontcolor3 href="view\.asp\?id=(\d+)">([\s\S]*?)<\/a><\/td>\s*<td align="center">([\s\S]*?)<\/td>\s*<td align="center" style="font-size: 9pt">(\d{4})-(\d{1,2})-(\d{1,2})<\/td>/g;

const KEY = {
 教务: ['成绩', '选课', '退课', '补选', '修读', '学分', '学籍', '考试', '四六级', '推免', '保研', '毕业', '转专业', '辅修', '双学位', '培养方案', '教学', '课程', '论文', '答辩', '实践', '实习', '学位'],
 交换: ['交换', '交流生', '国际', '海外', '暑期学校', '访学', '留学', '港澳台', '签证', '学分认定', '英文授课'],
 竞赛: ['竞赛', '大赛', '比赛', 'ACM', 'ICPC', 'CCPC', '数学建模', '挑战杯', '创新创业', '互联网+', '电子设计', '程序设计', '蓝桥', '机器人', 'AI挑战'],
 科研: ['科研', '实验室', '课题', '申报', '基金', '自然科学基金', '重点研发', '学术报告', '讲座', '论坛', '研讨会', '论文', '专利', '人工智能', 'AI', '计算机', '大数据', '算法', '模型'],
 学工: ['奖学金', '助学金', '评奖', '评优', '贷款', '勤工', '就业', '招聘', '实习'],
};

function classify(cat, text) {
  const tags = new Set();
  for (const [k, words] of Object.entries(KEY)) {
    if (words.some((w) => text.includes(w))) tags.add(k);
  }
  if (cat === '教务') tags.add('教务');
  if (cat === '科研') tags.add('科研');
  if (cat === '讲座') tags.add('科研');
  if (cat === '学工') tags.add('学工');
  return [...tags];
}

function todayCN() {
  const now = new Date(Date.now() + 8 * 3600 * 1000);
  return { y: now.getUTCFullYear(), m: now.getUTCMonth() + 1, d: now.getUTCDate() };
}

const pad = (n) => String(n).padStart(2, '0');
const fmt = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
function shift(dayStr, delta) {
  const [y, m, d] = dayStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return fmt(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}
const STATE_FILE = path.join(DIR, 'state.json');
const WINDOW_FILE = path.join(DIR, 'window.json');

function readLastSuccess() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    return /^\d{4}-\d{2}-\d{2}$/.test(s.lastSuccess) ? s.lastSuccess : null;
  } catch (e) {
    return null;
  }
}

async function detail(id) {
  const res = await getR(`${BASE}/board/view.asp?id=${id}`);
  const html = res.body;
  const title = (html.match(/<span style="font-family:方正小标宋简体[^>]*><b>([\s\S]*?)<\/b><\/span>/) || [])[1] || '';
  const meta = (html.match(/<font color=#808080>([^<]+)<\/font>/) || [])[1] || '';
  let body = '';
  const start = html.indexOf('<td height="300" valign=top>');
  if (start >= 0) {
    const seg = html.slice(start, start + 60000);
    const end = seg.indexOf('<tr><td style="font-size: 9pt" height=0>');
    body = stripTags(end > 0 ? seg.slice(0, end) : seg).slice(0, 1200);
  }
  return { title: stripTags(title), meta: meta.trim(), body };
}

(async () => {
  const list = await getR(`${BASE}/board/infolist.asp`);
  if (!list.body.includes('注销')) {
    console.log(JSON.stringify({ ok: false, needLogin: true }));
    process.exit(2);
  }
  const t = todayCN();
  const todayStr = fmt(t.y, t.m, t.d);
  const last = readLastSuccess();
  const wantFrom = last ? shift(last, 1) : todayStr;
  const capFrom = shift(todayStr, -6); // 最多回溯 7 天
  let from = wantFrom < capFrom ? capFrom : wantFrom;
  if (from > todayStr) from = todayStr; // 同一天重复执行时仍输出当天
  const window = { from, to: todayStr, days: 0 };
  {
    let d = from, n = 0;
    while (d <= todayStr) { n++; d = shift(d, 1); }
    window.days = n;
  }
  const inWindow = (s) => s >= from && s <= todayStr;

  const rows = [];
  {
    const blocks = list.body.split(/<tr\b/i);
    for (const b of blocks) {
      const idm = b.match(/view\.asp\?id=(\d+)/);
      const dm = b.match(/(\d{4})-(\d{1,2})-(\d{1,2})<\/td>/);
      if (!idm || !dm) continue;
      const ds = fmt(+dm[1], +dm[2], +dm[3]);
      if (!inWindow(ds)) continue;
      const cm = b.match(/infotype=([^"]+)">([^<]+)</);
      const um = b.match(/from_username\.value='([^']+)'/);
      const tm = b.match(/<a[^>]*href="view\.asp\?id=\d+"[^>]*>([\s\S]*?)<\/a>/);
      let title = tm ? stripTags(tm[1]) : '';
      title = title.replace(/^\|?置顶\|?\s*/, '').trim();
      if (!title) {
        const am = b.match(/view\.asp\?id=\d+[^>]*title="([^"]+)"/);
        if (am) title = am[1];
      }
      if (!title) continue;
      rows.push({
        id: idm[1],
        cat: cm ? cm[2] : '',
        unit: um ? um[1] : '',
        title,
        date: ds,
        url: `${BASE}/board/view.asp?id=${idm[1]}`,
      });
    }
  }

  // 只给“可能相关”的条目抓详情，控制请求量
  const SZ_RE = /思政学分|思政实践|第二课堂|实践学分|志愿服务|公益|义工|志愿|劳动教育|义务劳动|社会实践|三下乡|返家乡|研学|研习南粤|红色教育|青马|青年之友讲坛|荔园经世讲堂|荔园金声讲堂|升旗|党日|团日|党课|团课|思政|宣讲团|寒招|支教|荔研论坛|健康荔园|美育|文艺汇演|辩论赛|合唱|歌手大赛|舞蹈大赛|挑战杯/;
  const ABROAD_RE = /(交换|访学|留学|出国|联培|3\+1\+1|申硕|申博|直博|保研|推免|考研|留学基金委|留基委|CSC|雅思|托福|GRE|硕士申请|博士申请|招生宣讲|项目宣讲|留学申请|海外交流)/;
  const INBOUND_RE = /留学生|来华|留学研究生|留学博士研究生|留学硕士研究生/;
  const FUND_RE = /奖学金|资助|公费|免学费|补助|助学金|补贴|减免|CSC|留基委|奖助/;
  const SELF_RE = /自费|费用自理|学费自理/;
  const INTERN_RE = /实习|实训|见习|顶岗/;
  const PARTY_RE = /入党|发展党员|积极分子|预备党员|党员发展|转正|党校|党课|组织员|党员/;
  const CIVIL_RE = /公务员|考公|国考|省考|选调生|选调|事业单位|三支一扶|西部计划|基层就业|选聘/;
  const scored = rows.map((r) => ({
    ...r,
    tags: classify(r.cat, r.title),
    sizheng: SZ_RE.test(r.title),
    studyAbroad: ABROAD_RE.test(r.title) && !INBOUND_RE.test(r.title),
    funding: FUND_RE.test(r.title),
    selfPay: SELF_RE.test(r.title),
    intern: INTERN_RE.test(r.title),
    party: PARTY_RE.test(r.title),
    civil: CIVIL_RE.test(r.title),
  }));
  const wanted = scored
    .filter((r) => r.tags.length > 0 || r.sizheng || r.studyAbroad || r.funding || r.intern || r.party || r.civil)
    .slice(0, 60);
  for (const w of wanted) {
    try {
      const d = await detail(w.id);
      w.meta = d.meta;
      w.snippet = d.body.slice(0, 400);
      const dl = d.body.match(/(?:报名|申请|提交|截止|申报)[^。；\n]{0,20}(?:截止|截至)?[^。；\n]{0,30}(\d{1,2}月\d{1,2}日[^。；\n]{0,10}|\d{4}年\d{1,2}月\d{1,2}日[^。；\n]{0,10})/);
      if (dl) w.deadlineHint = dl[0].slice(0, 60);
    } catch (e) { w.meta = ''; w.snippet = ''; }
  }

  const TEACHER_RE = /教师|教学研讨|示范课|教研|课程建设|教学创新大赛|青年教师|师资|教学成果|培养方案修订|教学观摩|教学名师|教学能力/;
  const STUDENT_RE = /学生|本科生|研究生|报名|竞赛|大赛|奖学金|招生|选课|考试/;
  const AI_RE = /AI|人工智能|大模型|机器学习|计算机|算法|大数据|智能体|机器人|语言模型|深度学习|神经网络|编程/i;
  for (const r of scored) {
    const t = r.title + ' ' + (r.snippet || '');
    r.teacher = TEACHER_RE.test(r.title) && !STUDENT_RE.test(r.title);
    r.ai = AI_RE.test(r.title + ' ' + (r.snippet || '').slice(0, 200));
    r.sizheng = r.sizheng || SZ_RE.test(t);
    r.studyAbroad = r.studyAbroad; // 只用标题判断，避免正文偶发词误报
    r.funding = FUND_RE.test(r.title) || FUND_RE.test((r.snippet || '').slice(0, 300));
    r.selfPay = SELF_RE.test(r.title);
    r.intern = INTERN_RE.test(r.title) || INTERN_RE.test(t);
    r.party = PARTY_RE.test(r.title) || PARTY_RE.test(t);
    r.civil = CIVIL_RE.test(r.title) || CIVIL_RE.test(t);
  }

  const byDate = rows.reduce((a, r) => ((a[r.date] = (a[r.date] || 0) + 1), a), {});
  const totalToday = rows.filter((r) => r.date === todayStr).length;
  const out = {
    ok: true,
    date: todayStr,
    window,
    totalToday,
    totalWindow: rows.length,
    byDate,
    items: scored,
  };
  fs.writeFileSync(path.join(DIR, 'today.json'), JSON.stringify(out, null, 2));
  fs.writeFileSync(WINDOW_FILE, JSON.stringify({ from, to: todayStr }, null, 2));
  fs.writeFileSync(STATE_FILE, JSON.stringify({ lastSuccess: todayStr, updatedAt: new Date().toISOString() }, null, 2));
  const summary = {
    ok: true,
    date: todayStr,
    window,
    totalToday,
    totalWindow: rows.length,
    byDate,
    byCat: rows.reduce((a, r) => ((a[r.cat] = (a[r.cat] || 0) + 1), a), {}),
    file: path.join(DIR, 'today.json'),
  };
  console.log(JSON.stringify(summary));
})().catch((e) => { console.log(JSON.stringify({ ok: false, error: e.message })); process.exit(1); });







