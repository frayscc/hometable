# HomeTable

私人料理手记与家庭点菜系统。前端已验收，第三阶段采用 Cloudflare Workers、Hono、Drizzle、D1、R2 和 Workers Static Assets。正式站为 https://hometable.frayde.com 。

## 从 GitHub 构建，在 Cloudflare 手动发布

在 Cloudflare 的 Workers & Pages 打开已有的 `hometable`，进入 Settings → Builds → Connect，授权 GitHub 仅读取 `frayscc/hometable`。沿用现有域名、D1 和私有 R2。无需在 GitHub 设置令牌。

| 配置 | 值 |
| --- | --- |
| 生产分支 | `main` |
| 根目录 | 仓库根目录 |
| Build command | `npm run build:production` |
| Deploy command | `npm run cf:upload` |
| 非生产分支构建 | 关闭 |

保存前确认 Deploy command 为上表中的命令。每次推送后 Cloudflare 生成候选版本，线上流量保持不变。在 Deployments → Version History 选择对应版本，点击 Deploy，将流量设为 100% 并确认。参见 [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/)。

生产配置为 `wrangler.production.jsonc`。当前生产 D1 已执行 0001 和 0002，本版无需迁移。发布不会重置通行密钥、菜谱或照片。未来有新迁移时，单独审查并执行。可在本机运行 `npm run build:production && npm run cf:upload -- --dry-run` 验证打包。

## 公开菜单

访客打开首页即可浏览。已登录的主人可在 `/menu` 查看公开效果，在 `/settings` 更换或移除头像。头像和昵称公开显示。新旧菜品默认私密，在编辑页勾选「公开这道菜」并保存即可展示菜名、分类、封面和简介。取消勾选并保存后停止公开。家宴仍需邀请。访客已经保存的副本无法撤回。

## 正式站与主人登录

- 构建只发布白名单资源，排除演示照片和方正字体文件。优先匹配设备上的坚刚楷书，回退到马善政。
- 空厨房由拥有 Cloudflare D1 写权限的管理员在项目根目录运行 `node scripts/issue-bootstrap.mjs`。随机密码仅保存于本机 `.local/bootstrap-*.txt`，生产 D1 保存摘要，有效期 24 小时。过期未注册时重新运行。请勿将文件上传、提交或分享。
- 在正式域名完成设备验证后，第一把通行密钥入库时即删除摘要。取消注册可重试。注册完成后删除本机密码文件。登录后五分钟内在厨房设置中添加独立备用密钥，超时请退出再登录。访客沿用邀请链接。
- 若丢失所有密钥，先确认云账号安全并备份 D1。仅在确需撤销全部主人设备时，由管理员在生产 D1 控制台依次执行 `DELETE FROM ceremonies;`、`DELETE FROM sessions;`、`DELETE FROM passkeys;`，再签发新的初始化密码。这会撤销所有主人登录凭据，保留菜谱与照片。日常更新无需执行。
- 登录逻辑在 `worker/auth.ts`，表和一次性消费触发器在 `migrations/0002_passkeys.sql`。本机与正式站的凭据和数据互相独立。

## 第三阶段本机版

使用 Node.js 24。首次运行以下命令。

```sh
npm ci
npm run dev:app
```

