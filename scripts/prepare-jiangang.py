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
# Keep current application titles together; new/user-entered text is covered by
# the remaining disjoint Unicode shards rather than requiring a new build.
common = '''这是谁的厨房菜品分类自由的小标签关于原型今天做了什么菜？留住刚出锅的样子准备食材我的做法删除这篇料理手记调整封面取景还没有保存怎么称呼你日子有滋味，餐桌有温度。最近做了这些下一次相聚朋友想吃我的厨房菜谱家宴设置周六来里饭阿禾小林可杰陈只满安老冬至起包饺秋天最后顿晚好久不见准备邀请函修改回到留个上今夜热汤点啦等你确认证实结束暂时找封已经时间这道还没有故事开慢生活心得在慢清单从库再加一份称呼全部收藏荤素海鲜品主食凉甜饮''' 
# The gallery uses brush lettering for recipe names too.
seed = (ROOT / 'src/data/seed.ts').read_text()
common += '家常菜单主人入口公开上传头像番茄炒蛋红烧肉清蒸鱼白切鸡豆腐小炒肉开启回到厨房添加备用通行密钥'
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
