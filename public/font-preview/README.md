# 字体方向试样

这是独立字体比较页，不修改 HomeTable 正式页面。
A：本机 LXGW WenKai Regular；B：本机 Kaiti SC；C：随页提供的 Ma Shan Zheng；D：本机 Yuanti SC + Georgia 英文。
A/B/D 在其他设备可能没有安装，请以 artifacts 中已核验真实字体的截图为准；确定方向后再配置合适的本地 WebFont。
Ma Shan Zheng 来源：https://github.com/google/fonts/tree/main/ofl/mashanzheng ，SIL OFL 1.1，授权见 OFL-MaShanZheng.txt。
霞鹜文楷来源：https://github.com/lxgw/LxgwWenKai ，授权说明见 OFL-WenKai.txt；本试样使用系统已安装字体，未分发完整字体。

## 港式标题第二轮

`hong-kong.html`：A 自由香港楷書4700字（CC-BY 4.0，来源 https://freehkfonts.opensource.hk/download/ ，署名与鸣谢见 NOTICE-FreeHKKai.txt）；B 系统 BiauKaiHK；C 系统 Xingkai SC Bold；D 马善政楷书。
四组实际渲染字形已通过 Chromium CSS.getPlatformFontsForNode 确认，没有把缺字回退效果冒充字体本身。B/C 为本机效果，不分发系统字体。`freehkkai.woff2` 由官方TTF压缩，不改变字形。
正式界面暂采用上一轮用户偏好的马善政字体（public/fonts），等待下一次选择。
