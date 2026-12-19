# 在 VPS 上部署 HomeTable

适合一台 Linux VPS、一个厨房、一个容器。准备好 Docker Engine、Compose v2 和一个指向 VPS 的域名。本文示例使用 `kitchen.example.com`，请全部替换。先确定长期使用的域名，再注册通行密钥。原有 [Cloudflare 部署](../README.md) 可以独立运行。

## Docker Hub 快速部署（已有 Nginx Proxy Manager）

下载 [compose.hub.yml](../compose.hub.yml)，无需构建。确保 Nginx Proxy Manager 已加入名为 `npm` 的 Docker 网络。HomeTable 只接入该网络，不发布宿主机端口。仅允许可信容器加入这个网络。

在 Compose 文件所在目录准备 `./data`，服务以 UID 1000 运行。已有旧版 kitchen 命名卷时，先停服并备份，将卷中所有内容复制到空的 `./data` 并确认文件属主为 1000:1000，保留旧卷直到核验完成。更改挂载不会自动迁移数据。

```sh
docker network inspect npm
mkdir -p ./data
sudo chown 1000:1000 ./data
sudo chmod 700 ./data
```

在管理面板的环境变量中填写 `APP_ORIGIN` 和 `ADMIN_PASSWORD`，也可在同目录新建 `.env` 并设为仅自己可读。前者形如 `https://kitchen.example.com`，后者请用密码管理器生成至少 24 位随机字母数字。若只使用一个 YAML 文件，直接用实际值替换两个字段的完整表达式。不要将填有密码的文件提交到 Git。

```sh
docker compose -f compose.hub.yml up -d --pull always
docker compose -f compose.hub.yml ps
```

