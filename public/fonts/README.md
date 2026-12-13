# HomeTable 本地字体

`jiangang/` 为从本机已安装的「方正字迹-坚刚楷书 简繁」生成的私有 WOFF2 分包。原始 TTF 不复制到项目，不在运行时传给浏览器。生成目录已加入 .gitignore，不随源码提交。

生成步骤（仅在持有对应字体和所需授权的环境使用）：

```sh
python3 -m venv .venv-fonts
.venv-fonts/bin/pip install -r scripts/requirements-fonts.txt
.venv-fonts/bin/python scripts/prepare-jiangang.py
```

默认源文件为 `~/Library/Fonts/FZZJ-JGKSJF.TTF`，也可传 `--source /path/to/font.ttf`。

- `font.css`：互不重叠的 unicode-range；font-display: swap；文件名包含内容哈希。
- `common-*.woff2`：常用界面标题、默认昵称和示例菜名字符。
- `part-*.woff2`：剩余字形按256个一组，完整保留源字体字符覆盖范围；只加载当前文字涉及的组。
- `manifest.json`：源文件哈希、大小、分包字符、大小与覆盖范围，用于验证及测量。

每个分包包含多个字形，因此会附带部分本页没用到的字，不是逐字下载。用户新输入的标题由浏览器自动匹配分包，无需重新生成；源字体未收录的字使用系统后备。移动端同样按需加载，浏览器缓存复用已下载包。未配置长效HTTP缓存头；生产接入时可对含哈希的WOFF2设置 immutable 缓存。

当前只在本地原型中使用。文件转换与分包本身不改变方正字体的授权范围；发布网页前以实际取得的网页嵌入授权为准。

`ma-shan-zheng.woff2` 为之前字体对比页使用的开源字体，见对应 OFL 文件；正式页面现使用坚刚楷书。
