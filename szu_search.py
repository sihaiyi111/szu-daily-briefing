# -*- coding: utf-8 -*-
"""在公文通里按关键词检索（GBK 表单提交）"""
import json
import re
import sys
import urllib.parse
import urllib.request

COOKIE = json.load(open("cookies.json", encoding="utf-8"))
HOST = "www1.szu.edu.cn"
CK = "; ".join(f"{k}={v}" for k, v in COOKIE.get(HOST, {}).items())
BASE = "https://www1.szu.edu.cn/board/"


def search(keyword, dayy="183#6个月内"):
    body = urllib.parse.urlencode({
        "keyword": keyword,
        "from_username": "",
        "dayy": dayy,
        "searchb1": "搜索",
    }, encoding="gbk").encode()
    req = urllib.request.Request(
        BASE + "infolist.asp",
        data=body,
        headers={
            "User-Agent": "Mozilla/5.0",
            "Content-Type": "application/x-www-form-urlencoded",
            "Cookie": CK,
            "Referer": BASE + "infolist.asp",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("gbk", "ignore")


def clean(s):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", s)).strip()


def parse(html):
    out = []
    for b in re.split(r"<tr\b", html):
        mid = re.search(r'view\.asp\?id=(\d+)', b)
        if not mid:
            continue
        mt = re.search(r'view\.asp\?id=\d+"[^>]*>(.*?)</a>', b, re.S)
        md = re.search(r"(\d{4})-(\d{1,2})-(\d{1,2})</td>", b)
        if not (mt and md):
            continue
        mu = re.search(r"from_username\.value='([^']+)'", b)
        mc = re.search(r"infotype=([^\"]+)\">([^<]+)</a>", b)
        title = clean(mt.group(1))
        if len(title) < 4:
            continue
        out.append({
            "id": mid.group(1),
            "date": f"{md.group(1)}-{int(md.group(2)):02d}-{int(md.group(3)):02d}",
            "unit": mu.group(1) if mu else "",
            "cat": mc.group(2) if mc else "",
            "title": title,
        })
    # 去重
    seen, uniq = set(), []
    for it in out:
        if it["id"] in seen:
            continue
        seen.add(it["id"])
        uniq.append(it)
    return uniq


def show(kw, limit=25):
    html = search(kw)
    rows = parse(html)
    total = re.search(r"共(\d+)条", html)
    print(f"\n### {kw}  命中 {total.group(1) if total else '?'} 条（显示前 {limit}）")
    for r in rows[:limit]:
        print(f"{r['date']} [{r['cat']}] {r['unit']} | {r['title']} | id={r['id']}")


if __name__ == "__main__":
    for kw in sys.argv[1:]:
        try:
            show(kw)
        except Exception as e:
            print("ERR", kw, e)
