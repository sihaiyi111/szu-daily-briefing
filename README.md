# 深大公文通每日简报（szu-daily-briefing）

自动抓取深圳大学「校园公文通」，每天生成一份与学业、升学、实习、考公、入党、思政学分等相关的简报。

> 本项目只包含抓取与分析脚本，**不包含任何账号、密码、cookie、session 或浏览器配置**。所有凭据都保存在本机，见下方「安全说明」。

## 功能

- 通过专用 Edge 配置访问公文通（一次登录并「信任此设备」后，后续免验证码）
- 解析公文通列表页与详情页，按关键词给条目打标签：
  `teacher / ai / sizheng / studyAbroad / funding / selfPay / intern / party / civil`
- 支持**漏推补发**：记录上次成功日期，下次自动合并，最多回溯 7 天
- 生成结构化 `today.json`（标题、单位、日期、分类、摘要、截止提示）
- 补充来源：教务部、创新创业中心、校主页通知公告
- 一个 Python 小工具 `szu_search.py`：在公文通里按关键词检索（GBK 表单）

## 目录结构

| 文件 | 作用 |
|---|---|
| `run.cmd` | 每日任务入口（Windows） |
| `daily.ps1` | 调度逻辑：刷新会话 → 抓列表 → 抓补充来源 |
| `browser.js` | 用 CDP 驱动专用 Edge 配置访问公文通，免验证码 |
| `login.js` | 备用：直接 CAS 登录（校园网内可用） |
| `digest.js` | 解析公文通，生成 `today.json` |
| `extra.js` | 抓取教务部、创新创业、校主页通知公告 |
| `store-cred.ps1` | 用 DPAPI 在本机保存备用登录凭据 |
| `szu_search.py` | 公文通关键词检索 |

## 运行

### 1. 准备

- Windows + Microsoft Edge
- Node.js ≥ 22（用到全局 `WebSocket`）
- Python 3（仅 `szu_search.py` 需要）

### 2. 首次登录（只需一次）

```powershell
node browser.js login
```

会弹出一个独立 Edge 窗口，登录公文通，并勾选「**信任此设备**」。看到公文通列表页后窗口会自动关闭。

### 3. 每日运行

```powershell
cmd /c run.cmd
```

输出三行 JSON：会话刷新、digest 摘要、extra 摘要；详细结果在同目录 `today.json`。

## 生成的文件（已在 `.gitignore` 中忽略）

| 文件 | 内容 |
|---|---|
| `cookies.json` | 会话 cookie（敏感） |
| `cred.dat` | DPAPI 加密的备用登录凭据（仅当前 Windows 用户可解密） |
| `edge-profile/` | 专用 Edge 用户配置（含登录态，敏感） |
| `state.json` / `window.json` | 上次成功日期与抓取窗口 |
| `today.json` / `extra.json` | 本次结果 |
| `board.html` / `infolist.html` | 原始页面 |

## 安全说明

- 仓库内**没有**任何密码、cookie、session、学号或姓名。
- `cred.dat` 使用 Windows DPAPI 加密，只有创建它的 Windows 账户能解密；如果不想存密码，可以跳过 `store-cred.ps1`，只走浏览器配置方案。
- `edge-profile/` 里有你的登录态，务必不要提交或分享。
- 报错时请检查输出里是否包含敏感信息再贴给别人。

## 抓取范围

- 校园公文通：`https://www1.szu.edu.cn/board/`
- 列表页默认返回近一周全部条目；脚本会解析所有行（兼容不同模板，包括置顶行）
- 节假日、周末可能没有新增

## 许可

仅用于个人学习与信息整理，请遵守深圳大学相关规定。
