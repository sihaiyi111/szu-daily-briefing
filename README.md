# 深大公文通每日简报

抓取校园公文通和几个校内通知页面，按关键词分类，结果保存为 JSON。脚本在 Windows 上运行，通过独立的 Edge 配置保留登录状态。

## 运行

需要 Microsoft Edge 和 Node.js 22 及以上。首次先登录：

```powershell
node browser.js login
```

在弹出的 Edge 窗口登录公文通。勾选“信任此设备”可以减少后续验证，登录状态失效时需要重新登录。

之后运行：

```powershell
cmd /c run.cmd
```

终端输出会话刷新、digest 和 extra 的摘要，详细结果保存在 `today.json` 等文件中。脚本记录上次成功日期，漏跑时最多回溯 7 天。需要每天执行时，应另外配置本机调度。

## 文件

| 文件 | 用途 |
| --- | --- |
| `run.cmd` / `daily.ps1` | 运行入口和执行顺序 |
| `browser.js` | Edge 登录和会话刷新 |
| `digest.js` | 公文通解析、关键词分类和摘要 |
| `extra.js` | 教务部、创新创业中心、校主页通知 |
| `login.js` | 备用 CAS 登录方式 |
| `store-cred.ps1` | 本机保存备用登录凭据 |
| `szu_search.py` | 关键词检索，需要 Python 3 |

分类标签包括学业、升学、实习、考公、入党和思政学分等，匹配依赖脚本中的关键词。

## 本机数据

`cookies.json`、`cred.dat`、`edge-profile/` 保存登录相关信息，不要提交或分享。`cred.dat` 使用 Windows DPAPI 加密；只使用浏览器登录时，可以不保存备用密码。

`state.json`、`window.json` 保存抓取进度，`today.json`、`extra.json` 保存结果，`board.html`、`infolist.html` 是页面缓存。这些路径已加入 `.gitignore`。

公文通入口为 https://www1.szu.edu.cn/board/ 。脚本依赖校内页面结构和登录状态，页面调整后可能需要修改解析逻辑。仅用于个人学习和信息整理。
