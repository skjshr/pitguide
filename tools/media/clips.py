"""Three 10.5 s close-ups. Each stays aligned to the existing 20 fps timeline."""
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import tempfile

from PIL import Image, ImageDraw
from movie import chip, heading, encoder, ease, text, ink, red, green, muted, marker, arrow, scene

INFO = {
    'tail': ('テール側面のツメ', '右パネル  /  上側パネルと固定ねじを外した後',
             [('後方へ', '車体後方へ滑らせる', '後端のツメをテールランプから抜く。'),
              ('少し上へ', 'パネルの後端を少し上げる', '中央のツメが下側パネルから外れたら止める。'),
              ('車体の外へ', '外側に開き、前のツメを外す', '左側ではシートロックのワイヤーも外す。')],
             '取り付けは前のツメを合わせ、中央を載せて前へ。', '16.21–23'),
    'nose': ('フロントカウル', '左右サイドとスクリーンを外し、配線と固定ねじを解放',
             [('2人で支える', 'ライトはカウルに残す', '左右から支えて、配線が自由か確認。'),
              ('前方へ', 'ライトごと前輪の方向へ移動', '左右の動きを合わせ、車体からまっすぐ離す。'),
              ('抜けたら止める', '位置決め突起4本が抜けたことを確認', '配線が残っていたら引っ張らない。')],
             '取り付けはミラーのゴムを確認し、突起と穴を合わせる。', '16.30–32'),
    'screen': ('スクリーン', '左右のミラーとスクリーンの固定ねじ4本を外した後',
               [('両手で持つ', 'スクリーンの両側を支える', '左右の縁に固定具が残っていないか確認。'),
                ('上と後方へ', '上と車体後方へ滑らせる', '前端が引っ掛かるときは、こじらず角度を確認。'),
                ('前端を確認', '塗装面を避けて持ち上げる', '外したら傷の付かない布の上へ置く。')],
               '取り付けは逆向き。ねじは1 N·m、ミラーは8 N·m。', '16.30'),
}


def frame(key, t):
    title, cap, phases, insert, ref = INFO[key]
    step = min(int(t/3.5), 2)
    label, main, caution = phases[step]
    a = ease((t-.70)/2.07)
    b = ease((t-3.65)/2.42)
    c = ease((t-7.15)/2.28)
    pic, project = scene(key, a, b, c)
    d = ImageDraw.Draw(pic)
    chip(d, (24, 20), label)
    if key == 'tail':
        if step == 0:
            marker(d, project([184-41*a, 156, 65]))
            arrow(d, (375-37*a, 106), (245-37*a, 106))
        elif step == 1:
            marker(d, project([289, 231-23*b, 84]))
            arrow(d, (183, 208-27*b), (183, 101-27*b))
        else:
            marker(d, project([470, 260, 55+33*c]))
    elif key == 'screen' and step == 1:
        arrow(d, (532-101*b, 273-62*b), (390-101*b, 166-62*b))
    elif key == 'nose' and step == 1:
        arrow(d, (482+102*b, 385), (652+102*b, 385))
    im = Image.new('RGB', (900, 1060), 'white')
    im.paste(pic, (0, 239))
    d = ImageDraw.Draw(im)
    heading(d, step+1, 3, title, cap)
    text(d, (43, 804), main, 38, ink)
    text(d, (43, 869), caution, 30, ink, False)
    text(d, (43, 929), insert, 26, green)
    text(d, (43, 990), '取り外しの模式図  /  移動量・位置は目安    整備書  '+ref, 23, muted, False)
    d.rectangle((0, 1048, 900, 1060), '#dce1e6')
    d.rectangle((0, 1048, round(900*t/10.5), 1060), red)
    return im


def clip(key):
    with tempfile.TemporaryDirectory() as work:
        output = Path(work) / (key + '.mp4')
        enc = encoder(900, 1060, 20, output)
        last = None
        for f in range(210):
            t = f/20
            sample = (0 if t < 3.5 and key != 'tail' else
                      3 if 2.8 < t < 3.5 else 6.5 if 6.1 < t < 7 else 10 if t > 9.5 else t)
            if sample != last:
                picture = frame(key, sample)
                last = sample
            d = ImageDraw.Draw(picture)
            d.rectangle((0, 1048, 900, 1060), '#dce1e6')
            d.rectangle((0, 1048, round(900*(f+1)/210), 1060), red)
            enc.stdin.write(picture.tobytes())
        enc.stdin.close()
        if enc.wait():
            raise RuntimeError('Clip encoding failed')
        (Path('out') / output.name).write_bytes(output.read_bytes())


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("part", nargs="?", choices=tuple(INFO), help="Generate just one clip")
    args = parser.parse_args()
    if args.part:
        clip(args.part)
    else:
        with ProcessPoolExecutor(3) as pool:
            list(pool.map(clip, INFO))
