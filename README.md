# 双彩重叠走势图

把双色球与大乐透按同一年、同一期序号排在一张图里，观察重叠号码、遗漏和横竖斜连号。两个彩种开奖日期可能不同。

[打开在线走势图](https://mompanda.github.io/shuangcai-overlay/) · [下载离线版](https://github.com/mompanda/shuangcai-overlay/releases/latest) · [查看数据文件](public/draws.json)

![双彩重叠走势图，桌面版界面示例](images/overview.png)

## 读图和选号

- 红球与前区共用 01–35，蓝球与后区共用 01–16。圆形代表双色球，方形代表大乐透，同区同号显示 ×2。前区 34、35 仅适用于大乐透，后区 13–16 仅适用于双色球。
- 横线标出同一期相邻号码。竖线、斜线分别表示相邻完整期的同号、差一号，遇到跨年、断档或未配齐时中断。
- 遗漏在完整归档上计算，按区统计两个彩种连续未出现的期数。≥ 表示下界，? 表示本行尚未配齐。仅修改显示范围不会重算历史。
- 近 50、120、300、500 期按有开奖的行数计算，空白选号行另计。区间查询含首尾，手机可展开“区间与图表设置”。点击期号查看两彩种的当期详情。
- 每个彩种按最近已收录的期号推算下一行。预览行只供选号，年末的实际期号、日期和开奖结果以官方公告为准。

## 记录与备份

新方案只写入当前浏览器的网站存储，不上传号码或名称。共用浏览器配置文件的人能看到同一份记录。切换站点、设备、浏览器或清理网站数据前，在“我的记录”导出 JSON 备份，再到目标页面导入。导入按编号合并，重号保留本地版本。请勿把个人备份提交到仓库。

离线版下载后可直接用浏览器打开，使用打包时的开奖快照。浏览器可能限制本地文件持久存储，重要记录请另存备份。

## 开奖数据

历史资料来自[新浪双色球](https://view.lottery.sina.com.cn/lotto/pc_zst/index?lottoType=ssq&actionType=chzs&type=500&dpc=1)与[新浪大乐透](https://view.lottery.sina.com.cn/lotto/pc_zst/index?lottoType=dlt&actionType=chzs&type=500&dpc=1)。开奖信息以官方公告为准。此项目仅用于历史观察，不提供投注交易或中奖预测。

Pages 先加载同目录的开奖快照，再向[原站公开开奖接口](https://shuangcai-overlay-xw.mompanda.chatgpt.site/api/draws)核对归档。访问页面时、前台每 15 分钟和点击“刷新数据”时检查。原站接口只提供已入库的结果，刷新页面不会触发原站抓取。源站中断、历史缺行、倒退或冲突时保留已验证数据。页面标明期号和快照时间，时间采用北京时间。

## 本地构建

需要 Node.js 22 或更高版本和 npm。在项目根目录运行以下命令。

```sh
npm ci
npm test
npm run build
npm run preview
```

预览地址为 [http://127.0.0.1:4187/shuangcai-overlay/](http://127.0.0.1:4187/shuangcai-overlay/)。静态文件使用相对路径。构建同时生成 Pages 发布目录 `docs/`、通用静态目录 `dist/` 和单文件 `offline/shuangcai-overlay.html`。运行时无需安装数据库或配置密钥。

## 维护快照

运行 `npm run update-data` 分别抓取两彩种最近 500 期。两份数据都通过期号连续性、号码、列位、和值与跨度校验，并与旧记录一致后，才替换 `public/draws.json`，旧期归档会保留。无新增时不改文件。

```sh
npm run update-data
npm test
npm run build
git add public/draws.json docs
git commit -m "更新开奖归档"
git push
```

本站从 `main` 分支的 `/docs` 目录发布。更新代码或快照后需重新构建并提交对应的静态文件。使用其他域名部署时，默认先使用仓库快照，在线核对需原站允许该来源。第三方依赖许可见 [THIRD_PARTY_NOTICES.txt](docs/THIRD_PARTY_NOTICES.txt)。
