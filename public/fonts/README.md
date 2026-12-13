# 标题字体

默认使用马善政毛笔楷书，附 [SIL OFL 1.1](OFL-MaShanZheng.txt)。仓库保存了来源 WOFF2 和可复现的 `open/` 分包。生产输出仅发布分包、CSS 与许可。CSS 中的 HomeTable Jiangang 是兼容原样式的字体族别名，不能据此判断实际字体。中文标题按 unicode-range 加载，font-display 为 swap。系统楷体、苹方和无衬线为后备。系统字体仍用于正文。

## 使用自己的网页字体

先向字体权利方确认目标域名、使用范围、网页嵌入、格式转换及分包许可。个人安装、私有存储、转换或分包都不会自动授予这些权利。浏览器必须能下载已启用的分包，使用私有构建源不意味着上线的字体不可下载。

在私有构建机上将获授权的 TTF 或 OTF 保存在仓库外。可由部署者自己的机密管理工具临时挂载此文件。不要将文件、签名下载链接或访问密钥提交到 Git。以下命令在项目根目录运行。

```sh
python3 -m venv .venv-fonts
.venv-fonts/bin/pip install -r scripts/requirements-fonts.txt
.venv-fonts/bin/python scripts/prepare-jiangang.py --source "/private/path/your-font.ttf" --licensed-web-embedding --chunk-size 128
HOMETABLE_WEBFONT=licensed npm run build
```

脚本生成 `.local/licensed-font/`，不复制原始字体。自定义构建需同时具备私有生成目录和显式开关，缺少文件时构建失败。清除开关再构建即恢复开源版。Cloudflare 托管构建没有本机文件，不会自动同步本机字库。若采用私有构建机，请在那里生成分包并上传候选版本，或在可信的私有流水线中先安全挂载字体再执行上述步骤。确认许可要求的版权声明也已包含在输出中。

检查 `.local/site/fonts/title.css` 和带内容哈希的 WOFF2 请求。在各设备检查标题、罕见菜名、标点与缺字回退。字体文件一致时仍可能有操作系统抗锯齿差异。不要用生产商业文件做公开 CI 样本。

## 重建默认分包

安装上面的 Python 依赖，使用随仓库提供的源文件执行以下命令。仅开源目录可进入 Git。

```sh
.venv-fonts/bin/python scripts/prepare-jiangang.py --source public/fonts/ma-shan-zheng.woff2 --open-font --chunk-size 128
npm run build
npm test
```
