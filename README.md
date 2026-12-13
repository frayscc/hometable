# HomeTable · 私人料理手记与家庭点菜

用一本中文料理手记记录做法、照片和心得。挑几道菜公开给朋友看，家宴前分享邀请链接或二维码，收齐点单后决定每道菜的份数。主人用通行密钥登录，访客无需账号。

| 入口 | 能做什么 |
| --- | --- |
| 首页及 `/menu` | 匿名浏览主人公开的菜名、分类、简介和封面。昵称与头像也对外可见。 |
| `/settings` | 主人登录、更换头像、设置厨房名称、管理分类、备份及优化旧照片。 |
| 菜谱 | 新建、收藏、裁切、重新取景、查看原有底图。默认私密。 |
| 家宴 | 自选菜品、限选、截止时间、邀请轮换、点单汇总。昵称相同也保留独立订单。 |

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/frayscc/hometable)

按钮读取上游默认分支。**VNext 合并前**，请仅在包含本分支代码的独立仓库测试，替换按钮链接的 `url` 为自己的仓库地址。已有厨房请先读[升级指南](docs/UPGRADE.md)，不要重新点按钮创建另一套餐桌。

## 第一次部署

1. 准备 GitHub 和 Cloudflare 账户，选择 Workers Free，按[官方说明](https://developers.cloudflare.com/r2/get-started/)启用 R2。可能需要完成结算设置。用量超出免费额度可能产生费用，请查看账户用量。无需 VPS 或外部 CDN。
2. 点击按钮，授权创建自己的项目仓库。选择一个未使用的 Worker 名称。根目录为 `/`，生产分支为 `main`，构建命令为 `npm run build`，首次部署命令为 `npm run deploy`。确认使用根目录的 `wrangler.jsonc`。已有同名资源时先检查归属，给新项目使用独立资源。
3. [Cloudflare 按钮](https://developers.cloudflare.com/workers/platform/deploy-buttons/)支持自动配置 D1 和 R2。核对 Worker 绑定中的 `DB` 指向新 D1，`PHOTOS` 指向私有 R2。保留 R2 的公开访问关闭状态。按钮不会替你确定最终域名或注册主人。若模板 ID 仍是全零、没有建好资源或没有迁移权限，请按下文补齐。
4. **先确定长期使用的网址，再注册通行密钥。** 可选 Worker 详情显示的完整 `https://名称.子域.workers.dev`。使用自己的域名时，在 Cloudflare 托管该区域，进入 Worker → 设置 → 域和路由 → 添加 → [自定义域](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)，等待 DNS 和证书生效。检查已有记录，避免覆盖其他站点。
5. 在 Worker 运行时的「变量和机密」里新增文本变量 `APP_ORIGIN`，值为最终 HTTPS 地址，含协议，不含末尾斜杠、路径或通配符。保存并发布变量。也可以在自己的 Wrangler 配置中添加 `"vars":{"APP_ORIGIN":"https://你的正式域名"}`。不要仅设为构建变量。未配置或域名不匹配时，API 拒绝访问。使用自定义域名后可在自己的配置关闭 `workers_dev`。
6. 访问正式域名的 `/api/home`。匿名空厨房应返回含空 `dishes` 的 JSON。403 请检查地址，503 请检查迁移。再按下节认领厨房。

### 安全认领

在自己的电脑安装 Node.js 22.12+ 或 24，下载并解压自己的仓库，在项目目录执行下行命令。该步骤只用 Node 内置库，不需要登录 Wrangler。

```sh
node scripts/issue-bootstrap.mjs --console
```

把终端生成的 **SQL** 复制到刚绑定的 D1 → 控制台执行。只有返回一行 `expires` 时，本次密码才有效。密码保存在终端显示的本地 `.local/bootstrap-*.txt` 文件，数据库只接收摘要。已有有效密码或已注册主人时无法覆盖。不要在公共构建日志中运行，不要上传密码文件。

在正式域名打开 `/settings`，输入密码并按设备提示创建通行密钥。密码在签发后 24 小时或首次注册成功时失效，取消注册可重试。过期且尚未注册可重新签发。删除本地密码文件。建议在登录后五分钟内添加独立的备用密钥，超时可退出再登录。

新厨房可设置名称、主人昵称、头像，保存后点「我的厨房」。若要导入备份，请在首次保存资料或上传头像**之前**导入。家宴链接和二维码使用当前已验证站点地址，访客身份保存在该站点的 Cookie 中。换浏览器或清除 Cookie 会得到新身份。

### 资源或初始化没有自动完成

在自己的 Cloudflare 控制台新建 D1 和私有 R2，将自己的仓库中 `wrangler.jsonc` 的数据库名、数据库 ID 和桶名改为实际值，绑定名保持 `DB`、`PHOTOS`。也可在本地安装依赖并用以下命令检查。先确认当前账户和资源归属。

```sh
npm ci
npx wrangler login
npx wrangler whoami
npx wrangler d1 migrations list DB --remote --config wrangler.jsonc
npx wrangler d1 migrations apply DB --remote --config wrangler.jsonc
```

首次 `npm run deploy` 会先应用待执行迁移，再发布通用 Worker。迁移权限不足时，手动应用后把首次发布命令改为 `npx wrangler deploy --config wrangler.jsonc --keep-vars`。D1 用迁移表记录进度。不要单独重放初始化 SQL，不要清空已有库。后续发布建议切换到[候选版本模式](docs/UPGRADE.md)。

## 字体、照片和备份

默认标题使用随仓库分发的 [马善政 OFL 字体](public/fonts/OFL-MaShanZheng.txt)，按需加载 WOFF2 分包。网页无须本机安装字体。方正坚刚楷书等商业字体须另获许可，见[授权及构建方法](public/fonts/README.md)。

「厨房设置 → 导出备份」保存菜谱、分类、标签、家宴、已提交点单、头像、个人照片和取景底图。明文文件请加密保存。仅支持导入尚未写入的厨房，邀请链接重新签发，登录凭据、会话与访客草稿不迁移。另行备份 D1 和 R2 可保留完整部署状态。旧照片可在设置中每批优化最多 10 张，详情见[升级指南](docs/UPGRADE.md)。

## 常见问题

| 现象 | 检查方法 |
| --- | --- |
| DNS 异常、证书不匹配 | 查看域名状态、权威解析和证书签发情况，对比不同网络。不要忽略证书告警或固定边缘 IP。 |
| API 403、Passkey 失败 | 核对浏览器地址与 APP_ORIGIN 完全一致，使用系统浏览器和 HTTPS。换域名见升级指南。 |
| 手机图片空白 | 检查媒体请求状态。404 可能是取消公开、链接轮换、过期或对象缺失。检查私有桶绑定。200 仍慢可看 Server-Timing。禁止给 API 设置整站强制缓存。 |
| 字体外观不同 | 查看 `/fonts/title.css` 与所需 WOFF2 是否成功、是否返回 HTML。检查字体授权构建参数、字符覆盖和缓存。 |
| 菜谱还没显示 | 在菜谱编辑中勾选「公开这道菜」并保存。已登录主人可直接打开 `/menu` 预览。 |

## 开发和验证

```sh
npm ci
npx playwright install chromium webkit
npm run dev:app
```

打开 http://localhost:8787/settings 。本机专用 `wrangler.local.jsonc` 使用隔离数据库和 `.dev.vars` 中随机生成的初始化密码。仅本机 HTTP 回环允许此方式。不要将开发服务器暴露到公网。`npm run dev` 保留使用 LocalStorage 的前端原型，示例图片来自 TheMealDB，仅作开发演示。正式资源白名单排除演示照片和字体样张。

```sh
npm run build
npm run lint
npm test
npm run test:app
npm run test:deploy
RUNS=3 CAPTURE=1 node scripts/measure.mjs
```

参阅[性能与验收报告](docs/PERFORMANCE.md)、[产品说明](PRODUCT.md)和[设计规范](DESIGN.md)。