打开 [我的厨房](http://localhost:8787/)。首次启动脚本会在项目根目录创建仅当前用户可读写的 `.dev.vars`，本机首次注册通行密钥时使用 `ADMIN_PASSWORD=` 后面的值。不要分享这个文件。脚本只应用本地迁移，不会创建远程资源。修改前端后用 `npm run build` 更新静态文件。

- 新厨房初始为空。若要保留原型记录，请在首次保存任何数据之前导入。
- 另启 `npm run dev`，在原录入数据的浏览器和地址打开 [原型设置](http://localhost:5173/settings)，选择「导出备份」。在 [新版厨房设置](http://localhost:8787/settings) 中选择「导入备份」。请只导入可信的 HomeTable 文件。
- 导出包含菜谱、分类标签、家宴、已提交点单、个人照片和取景底图。演示照片保留本地路径。导出不保留登录会话、访客草稿或有效邀请令牌。备份为明文，请保存在私人位置。导入时重新签发邀请，旧点单作为历史保留。导入后原型数据不会被覆盖。
- 数据目录为 `.wrangler/state`，不要将它当作构建缓存删除。设置页可检查上传超过七天且当前未被菜谱或家宴引用的照片，手动确认才删除。删除照片前先导出备份。
- 使用另一浏览器或独立隐私窗口在同一台电脑打开邀请链接体验。主人和访客端在页面可见时每十秒检查更新。切换浏览器或清除 Cookie 会生成新的访客身份。本机模式下，微信及其他设备不能访问回环地址。

## 第三阶段工程与验证

`worker/index.ts` 提供同源 API、登录及媒体访问。主人会话默认七天，访客 Cookie 默认九十天。主人使用通行密钥登录。访客只收到开放的菜品简介和封面以及本人的提交。关闭、过期及换令牌后立即禁止新请求。已加载的页面在下次检查时更新。

`migrations/0001_kitchen.sql` 定义厨房配置、菜谱、家宴、点单、会话与登录限流表。`worker/db.ts` 管理 Drizzle 查询和写入校验。主人提交带版本号的厨房快照，服务端只写变动行，旧版本需刷新。访客点单独立写入，不随主人保存而覆盖。照片单独上传 R2，取内容哈希作为文件名。单次 API 请求限制 8 MiB。此版本面向私人厨房，备份在浏览器内存中打包。

```sh
npx playwright install chromium
npm run build
npm run lint
npm test
npm run test:app
```

`npm test` 在原型上做 UI 回归。`npm run test:app` 构建完整应用，在 8791 端口使用独立的 `.wrangler/test-*` 目录测试后端，不操作日常厨房。默认配置中的 D1 ID 为本机占位值。不要将 Wrangler 开发端口暴露到公网。

## 保留的原型

```sh
npm run dev
```

### 原型体验入口

- `/` 我的厨房
- `/recipes` 菜谱作品集（分类、标签、搜索、收藏、排序、列表/网格）
- `/recipes/new` 写料理手记；`/recipes/r1` 完整详情；详情中编辑
- `/feasts` 家宴；`/feasts/new` 创建；`/feasts/f1` 点单、汇总、最终菜单与邀请管理
- `/settings` 主人昵称、分类排序/重命名、标签管理与开发数据恢复
- `/invite/saturday-table` 好友邀请；输入昵称后完成菜单、确认、提交成功
- `/invite/winter-table` 已关闭；`/invite/expired-table` 已过期；未知令牌显示邀请不存在/已更新
- 开发页面右下角“原型体验”可切换主人/好友与成功示例。该入口与恢复按钮在 production build 中移除。

### 原型验收路径

1. 菜谱：分类筛选 → 查看详情和大图 → 新建 → 上传多张本地图片 → 拖拽排序/设封面/调整取景 → 保存 → 编辑 → 刷新。
2. 家宴：新建名称、截止时间 → 分类搜索与选菜 → 创建 → 复制链接/二维码 → 预览好友邀请。
3. 好友：填写昵称 → 选菜 → 查看已选 → 下一步 → 备注 → 提交。返回主人对应家宴，可看到新点单。
4. 主人：好友点单 → 按菜品汇总 → 加入最终菜单 → 调整制作份数/再加一道。
5. 邀请：关闭或重新生成 → 访问旧链接 → 失效页；原点单仍在。延长截止时间可模拟恢复到期邀请。

## 技术与组织

React + Vite + TypeScript strict + Tailwind CSS（Vite 插件）+ React Router + Lucide + QRCode。视觉样式集中在 `src/index.css`；本项目使用具名 CSS 与统一变量组织杂志式页面，Tailwind 可供后续局部扩展。

- `src/types.ts` 领域类型
- `src/data/seed.ts` 26 道菜、9 分类、3 场家宴、8 份点单
- `src/data/repository.ts` Repository 接口与本地实现、跨标签 storage 同步
- `src/data/images.ts` 本地图片验证、缩放、压缩
- `src/components/` 共用布局、反馈、灯箱、弹窗与卡片
- `src/pages/` 主人和好友页面，好友端不展示管理导航或其他人的点单
- `tests/` Playwright 完整流程、邀请规则、响应式与边界数据
- `artifacts/` 浏览器截图；`ACCEPTANCE.md` 检查记录

### 原型边界

所有记录存于当前浏览器同一源的 LocalStorage；清理浏览器会丢失。图片长边最多 1600px。普通照片保存为 JPEG，带透明通道的餐盘保存为 WebP（不支持时回退 PNG），均使用 Data URL，受到本地存储配额约束；保存失败保留表单内容。可少量上传体验，正式版本将使用 R2。

好友使用 UUID 访客标识，昵称不是身份凭据。同名不会覆盖点单。每个家宴保留独立昵称、选菜与备注。邀请关闭、过期、换令牌都由原型前端模拟；后续必须在服务端检查。复制邀请链接仅支持当前浏览器现存数据，不提供跨设备同步；没有真实隐私隔离与认证，不应存放敏感信息。

菜品照片按 4∶3 展示。上传其他比例的照片会依次弹出取景工具。拖动或用方向键移动照片，可通过滑杆、加减按钮或双指缩放。取消时跳过该张新增照片，重新裁切时取消则保留先前构图。透明图默认完整居中，保留透明留白。浏览器保存压缩底图与裁切后的图片，重新取景从底图开始。Markdown 支持基础加粗、分段与标题文本，非完整 Markdown 编辑器。

示例图片集中于 `public/demo`，原始地址与详情页保存在 `sources.json`。TheMealDB 明确允许开发测试使用 API key 1（https://www.themealdb.com/api.php），本项目仅用于本地原型展示；图片不是主人拍摄或上传的作品，正式上线前应移除并核验生产使用授权。`scripts/download-demo.mjs` 生成来源清单，不在运行时调用 API。


## 设计文档

见 `PRODUCT.md`、`DESIGN.md`、`AGENTS.md`。已检查指定 Skills；taste-front / Awesome DESIGN.md 未安装；本机 ui-ux-pro-max 只有 catalog 条目，无完整脚本或设计库，未声称启用该工作流。

## 坚刚楷书的网页加载

当前标题采用本机安装的「方正字迹-坚刚楷书 简繁」。通过 `scripts/prepare-jiangang.py` 生成 WOFF2 与 unicode-range 分包，按页面文字自动请求；不加载原始17MB TTF。生成资源被 Git 忽略，换机器后需使用自己的字体源重新生成，步骤见 `public/fonts/README.md`。转换不代表取得额外授权；当前未发布。
