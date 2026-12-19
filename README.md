# HomeTable · 私人料理手记与家庭点菜

用一本中文料理手记记录做法、照片和心得。挑几道菜公开给朋友看，家宴前分享邀请链接或二维码，收齐点单后决定每道菜的份数。主人支持密码与通行密钥（Passkey）登录，访客无需账号。

**自建服务器** · [Docker Hub 免构建 Compose](compose.hub.yml) · [Docker 部署与 Cloudflare 迁移指南](docs/DOCKER.md) · 支持 amd64 和 arm64，使用 SQLite 和本地照片目录，可开启[自动备份与校验](docs/DOCKER.md#backup)。

| 入口 | 能做什么 |
| --- | --- |
| 首页及 `/menu` | 匿名浏览主人公开的菜名、分类、简介和封面。昵称与头像也对外可见。 |
| `/settings` | 主人认领与登录、设置厨房密码、管理通行密钥、设备和恢复码、切换「仅允许通行密钥登录」、更换头像、管理分类、备份及优化旧照片。 |
| 菜谱 | 新建、收藏、裁切、重新取景、查看原有底图。默认私密。 |
| 家宴 | 自选菜品、限选、截止时间、邀请轮换、点单汇总。昵称相同也保留独立订单。 |

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/frayscc/hometable)

按钮从上游默认分支创建独立厨房。已有厨房请先读[升级与重建指南](docs/UPGRADE.md)，保留现有 D1、私有 R2 和正式域名。

## 第一次部署到 Cloudflare

