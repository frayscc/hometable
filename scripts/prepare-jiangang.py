#!/usr/bin/env python3
"""Generate private, glyph-sharded WOFF2 assets from a user-owned local TTF.

Requires fonttools[woff]. No source TTF is copied into the project.
Only run with a font whose applicable license permits the intended use.
"""
import argparse
import re
import hashlib
import io
import json
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser()
parser.add_argument('--source', type=Path, required=True)
parser.add_argument('--chunk-size', type=int, default=256)
parser.add_argument('--open-font', action='store_true')
parser.add_argument('--licensed-web-embedding', action='store_true')
args = parser.parse_args()
if args.open_font:
    if args.source.resolve() != (ROOT / 'public/fonts/ma-shan-zheng.woff2').resolve():
        parser.error('only the bundled OFL font may be used for the public build')
elif not args.licensed_web_embedding:
    parser.error('confirm your web embedding and subsetting rights first')
if args.chunk_size < 64:
    parser.error('chunk size must be at least 64')
source = args.source.read_bytes()
font = TTFont(io.BytesIO(source))
cmap = font.getBestCmap()
all_chars = set(cmap)
# Keep current application titles together alongside common culinary and everyday
# characters so typical dish names render from `common` without extra shard fetches;
# rare characters are still covered by the remaining disjoint Unicode shards.
common = '''这是谁的厨房菜品分类自由的小标签关于原型今天做了什么菜？留住刚出锅的样子准备食材我的做法删除这篇料理手记调整封面取景还没有保存怎么称呼你日子有滋味，餐桌有温度。最近做了这些下一次相聚朋友想吃我的厨房菜谱家宴设置周六来里饭阿禾小林可杰陈只满安老冬至起包饺秋天最后顿晚好久不见准备邀请函修改回到留个上今夜热汤点啦等你确认证实结束暂时找封已经时间这道还没有故事开慢生活心得在慢清单从库再加一份称呼全部收藏荤素海鲜品主食凉甜饮'''
# The gallery uses brush lettering for recipe names too.
seed = (ROOT / 'src/data/seed.ts').read_text()
common += '家常菜单主人入口公开上传头像番茄炒蛋红烧肉清蒸鱼白切鸡豆腐小炒肉开启回到厨房添加备用通行密钥'
common += '密码初始验证设置登录允许仅启用更改保存绑定退出安全确认提示'
# Common culinary verbs, ingredients, seasonings, dish styles, tableware, and everyday title Hanzi.
common += (
    '煲焖炖焗蒸煮煎炸烤炒拌卤腌熏酱醋烩灼焯汆烫炝煸爆烧扒溜煨涮蘸泡酿醉糟腊'
    '切剁撕剥削刮擦洗净浸泡发勾芡收汁翻熬烘烙揉搓擀醒发发酵冷藏冰镇解冻'
    '摆盘装盛浇淋撒点缀搭配调味提鲜去腥解腻入味火候慢大火中小旺余温'
    '糖盐姜蒜葱椒辣麻花八角桂皮叶茴香孜然咖喱豆瓣蚝油生抽老抽料酒黄米陈'
    '冰红蜂蜜芝麻菜籽猪牛黄奶酪芝士芥末腐乳味精鸡精淀粉面粉酵母高骨清浓'
    '白黑米海鲜沙茶柱侯南乳桂花浆椰炼淡奶油'
    '肉骨排肋腩蹄爪翅腿胸肝肚肠血筋皮尾猪牛羊鸡鸭鹅鸽兔驴'
    '鱼虾蟹贝螺鳝鳗鱿鲍参蚬蛤蛏鲢鲫鲤草青鲈桂鳕鲑鲷带鲳'
    '基围对河闸梭甲田蛙蛋咸皮鹌鹑火腿培根腊肠香肠午餐'
    '菜蔬青白娃包甘蓝生油麦菠芹韭香芫薹洋大竹春冬芦莴藕莲山药'
    '土豆薯紫地芋萝卜胡瓜南西苦丝黄佛哈密毛蚕豌四季扁豇角绿黑'
    '豆干腐竹张茄柿尖秋葵玉米百菱荸西蓝松花芥空心茼蒿苋'
    '木耳菇平金针杏鲍茶树猴口滑牛肝茸露羊荪银菌笋冬春芦'
    '苹梨桃李杏梅杨樱草蓝桑葡提柚橙橘柑柠芒菠凤蕉榴莲山火龙猕猴'
    '荔桂圆枣核腰开心栗枸杞玫瑰菊茉莉'
    '汤粥饭粉糕饼饺馄饨包馒花卷条锅贴小笼麦粽圆宵月年肠河拉刀削'
    '乌冬意通吐司蛋糕曲奇派挞布丁慕斯提拉米苏冰淇酸奶豆浆'
    '茶绿乌龙普洱抹茶咖啡可可奶茶果汁汽水啤酒红酒葡萄清酒梅酒'
    '鲜香甜酸苦辣咸麻脆嫩滑酥软糯烂浓淡清爽醇厚重烫热温凉冻干湿焦糊'
    '生熟半新现手自招拿秘家风特传经原蒜蓉白灼干煸干锅水煮酸汤麻辣'
    '椒盐糖醋鱼香宫保麻婆东坡佛跳墙狮头梅扣粉盐焗豉油铁板砂瓦罐炭烟'
    '川粤湘鲁苏浙闽徽京沪本帮东北西北云南贵州新疆台湾港式日式韩式泰式法式意式'
    '碗盘碟筷勺锅铲刀砧灶炉笼箱微破食谱宴席聚会招待宾客朋父爸妈爷奶外公婆'
    '孩宝邻同大家节春除夕清端中秋国圣诞元纪周早午晚夜宵下开胃前主配羹点饮酒零'
    '一二三四五六七八九十百千万半双两每各多几少大小长短高低粗细厚薄深浅冷暖'
    '快慢早晚前后左右上下里外中旁间对向从到在有没无非是了着过的地和与及跟或但'
    '而却因为所以如果只要就都也还又再更最很太真好棒美绝佳爱喜乐欢笑心意情道色'
    '形境春夏秋冬年月日时分秒刻顿餐桌席位杯壶盅盏瓶罐袋盒份颗粒块条只个串斤克'
    '毫升撮适量少许若干约你我他她它们谁什么哪怎么为什么多少几个一起大家欢迎光临'
    '手记故事日记生活日常烟火人间温柔陪伴记得想念期待幸福满足快乐温暖治愈'
    '烹饪美食记录秘籍私房馆居家精选推荐本周今日明天昨夜晨光午后傍晚星期礼拜'
    '小酌微醺浅尝细品慢煮轻食减脂健康营养素斋解馋伴手礼团圆立夏霜降雪晴雨风竹'
)
common += ''.join(re.findall(r"^  \['([^']+)'", seed, re.M))
base = {ord(c) for c in common} | set(range(0x20, 0x7F)) | {0x3001,0x3002,0xFF0C,0xFF1A,0xFF01,0x2014,0x2018,0x2019,0x201C,0x201D,0x2026}
base &= all_chars
remaining = sorted(all_chars - base)
chunks = [('common', sorted(base))] + [
    (f'part-{i // args.chunk_size:02d}', remaining[i:i + args.chunk_size])
    for i in range(0, len(remaining), args.chunk_size)
]
out = ROOT / ('public/fonts/open' if args.open_font else '.local/licensed-font')
out.mkdir(parents=True, exist_ok=True)
faces = []
manifest = {'family': 'HomeTable Jiangang', 'sourceBytes': len(source),
            'sourceSha256': hashlib.sha256(source).hexdigest(),
            'mappedCharacters': len(all_chars), 'chunkSize': args.chunk_size, 'shards': []}
