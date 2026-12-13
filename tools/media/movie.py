"""Build the 117 s portrait side-fairing video. Run from the repository root."""
from functools import lru_cache
import math
from pathlib import Path
import subprocess as sp
import tempfile

from PIL import Image, ImageDraw, ImageFont, ImageOps

from movie_model import scene

fps = 24
ink = '#14191f'
red = '#e53523'
green = '#006f63'
muted = '#54616c'


@lru_cache(None)
def font(size, bold=True):
    family = 'Bold' if bold else 'Regular'
    return ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-' + family + '.ttc', size, index=0)


def text(d, xy, label, size, fill=ink, bold=True, width=817):
    while font(size, bold).getlength(label) > width:
        size -= 1
    d.text(xy, label, fill=fill, font=font(size, bold), anchor='lt')


def ease(t):
    t = max(0, min(t, 1))
    return t * t * (3 - 2 * t)


def chip(draw, pos, label, color=ink, size=24):
    x, y = pos
    w = math.ceil(font(size).getlength(label))
    draw.rounded_rectangle((x, y, x+w+32, y+size+24), 9, fill=color)
    text(draw, (x+16, y+11), label, size, 'white')


def heading(draw, step, total, title, cap):
    draw.rectangle((0, 0, 900, 84), ink)
    for j in range(3):
        x, y = 60-6*j, 24+13*j
        draw.polygon([(x, y), (x+36-7*j, y), (x+32-7*j, y+9), (x-4, y+9)], red)
    text(draw, (110, 28), 'PIT GUIDE   /   DAYTONA 675 R', 26, 'white')
    text(draw, (730, 27), f'{step:02}   /   {total:02}', 27, 'white')
    text(draw, (43, 116), title, 44)
    text(draw, (45, 184), cap, 28, green)


def marker(draw, xy, radius=25):
    x, y = map(round, xy[:2])
    for size, color in [(10, 'white'), (6, red)]:
        r = radius + (size-6)/2
        draw.ellipse((x-r, y-r, x+r, y+r), outline=color, width=size)


def arrow(draw, start, stop, color=red):
    x, y = stop
    a = math.atan2(y - start[1], x - start[0])
    def pt(dx, dy=0):
        return x - math.cos(a)*dx - math.sin(a)*dy, y - math.sin(a)*dx + math.cos(a)*dy
    for w, col in [(18, 'white'), (10, color)]:
        r = w/2
        draw.line((start, pt(20)), fill=col, width=w)
        draw.ellipse((start[0]-r, start[1]-r, start[0]+r, start[1]+r), fill=col)
        draw.polygon([pt(-w/2+4), pt(22+w/2, 8+w/2), pt(22+w/2, -8-w/2)], fill=col)


def side_action(t):
    a = ease((t-3.85)/2.75)
    b = ease((t-7.55)/2.45)
    c = ease((t-11.25)/2.35)
    pic, project = scene('side', a, b, c, width=900, height=590)
    d = ImageDraw.Draw(pic)
    def locate(x, y, z):
        dy = y - 270
        dz = z - 131
        tilt = .165*a
        return project([x-67*b, 270+dy*math.cos(tilt)-dz*math.sin(tilt),
                        131+dy*math.sin(tilt)+dz*math.cos(tilt)+82*c])
    if t < 3.7:
        marker(d, locate(852, 453, 129))
        chip(d, (27, 24), '01   /   上下を支える')
        line1 = '下側のスタッドを見つける'
        line2 = '赤い輪は裏側の位置の目安。ねじはない。'
    elif t < 7.3:
        chip(d, (27, 24), '02   /   下側を車体の外へ')
        marker(d, locate(852, 453, 129))
        line1 = 'ゴム受けからスタッドを抜く'
        line2 = '上端は支えたまま。下側だけを手前に引く。'
    elif t < 11:
        chip(d, (27, 24), '03   /   シート方向へ')
        marker(d, locate(856, 254, 140), 23)
        marker(d, locate(1098, 281, 121), 23)
        arrow(d, (520-54*b, 234), (365-54*b, 234))
        line1 = '上下を一緒に車体後方へずらす'
        line2 = '上端のフックが前後とも溝から抜けたら止める。'
    else:
        chip(d, (27, 24), '04   /   配線を確認')
        marker(d, locate(992, 334, 171), 30)
        line1 = '配線が張る前に止める'
        line2 = 'ウインカー裏の接続を外すまで離さない。'
    return pic, line1, line2