1. 准备 GitHub 和 Cloudflare 账户，选择 Workers Free，按[官方说明](https://developers.cloudflare.com/r2/get-started/)启用 R2。可能需要完成结算设置。用量超出免费额度可能产生费用，请查看账户用量。无需 VPS 或外部 CDN。
2. 点击上方 **Deploy to Cloudflare** 按钮，授权创建自己的项目仓库并选择一个未使用的 Worker 名称。根目录为 `/`，生产分支为 `main`，构建命令为 `npm run build`，首次部署命令为 `npm run deploy`（确认使用根目录的 `wrangler.jsonc`）。已有同名资源时先检查归属，给新项目使用独立资源。
3. [Cloudflare 按钮](https://developers.cloudflare.com/workers/platform/deploy-buttons/)会根据 `wrangler.jsonc` 自动配置 D1（`DB`）和私有 R2（`PHOTOS`），并应用 `migrations/` 下的数据库迁移。请核对 Worker 绑定中的 `DB` 指向新 D1、`PHOTOS` 指向新 R2，且保持 R2 的公开访问关闭状态。若模板 ID 仍是全零、没有建好资源或没有迁移权限，请按下文「资源或初始化没有自动完成」补齐。
4. **先确定长期使用的网址（强烈推荐自定义域名）。** 虽然可以先使用 Worker 详情显示的 `https://名称.子域.workers.dev` 测试，但强烈建议绑定自己的域名：在 Cloudflare 托管该区域，进入 Worker → 设置 → 域和路由 → 添加 → [自定义域](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)，等待 DNS 和证书生效（检查已有记录，避免覆盖其他站点）。自定义域名在各网络环境下更稳定，且 **Passkey 通行密钥严格绑定到完整域名**，先定好最终域名可避免日后迁移密钥。
5. 在 Worker 运行时的「变量和机密」中配置以下两项，然后保存并发布：
   - **文本变量 `APP_ORIGIN`**：值为最终访问的完整 HTTPS 地址，含协议，不含末尾斜杠、路径或通配符（例如 `https://kitchen.example.com`）。也可以在自己仓库的 `wrangler.jsonc` 中添加 `"vars":{"APP_ORIGIN":"https://你的正式域名"}`（注意不要仅设为构建变量；`npm run deploy` 自带 `--keep-vars`，不会覆盖控制台里设好的变量）。未配置或访问域名与 `APP_ORIGIN` 不匹配时，API 会返回 `403`。确认自定义域名生效后，可在自己的配置中关闭 `workers_dev`。
   - **机密（Secret）或变量 `ADMIN_PASSWORD`**：设置一个不少于 8 位字符的初始认领密码。设置后**无需在本机安装 Node.js 或手动操作 D1 控制台**即可在网页完成认领。
6. 访问正式域名的 `/api/home`。匿名空厨房应返回含空 `dishes` 的 JSON。返回 `403` 请检查浏览器地址与 `APP_ORIGIN` 是否一致；返回 `503` 请检查 D1 迁移（`0001`–`0006`）是否已应用。随后按下节完成认领。

### 安全认领与 Passkey 绑定

配置好 `APP_ORIGIN` 与 `ADMIN_PASSWORD` 后，全程只需在浏览器中操作：

1. **验证初始密码并设置厨房登录密码**：在正式域名打开 `/settings`，输入环境变量中配置的 `ADMIN_PASSWORD` 作为初始密码，并立即设置你自己的**厨房登录密码**（至少 8 位）。提交后服务端会验证初始密码、将新密码通过 PBKDF2-SHA256 哈希写入数据库并自动为你登录，同时清理一次性的 `bootstrap` 记录。初始化完成后，原有 `ADMIN_PASSWORD` 不会再被接受，可在 Cloudflare 控制台按需移除。
2. **完善厨房资料或导入备份**：登录后即可设置厨房名称、主人昵称、头像，保存后点击「我的厨房」。若要从旧厨房导入备份，请在首次保存资料或上传头像**之前**导入（如已有内容，也可在导入时选择覆盖已有厨房数据）。家宴链接和二维码使用当前已验证站点地址，访客身份保存在该站点的 Cookie 中，换浏览器或清除 Cookie 会得到新身份。
3. **绑定通行密钥**。在正式域名的 `/settings` 添加通行密钥，建议再为独立设备添加备用密钥。先在新窗口验证登录，确认能使用后再决定是否开启「仅允许通行密钥登录」。
4. **保存恢复码**。在设置中生成一次性恢复码并离线保管。新码会立即替换旧码。丢失登录方式时，可使用恢复码设置新密码。成功后密码登录重新开启，所有旧会话退出。请重新登录，核对并移除遗失设备的通行密钥，再生成新的恢复码。

#### 备选方式：未设置 `ADMIN_PASSWORD` 时通过本地 SQL 认领

如果部署时没有配置 `ADMIN_PASSWORD` 环境变量，或更习惯本地生成一次性数据库凭证，原有脚本方式仍然完全可用。在自己的电脑安装 Node.js 22.12+ 或 24，下载自己的仓库并在项目目录执行（只用 Node 内置库，无需登录 Wrangler）：

```sh
node scripts/issue-bootstrap.mjs --console
```

把终端生成的 **SQL** 复制到刚绑定的 D1 → 控制台执行，只有返回一行 `expires` 时本次初始密码才有效。明文密码保存在终端显示的本地 `.local/bootstrap-*.txt` 文件中，数据库仅存摘要；已有有效密码或已初始化主人时无法覆盖。不要在公共构建日志中运行，也不要上传密码文件。

随后在正式域名打开 `/settings`，用该初始密码设置厨房登录密码，再到厨房设置中创建主通行密钥。凭证在签发后 24 小时或首次初始化成功时失效，完成后请删除本地密码文件。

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

「厨房设置 → 导出备份」保存菜谱、分类、标签、家宴、已提交点单、头像、个人照片和取景底图。明文文件请加密保存。支持导入空厨房，也可由主人确认覆盖已有内容。覆盖时会保存上一次厨房数据及照片引用，下一次覆盖时替换该还原点。登录凭据、会话与访客草稿不随 JSON 文件迁移。**每次导入都会生成新的邀请链接**，即使域名相同，也请向客人重发进行中家宴的链接或二维码。另行备份 D1 和 R2 可保留完整部署状态。旧照片可在设置中每批优化最多 10 张，详情见[升级指南](docs/UPGRADE.md)。

## 常见问题

| 现象 | 检查方法 |
| --- | --- |
| DNS 异常、证书不匹配 | 查看域名状态、权威解析和证书签发情况，对比不同网络。不要忽略证书告警或固定边缘 IP。 |
| API 403、503 或 Passkey 失败 | 403 请核对浏览器地址与 `APP_ORIGIN` 完全一致，使用系统浏览器和 HTTPS；503 请检查 D1 迁移（`0001`–`0006`）是否已应用。换域名导致 Passkey 失效时可用厨房密码登录（未启用「仅允许通行密钥登录」前）并重新绑定，或见[升级指南](docs/UPGRADE.md)。 |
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
# 独立服务验证需要 Node.js 24 和 OpenSSL，容器验证还需要 Docker Compose v2。
npm run test:node
npm run test:docker
RUNS=3 CAPTURE=1 node scripts/measure.mjs
```

参阅[稳定性更新与验收](docs/RELIABILITY.md)、[早期性能诊断](docs/PERFORMANCE.md)、[产品说明](PRODUCT.md)和[设计规范](DESIGN.md)。