在 Nginx Proxy Manager 添加 Proxy Host，域名填正式域名，Scheme 选 `http`，Forward Hostname / IP 填 `hometable`，Forward Port 填 `8787`。申请或选择 SSL 证书，启用 Force SSL，关闭缓存。确保代理传递原始 Host、HTTPS 协议和真实来源 IP，上传限制至少 8 MB。按第 3 节认领厨房，清空 ADMIN_PASSWORD 后重新运行 up 命令。[第 4 节](#backup)使用此模板演示备份与更新。

## 1. 使用宿主机目录和环境文件部署

在 VPS 上创建专用目录。将同一版本的 [docker-compose.yml](../docker-compose.yml) 和 [.env.docker.example](../.env.docker.example) 放进去。使用预构建镜像无需安装 Node 或下载源代码。

```sh
mkdir -p data
sudo chown 1000:1000 data
sudo chmod 700 data
cp .env.docker.example .env.docker
chmod 600 .env.docker
```

首次部署编辑 `.env.docker`，不要覆盖已有的配置文件。

- `APP_ORIGIN=https://kitchen.example.com` 必须与浏览器地址一致，不带路径和末尾斜线。使用非标准端口时包含端口。
- `ADMIN_PASSWORD` 使用密码管理器随机生成至少 24 位字母数字，单独保管。程序最低要求 8 位。不设置就无法凭密码认领新厨房。
- `PORT=8787` 是宿主机回环地址的监听端口。Compose 固定容器端口 8787，并开启 `TRUST_PROXY=1`。
- `HOMETABLE_IMAGE=ghcr.io/frayscc/hometable:latest` 可替换为自己发布的镜像或固定版本。

```sh
docker compose --env-file .env.docker pull
docker compose --env-file .env.docker up -d --no-build
docker compose --env-file .env.docker ps
curl -f http://127.0.0.1:8787/healthz
```

健康检查返回 ok。首次启动按文件名顺序在事务中执行 migrations 下的 SQL，后续只执行未记录的迁移。若出现权限错误，检查挂载目录和 UID 1000 的写权限。容器数据在 `./data/hometable.db` 与 `./data/photos/`，请使用本地磁盘，不要让多个容器同时写入。不要用 Web 服务器直接暴露数据目录。

若 GHCR 需要登录，请让包所有者检查可见性，或使用具有读取权限的账号执行 `docker login ghcr.io`。国内 VPS 无法拉取时，可在能访问 GHCR 的电脑上执行以下命令，arm64 主机请将 amd64 换成 arm64。

```sh
docker pull --platform linux/amd64 ghcr.io/frayscc/hometable:latest
docker save --platform linux/amd64 ghcr.io/frayscc/hometable:latest -o hometable.tar
```

将 tar 安全传至 VPS，执行 `docker load -i hometable.tar`，再运行上述 up 命令并加上 `--pull never`。也可在完整仓库中设置独立的本地镜像名并运行 `docker compose --env-file .env.docker up -d --build`。

## 2. 在宿主机配置 HTTPS

只对外开放网站的 80 和 443 端口，保留自己的管理通道。禁止公网直连容器，限制其他容器访问其网络。示例假定代理直接面对访客，覆盖客户端提交的转发头。只信任代理提供的地址，服务按最右侧 X-Forwarded-For 限流，缺失时取 X-Real-IP 或套接字地址。若前置其他代理，先在入口配置可信来源。不要缓存 API 或私有图片。

### Nginx

先为域名签发证书，替换路径。检查配置并重载 Nginx。

```nginx
server {
    listen 80;
    server_name kitchen.example.com;
    return 308 https://kitchen.example.com$request_uri;
}
server {
    listen 443 ssl;
    server_name kitchen.example.com;
    ssl_certificate /etc/letsencrypt/live/kitchen.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/kitchen.example.com/privkey.pem;
    client_max_body_size 8m;
    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_set_header Host $http_host;
        proxy_set_header X-Forwarded-Host $http_host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

### Caddy

在 Caddyfile 中加入以下站点，重载后检查证书。详见 [Caddy 反向代理文档](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)。

```caddy
kitchen.example.com {
    reverse_proxy 127.0.0.1:8787 {
        header_up Host {http.request.hostport}
        header_up X-Forwarded-Host {http.request.hostport}
        header_up X-Forwarded-Proto https
        header_up X-Forwarded-For {remote_host}
        header_up X-Real-IP {remote_host}
    }
}
```

直接用 HTTP 打开 8787 会被拒绝。若 HTTPS 返回 403，请核对 Host、转发协议、浏览器 Origin 和 APP_ORIGIN。不要在代理中改写 Origin。仅在开发电脑本机调试时可用 Node 24 执行 `npm ci && npm run build && npm run build:server`，清除 APP_ORIGIN 和 TRUST_PROXY，设置临时 ADMIN_PASSWORD 后运行 `LOCAL_DEV=1 DATA_DIR=.local/dev npm start`，访问 http://localhost:8787。

## 3. 认领与迁移

1. 访问正式 HTTPS 地址的 `/settings`，用初始化密码认领并设置独立登录密码。认领后初始化密码自动失效。清空配置中的 ADMIN_PASSWORD，重新执行 up 命令重建容器，确认仍可登录。
2. 新厨房可直接设置资料。迁移时先暂停旧站写入，在 Cloudflare 旧站「厨房设置 → 导出备份」，加密保存 JSON。若沿用域名，先导出，再切换 DNS 或自定义域名路由，确保 HTTPS 可用。保留旧 Worker、D1、R2 和回退配置。
3. 在新站认领后、首次保存资料或头像前，进入「厨房设置 → 导入备份」。只导入自己可信的文件。已有内容时覆盖会替换厨房数据，请先单独备份。核对菜谱、原图、头像、家宴和已提交点单，检查匿名菜单与邀请访问，**导入会轮换所有家宴令牌**。即使沿用域名，也要向客人重发进行中的邀请链接和二维码。
4. JSON 不迁移密码、通行密钥、会话或访客草稿。即使沿用域名也要为新库重新绑定通行密钥。在第二个浏览器验证登录并添加备用密钥，再考虑关闭密码登录。以后换域名前先启用密码并验证，换域名后重新绑定。切回旧站前先保留新站增量数据，两端不会自动同步。

<a id="backup"></a>

## 4. 备份、升级与发布

以下命令适用于 Docker Hub 模板。使用 GHCR 模板时，将 `-f compose.hub.yml` 换成 `--env-file .env.docker`。

### 自动备份和恢复演练

自动备份默认关闭。需要时在 Compose 环境变量中设置 `BACKUP_INTERVAL_HOURS=24`、`BACKUP_KEEP=7`，重新执行 up 命令。间隔支持 1 至 8760 个整小时，保留 1 至 365 份。服务启动时检查是否到期，以后每 10 分钟检查一次。没有历史快照时先创建一份。手动创建和自动创建共用保留数量。

```sh
docker compose -f compose.hub.yml exec -T hometable node scripts/backup.mjs create
docker compose -f compose.hub.yml exec -T hometable node scripts/backup.mjs status
docker compose -f compose.hub.yml exec -T hometable node scripts/backup.mjs verify
```

`status` 显示数据盘可用字节、周期、保留数量和快照名。默认验证最新快照，指定历史版本时在 `verify` 后追加完整快照名。在线备份使用 SQLite 快照，复制照片并校验文件摘要、数据库结构、外键及照片引用，通过后才轮换旧快照。失败时查看容器日志，保留上一次完整备份。意外断电产生的 `.partial-` 目录不可用于恢复。

默认保存在 `./data/backups/`。每份快照包含完整数据库、照片、凭据及会话，**请另存一份加密的异地副本**。建议为数据和所有保留快照再多留一份完整备份的空间。创建前会检查目标盘容量，按数据库及照片大小估算另预留 64 MiB。若使用独立磁盘，将它挂载至可由 UID 1000 写入的 `/backups`，并在服务的 environment 中加入 `BACKUP_DIR: /backups`。以下示例按默认路径编写。

恢复前先用 verify 验证目标快照。将以下命令中的快照名替换为 status 列出的实际名称。使用空目录演练，并保持生产目录不变。

```sh
snapshot=hometable-请替换为实际快照名
docker compose -f compose.hub.yml exec -T hometable node scripts/backup.mjs verify "$snapshot" &&
sudo mkdir ./data-restore &&
sudo cp -a "./data/backups/$snapshot/hometable.db" "./data/backups/$snapshot/photos" ./data-restore/ &&
sudo chown 1000:1000 ./data-restore &&
sudo chmod 700 ./data-restore
```

确认新目录包含数据库、照片且属主正确后，确需切换时停服，把 `./data` 改名为 `./data-before-日期时间` 留存，再将 `./data-restore` 改名为 `./data`。使用匹配快照的镜像启动，检查登录、照片和家宴。不要混合新旧数据库的 WAL 文件。发生故障时回到停服前留存的整个目录和原版本镜像。恢复历史快照也会恢复当时的认证状态，请重新核对登录设备。新建的恢复目录与改名的生产目录都需远离 Git 和公开站点目录。

### 升级

先记下旧镜像的摘要或固定版本，确保有回退路径。先拉取新镜像，确认成功后再停服。保留一份停服时的数据目录备份。压缩包不重复包含本机自动快照。若任何命令失败，先检查报错并在必要时用原容器 `docker compose -f compose.hub.yml start` 恢复服务。

```sh
docker compose -f compose.hub.yml pull &&
docker compose -f compose.hub.yml stop &&
sudo tar --exclude=data/backups -czf "kitchen-$(date +%Y%m%d-%H%M%S).tar.gz" data &&
docker compose -f compose.hub.yml up -d --no-build --pull never --wait
```

停服时的压缩包可解压到新的空目录，检查属主后按上文切换。不要直接用旧程序打开升级过的库。

### 镜像发布

[工作流](../.github/workflows/docker.yml) 在主分支的拉取请求、main 推送、v 开头标签或手动触发时检查构建、代码规范、浏览器、Workers、Node 和 Docker 镜像，并在临时外部网络中用 Compose 验证目录挂载和重建。拉取请求只做检查。其余触发方式通过后向 GHCR 推送 linux/amd64 和 linux/arm64。默认分支更新 latest，版本标签保留原名，每次另有 sha-完整提交号。使用仓库内置 GITHUB_TOKEN，需要 Packages 写权限。首次发布后检查 Packages 的可见性。Fork 用户需启用 Actions，并替换 HOMETABLE_IMAGE 中的仓库名。发布不会自动更新 VPS。参考 [GitHub 镜像发布](https://docs.github.com/en/actions/tutorials/publish-packages/publish-docker-images) 和 [Docker 多平台构建](https://docs.docker.com/build/ci/github-actions/multi-platform/)。

本机回归使用 Node 24、OpenSSL、Playwright Chromium 运行 `npm run test:node`，再用 Docker 运行 `npm run test:docker`。测试使用独立临时数据，不连接线上厨房。


### 发布到 Docker Hub

在 GitHub 仓库 Settings → Secrets and variables → Actions 下，将具有目标仓库写权限的 Docker Hub 访问令牌保存为 Secret `DOCKERHUB_TOKEN`。用户名默认取 GitHub 仓库所有者，若不同则添加 Variable `DOCKERHUB_USERNAME`。确保该账号下的 hometable 仓库允许写入，并根据需要设置拉取权限。无需把发布令牌填到 VPS。

推送 main、推送 v 开头标签，或在 Actions → Docker → Run workflow 手动触发。工作流先发布 GHCR，再将两个架构的镜像发布到 Docker Hub，标签规则相同。没有令牌的仓库自动跳过 Docker Hub。详见 [Docker 多仓库发布指南](https://docs.docker.com/build/ci/github-actions/push-multi-registries/)。