font.flavor = None
buf = io.BytesIO()
font.save(buf)
unpacked = buf.getvalue()
for name, chars in chunks:
    part = TTFont(io.BytesIO(unpacked))
    options = subset.Options()
    options.flavor = 'woff2'
    options.recalc_timestamp = False
    options.canonical_order = True
    sub = subset.Subsetter(options=options)
    sub.populate(unicodes=chars)
    sub.subset(part)
    part.flavor = 'woff2'
    data = io.BytesIO()
    part.save(data)
    raw = data.getvalue()
    digest = hashlib.sha256(raw).hexdigest()[:10]
    filename = f'{name}-{digest}.woff2'
    (out / filename).write_bytes(raw)
    intervals = []
    start = end = chars[0]
    for char in chars[1:]:
        if char == end + 1:
            end = char
        else:
            intervals.append(f'U+{start:X}' if start == end else f'U+{start:X}-{end:X}')
            start = end = char
    intervals.append(f'U+{start:X}' if start == end else f'U+{start:X}-{end:X}')
    ranges = ','.join(intervals)
    faces.append(f"@font-face{{font-family:'HomeTable Jiangang';font-style:normal;font-weight:400;font-display:swap;src:url('./{filename}') format('woff2');unicode-range:{ranges}}}")
    manifest['shards'].append({'file':filename,'bytes':len(raw),'characters':len(chars),'unicodes':chars})
manifest['totalWoff2Bytes'] = sum(s['bytes'] for s in manifest['shards'])
css = '\n'.join(faces) + '\n'
(out / 'font.css').write_text(css)
(out / 'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
# Remove only obsolete generated shards, never the user's source font.
keep = {s['file'] for s in manifest['shards']}
for stale in out.glob('*.woff2'):
    if stale.name not in keep:
        stale.unlink()
print(json.dumps({'sourceBytes':len(source),'characters':len(all_chars),
                 'shards':len(chunks),'totalWoff2Bytes':manifest['totalWoff2Bytes'],
                 'commonBytes':manifest['shards'][0]['bytes'],'cssBytes':len(css.encode())},indent=2))
