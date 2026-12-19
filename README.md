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

GitHub Actions 每天按北京时间 **21:47、22:37、次日 07:17** 直接核对两个彩种。关闭电脑和网页后仍可运行。每次成功都会发布[本站开奖快照](https://mompanda.github.io/shuangcai-overlay/draws.json)。新开奖会追加到仓库，只有核对时间变化时不提交代码。浏览器只从本站读取数据，前台每 15 分钟检查一次，点击“刷新数据”可立即重新读取已发布结果。

“快照生成于”表示归档内容最近变化的时间，“最近核对于”表示两个彩种均成功校验的时间。两者均用北京时间显示。超过 24 小时未成功核对会提示用户核实。数据源更新可能晚于开奖时间。

### 运行状态与手动补查

1. 在[自动核对双彩开奖并发布](https://github.com/mompanda/shuangcai-overlay/actions/workflows/update-draws.yml)查看运行结果。摘要列出最新期号和新增条数。
2. 如需重新抓取，有写入权限的维护者可点 **Run workflow**，选择 `main`。运行成功后再刷新网页。
3. 暂时性网络错误最多重试两次。任一彩种校验失败、开奖冲突、期号倒退或缺期，均停止本次发布并保留线上数据。排查时先看失败步骤的日志，核对原始页面后重新运行。

若 GitHub 调度积压，工作流还会利用提前排入的备用任务补查。每天北京时间 17:43 至 20:43 每小时安排一次备用触发。只有实际启动时间落在 21:37 至 22:37 之前、且该时段尚无新增归档时，备用任务才会抓取和发布。正常启动时直接跳过。原有三个常规时点不受此限制。

GitHub 可能延迟或丢弃定时任务，不能保证准点运行。公开仓库长期无活动也可能暂停定时任务。若出现停用提示，请在 Actions 页面重新启用。[GitHub 定时触发说明](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

## 本地构建

需要 Node.js 22 或更高版本和 npm。在项目根目录运行以下命令。

```sh
npm ci
npm test
npm run build
npm run preview
```

预览地址为 [http://127.0.0.1:4187/shuangcai-overlay/](http://127.0.0.1:4187/shuangcai-overlay/)。静态文件使用相对路径。构建同时生成网页目录 `docs/`、通用静态目录 `dist/` 和单文件 `offline/shuangcai-overlay.html`。运行时无需安装数据库或配置密钥。

## 维护快照

日常维护由[工作流](.github/workflows/update-draws.yml)负责。仅需在本地排查或更新离线文件时，先同步 `main` 分支，再运行以下命令。两个彩种各取最近 500 期。两份数据都通过期号连续性、号码、列位、和值与跨度校验，并与旧记录一致后，才原子替换 `public/draws.json`，保留旧期归档。无新增时只更新最近成功核对时间。

```sh
npm run update-data
npm test
npm run build
```

Pages 的发布来源为 **GitHub Actions**。工作流串行运行，使用 GitHub 临时令牌。归档任务只需仓库内容写入权限，部署任务使用 Pages 和身份令牌权限。定时与手动运行直接使用 `docs/` 内已构建的网页，并替换其中的开奖快照。修改前端后，请运行 `npm run build`，将源码与更新的 `docs/` 一起提交。代码推送时工作流会重新构建并核对产物。第三方依赖许可见 [THIRD_PARTY_NOTICES.txt](docs/THIRD_PARTY_NOTICES.txt)。
