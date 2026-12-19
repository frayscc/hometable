# 升级与发布

## 使用已有厨房

1. 先在设置导出备份，记录当前 Worker 版本，另行备份 D1 和私有 R2。确认生产域名、数据库 ID、照片桶与旧版一致。原项目继续使用 `wrangler.production.jsonc`。独立用户仅使用自己的 `wrangler.jsonc`。本机用 `wrangler.local.jsonc`，禁止拿本机配置发布。
2. 升级前请先确认 D1 迁移历史：
   - 本次新增 `0004_order_revision.sql`（独立订单版本）、`0005_credentials.sql`（记录凭据域名、设备和恢复码）及 `0006_restore.sql`（覆盖导入前的还原点）。**必须在分配流量之前完成全部迁移**。Docker 单实例启动时自动按序执行。Cloudflare 候选版本上传不会自动迁移 D1。
   - 独立仓库使用 `npm run deploy` 或 `npx wrangler d1 migrations apply DB --remote --config wrangler.jsonc` 应用增量迁移；原项目在生产部署前请对生产库执行 `npx wrangler d1 migrations apply DB --remote --config wrangler.production.jsonc`。
   - 若旧库已应用 `0002`，增量升级后保留原有 Passkey 和有效会话。旧凭据在原域名首次成功验证后记录归属。在原域名确认能正常登录，再调整登录策略。升级过程保留邀请链接，JSON 导入会轮换链接。
3. 旧版仅应用 `0001` 时，先核对迁移历史并备份，再按顺序应用 `0002` 至 `0006`。`0002` 会注销旧密码会话，之后按 README 认领。若表已存在但没有迁移历史，请先对照结构确认数据库来源，避免重放建表和清理会话语句。
4. 在独立分支验证代码，经管理员确认后才合并主分支。原项目的 Cloudflare Builds 保持构建命令 `npm run build:production` 和部署命令 `npm run cf:upload`。管理员在部署 → 版本历史选择对应提交，确认绑定后再分配流量。候选命令不会执行路由或数据库迁移。
5. 用无痕窗口验证首页，用已有密钥登录设置，打开一条原有邀请和历史照片。关闭一条测试邀请后确认旧媒体地址不可访问。验证后再按需点「优化旧照片」，每批处理最多 10 个不同的旧媒体地址，可重复执行。新图会增加 R2 用量。全过程保留旧 URL、裁剪源与取景参数，失败不覆盖已保存快照。中断可能留下未引用对象，可在超过七天后用原有闲置照片工具检查。
6. 出现异常时从版本历史切回原版本。回滚 Worker 不回滚 D1 或 R2。旧版保存可能丢弃新字段，回滚期间避免编辑，保留备份和全部图片。

## 只重建原项目的 Worker

如果只想更新版本，可直接在原 Worker 的版本历史中发布候选版本。删除再建会产生停机时间。确需重建时，先完成上述备份，记下旧绑定和构建设置，仅删除 Worker，保留 D1、R2 和原域名的管理权。

在同一账户创建同名 Worker，连接原 GitHub 仓库的 main 分支。核对 `wrangler.production.jsonc` 中的名称、数据库 ID、私有桶名和正式域名。构建命令使用 `npm run build:production`。首次手动部署使用 `npx wrangler deploy --config wrangler.production.jsonc`，此命令会直接发布并配置域名。完成后立即将后续部署命令改回 `npm run cf:upload`。如果同名域名绑定仍在，先检查归属，避免覆盖其他服务。

确认 DB、PHOTOS 和 APP_ORIGIN 均与原配置一致，使用原域名打开设置并用已有密钥登录。若意外出现初始化页面，先检查数据库绑定，不要重新认领。

## 独立仓库后续发布

首次部署成功后，针对自己的主分支设置构建命令 `npm run build` 和部署命令 `npx wrangler versions upload --config wrangler.jsonc --keep-vars`。关闭不需要的预览分支。普通推送生成候选版本，手动确认后上线。不要使用原项目专属的 `cf:upload`。更新上游时保留自己仓库的资源 ID、桶名、域名变量和绑定。参见 [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/)。

若有新数据库迁移，先核对 Wrangler 账户和目标库，按 README 的 list 和 apply 步骤执行已审查的增量，确认 [D1 迁移历史](https://developers.cloudflare.com/d1/reference/migrations/)。初始部署命令会发布活动版本，候选工作流不要继续使用它。

## 换域名与身份迁移

WebAuthn 使用已校验的 HTTPS 站点完整主机名作为 RP ID，完整 origin 用于校验，Cookie 限当前主机。旧域名的密钥无法在不同 RP ID 上直接登录。

- 如果开启了密码登录，可直接先用旧域名或在切换 `APP_ORIGIN` 后于新域名 `/settings` 使用厨房登录密码验证身份，再重新绑定新域名下的主/备通行密钥（建议换域名前保留密码登录，待新域名绑定密钥确认无误后再按需开启「仅允许通行密钥登录」）。
- 如果已提前生成一次性恢复码，可以在新域名设置新密码。此操作会开启密码登录并注销旧会话。请登录、绑定新域名的通行密钥、移除旧密钥并重新生成恢复码。
- 简单路径是保留旧站与备份，在新域名使用独立的空数据库和空桶，先完成初始化认领，再于首次保存资料前导入厨房备份（或在新厨房确认覆盖导入）。导入后重新分享所有进行中家宴的链接。这条路径不迁移原有登录凭据。
- 仅在无法用密码、备用通行密钥或恢复码登录，又必须沿用原库与家宴记录时，先备份整库和对象，在克隆库演练。停写并停用旧域名入口，切换 `APP_ORIGIN`。由拥有 D1 写权限的管理员在维护窗口撤销原有 `sessions`、`ceremonies`、`passkeys`、`recovery_codes` 和 `owner_auth`，确认没有有效的旧 `bootstrap` 后，重新通过 `ADMIN_PASSWORD` 或本机新生成的一次性 SQL 认领。该操作会使所有旧设备失效，仅在决定迁移或丢失全部密钥时执行。验证后更新分享域名。切换浏览器站点后原访客 Cookie 不会自动迁移。
- 日常升级不涉及上述撤销操作。保存独立的备用通行密钥，优先用备用密钥恢复登录。