def frame(i, t, duration):
    im = Image.new('RGB', (900, 1200), 'white')
    d = ImageDraw.Draw(im)
    title, fig, cap, line1, line2, *_ = seq[i]
    heading(d, i+1, len(seq), title, cap)
    if fig == 'anim':
        pic, line1, line2 = side_action(t)
        im.paste(pic, (0, 249))
    else:
        src = Image.open('out/fig/' + fig + '.png').convert('RGB')
        src = ImageOps.contain(src, (854, 596), Image.Resampling.LANCZOS)
        im.paste(src, ((900-src.width)//2, 546-src.height//2))
    d.rectangle((42, 869, 858, 871), '#dce1e6')
    text(d, (44, 910), line1, 38)
    text(d, (44, 985), line2, 32, '#394450')
    if fig == 'anim':
        text(d, (44, 1060), '取り付け時は配線を戻し、フックを前に送ってから差し込む。', 23, green)
    else:
        text(d, (44, 1060), 'Triumph  整備書 16.19、16.26–29、17.12、17.29  /  取説 91–94', 22, muted, False)
    text(d, (44, 1120), '模式図。移動量は誇張。固定具・配線は整備書と実車で照合。', 23, muted, False)
    d.rectangle((0, 1186, 900, 1200), '#ced8df')
    d.rectangle((0, 1186, 900*(i+t/duration)/len(seq), 1200), red)
    return im


seq = [
    ('サイドとアンダーを外す', 'whole', '純正外装  /  VIN 末尾 564948 以降',
     'キーを抜き、冷えた車両を平地で安定させる', '固定具は左右別、位置別に保管。実車と違えば中断。'),
    ('乗車席を後ろへ抜く', 'seat', '左右のパッドの下  /  計2本',
     'シート後端をめくってねじを外す', 'シートを後方へずらして取り出す。'),
    ('電源を切り離す', 'battery', '保護眼鏡・手袋を着け、火気を避ける',
     'バンドを外し、黒の− → 赤の＋の順に外す', '端子の刻印を確認。リード線は別々に絶縁する。'),
    ('ハンドル下の内板', 'trim', '左右それぞれ 1本',
     'タンク寄りのねじを外す', '内板の下に隠れた3本はまだ外さない。'),
    ('後端を上げてから後ろへ', 'lift', '上げてから後ろへ  /  左右とも',
     '後端だけ少し持ち上げる', '後方へ引き、ライト裏の受けからツメを抜く。'),
    ('ラジエターの下の内板', 'low', '前輪の後ろ  /  右2個 ＋ 左2個',
     '下側の樹脂リベット計4個を抜いて内板を外す', '純正ねじ式は中心を軽く緩め、外筒ごと抜く。'),
    ('左右の上の内板', 'high', 'ラジエター横  /  左右各2個',
     '上側も左右で計4個を抜き、両側を外す', '下と合わせてリベット計8個を確認。'),
    ('上縁のねじを外す', 'three', 'グリップの下  /  左右各3本',
     '内板の下にあった3本を外す', '左右を分け、前・中央・後ろの順に保管。'),
    ('下端の連結を外す', 'both', '車体の底  /  左右共通の2本',
     '左右をつなぐ2本を下から外す', '上下のパネルは一緒に外す。裏ねじは残す。'),
    ('純正プロテクター', 'guard', '装着車のみ  /  左右各2本',
     '純正プロテクターなら2本を外して取り外す', '社外品やエンジンマウントを兼ねる場合は中断。'),
    ('右側の固定を外す', 'two', 'エンジンの上と下  /  右2本',
     'カウルを支えたまま、上下のねじ2本を外す', '裏のスタッドは差し込み。ねじはない。'),
    ('スタッドと上端のフック', 'anim', '取り外し  /  右側面    後方  ←    →  前方',
     '', '', 15),
    ('上端のフックを照合', 'hook', '車体後方はシート側',
     '前と後ろ、2個とも溝から抜けたか確認', '取り外しは車体後方へ。配線がまだ残る。'),
    ('右ウインカーを切り離す', 'indicator', '灯体から裏側の配線をたどる',
     '配線経路を撮影し、接続部を持って抜く', '灯体のねじは残す。右カウルを布の上に置く。'),
    ('左側の上下を外す', 'two', '図は右側  /  左も同じ要領で固定を外す',
     '左のねじ2本を外し、スタッドを抜いて後ろへ', '配線が張る前に止め、左カウルをしっかり支える。'),
    ('左だけのカプラー2個', 'reg', '左カウル裏  /  レギュレーター',
     '配線を撮影し、ロックを解除して2個抜く', '配線を引かない。ウインカーもまだつながっている。'),
    ('左ウインカーを切り離す', 'indicator', '図は右側  /  左でも灯体から配線をたどる',
     '左の接続部を外し、上下を一緒に取り出す', '灯体のねじは共締め。灯体を外さないなら残す。'),
    ('取り付けはサイトの復旧手順へ', 'hookin', '車体前方はライト側',
     '配線を接続し、フックを前に送りスタッドを戻す', '指定トルク、灯火、干渉、シート固定まで確認。'),
]


def encoder(width, height, rate, path):
    return sp.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt',
                    'rgb24', '-s', f'{width}x{height}', '-r', str(rate), '-i', '-',
                    '-c:v', 'libx264', '-threads', '3', '-preset', 'veryfast', '-crf',
                    '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(path)], stdin=sp.PIPE)


def build():
    with tempfile.TemporaryDirectory() as work:
        output = Path(work) / 'side-guide.mp4'
        enc = encoder(900, 1200, fps, output)
        for i, item in enumerate(seq):
            duration = item[5] if len(item) > 5 else 6
            first = frame(i, 0, duration)
            if i == 11:
                first.save('out/video-poster.webp', quality=92)
            for f in range(duration*fps):
                t = f/fps
                if i == 11 and f and t>=3.7:
                    im = frame(i, t, duration)
                else:
                    im = first
                    ImageDraw.Draw(im).rectangle((0, 1186, 900*(i+t/duration)/len(seq), 1200), red)
                enc.stdin.write(im.tobytes())
        enc.stdin.close()
        if enc.wait():
            raise RuntimeError("Side guide encoding failed")
        Path('out/side-guide.mp4').write_bytes(output.read_bytes())


if __name__ == '__main__':
    build()
