"""Generate schematic guide plates from the reference mesh, not drilling templates.

Run from the project directory after building the CAD export and r.so.
The red target rings refer to broad areas of the reference mesh. Hardware
icons are independent counting aids, never implied fastener coordinates.
"""
import ctypes as ct
from functools import lru_cache
import json
from math import cos, sin, hypot
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

lib = ct.CDLL('./r.so')
OUT = Path('out/fig')
OUT.mkdir(parents=True, exist_ok=True)
meshes = json.loads(Path('out/cad/index.json').read_text())
with open('out/cad/body.bin','rb') as data:
    for o in meshes:
        p = np.frombuffer(data.read(6*o['n']),'<i2').reshape(-1,3)/20
        f = np.frombuffer(data.read(6*o['t']),'<u2').reshape(-1,3)
        o['vertices'] = p[f]

S = 2
INK = '#192637'
RED = '#d42d1e'
MUTED = '#445565'
PALE = '#cfdae2'
STEEL = '#8fa5b5'
WHITE = '#ffffff'
BG = '#eaf0f5'
ACCENT = '#ff593e'
SIDE = 'upper lower belly vent lip flange hooks stud frameBolts blinker indicatorLens'
NOSE = 'noseWing arch lens screen trim'
TAIL = 'tail tailTop tailBase tailTongue'
RAD = 'radUpper radLower rivet'


@lru_cache()
def font(size):
    # TTC face 0 is Japanese.
    return ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',size*S)


def xy(*args):
    return tuple(round(n*S) for n in args)


class Plate:
    def __init__(self, title, tip, category, count, count_color=RED):
        self.im = Image.new('RGB',xy(900,620),WHITE)
        self.d = ImageDraw.Draw(self.im)
        self.box(0,0,900,89,INK)
        self.box(24,23,33,67,ACCENT)
        self.label(52,44,title,37,WHITE,'lm',637)
        self.label(870,44,'位置の目安  ・  模式図',26,PALE,'rm')
        self.box(0,90,562,515,BG)
        self.label(731,158,category,31,MUTED,limit=300)
        self.label(731,435,count,36,count_color,limit=303)
        self.box(561,90,563,515,PALE)
        self.box(0,514,900,516,PALE)
        self.label(450,565,tip,34,INK,limit=854)

    def label(self,x,y,text,size=30,color=INK,anchor='mm',limit=850):
        while font(size).getlength(text)>limit*S:
            size-=1
        self.d.text(xy(x,y-2),text,font=font(size),fill=color,anchor=anchor)

    def box(self,x,y,u,v,fill,r=0,border=None,w=3):
        self.d.rounded_rectangle(xy(x,y,u,v),r*S,fill,border,w*S)

    def line(self,points,c=INK,w=6):
        self.d.line([xy(*p) for p in points],c,w*S,joint='curve')

    def disk(self,x,y,r,c=None,border=None,w=4):
        self.d.ellipse(xy(x-r,y-r,x+r,y+r),c,border,w*S)

    def poly(self,points,c):
        self.d.polygon([xy(*p) for p in points],c)

    def arrow(self,x,y,u,v,c=RED,w=10):
        dx,dy=u-x,v-y
        h=hypot(dx,dy)
        a,b=dx/h,dy/h
        x1,y1=u-27*a,v-27*b
        self.line([(x,y),(u-19*a,v-19*b)],c,w)
        self.poly([(u,v),(x1-17*b,y1+17*a),(x1+17*b,y1-17*a)],c)

    def scene(self, ids, selected, az=.25, el=.18, gap=0, sides='RC', frame=(486,345,0)):
        parts=[]
        ca,sa,ce,se=cos(az),sin(az),cos(el),sin(el)
        rotation=np.array([[ca,sa*se,sa*ce],[0,ce,-se],[-sa,ca*se,ca*ce]])
        for obj in meshes:
            if obj['id'] not in ids.split() or obj['side'] not in sides:
                continue
            a=np.empty((obj['t'],4,3),'f')
            a[:,:3]=(obj['vertices']+np.array(obj['offset'])*gap)@rotation
            a[:,3]=(231,63,40) if obj['id'] in selected.split() else (123,145,165)
            parts.append(a)
        triangles=np.concatenate(parts)
        verts=triangles[:,:3]
        mn,mx=verts.min((0,1)),verts.max((0,1))
        max_width,max_height,dy=frame
        scale=min(max_width/(mx[0]-mn[0]),max_height/(mx[1]-mn[1]))
        center=(mn+mx)/2
        w,h=561*S,424*S
        verts[:]=(verts-center)*scale*S+[w/2,h/2+dy*S,0]
        out=np.empty((h,w,3),dtype='uint8')
        lib.draw(w,h,len(triangles),ct.c_void_p(triangles.ctypes.data),ct.c_void_p(out.ctypes.data))
        self.im.paste(Image.fromarray(out),xy(0,90))
        self.project=lambda x,y,z: ((np.array([x,y,z])@rotation-center)*scale)[:2]+[280.5,302+dy]
        return self

    def spot(self,xyz,r=26):
        x,y=self.project(*xyz)
        self.disk(x,y,r,None,WHITE,11)
        self.disk(x,y,r,None,RED,6)

    def position(self,text):
        self.label(20,117,text,25,MUTED,'lm')

    def screws(self,n,kind='screw'):
        for i in range(n):
            x=731+(i-(n-1)/2)*min(94,218/max(1,n-1))
            if kind=='nut':
                self.poly([(x+43*cos(a*3.14159/3),290+43*sin(a*3.14159/3)) for a in range(6)],INK)
                self.disk(x,290,27,STEEL)
                self.disk(x,290,18,WHITE)
            elif kind=='rivet':
                self.box(x-16,264,x+16,348,INK,6)
                self.box(x-24,253,x+24,274,MUTED,5)
                self.box(x-15,240,x+15,255,RED,3)
                self.line([(x,314),(x,351)],WHITE,5)
            else:
                self.box(x-15,255,x+15,358,INK,6)
                for y in range(277,351,14):
                    self.line([(x-14,y+6),(x+14,y)],STEEL,4)
                self.box(x-28,224,x+28,260,MUTED,7)
                self.box(x-31,253,x+31,265,INK,4)
                self.box(x-17,230,x+17,235,PALE,2)

    def plug(self,y=298):
        for off in (-8,8):
            self.line([(601,y+off),(860,y+off)],MUTED,5)
        self.box(634,y-31,706,y+31,INK,8)
        self.box(706,y-19,744,y+19,STEEL,3)
        self.box(743,y-32,827,y+32,INK,6)
        self.box(750,y-24,762,y+25,MUTED,3)
        self.box(661,y-44,771,y-26,RED,4)
        self.box(661,y-45,673,y-33,RED,2)

    def save(self,name):
        self.im.resize((900,620),Image.Resampling.LANCZOS).quantize(176).save(OUT/(name+'.png'),optimize=True)


def seat(install):
    p=Plate('乗車席の前端' if install else '乗車席の後端',
            '前のツメをタンク下の溝へ入れてから固定' if install else 'パッドの後ろをめくると、左右にねじが見える',
            '固定ねじ','左右計２本')
    p.position('上から見た図')
    p.label(280,162,'車体前方',26)
    p.box(167,196,393,218,MUTED,6)
    p.box(248,205,312,270,RED,6)
    p.poly([(166,238),(394,238),(464,405),(422,463),(138,463),(96,405)],INK)
    p.poly([(179,253),(381,253),(438,392),(122,392)],MUTED)
    p.line([(147,378),(278,341),(414,378)],STEEL,5)
    p.poly([(122,392),(278,341),(438,392)],PALE)
    for x in (167,393):
        p.disk(x,422,21,RED,WHITE,4)
        p.disk(x,422,6,WHITE)
    if install:
        p.arrow(280,316,280,232,WHITE)
    else:
        p.arrow(280,381,280,488)
    p.screws(2)
    p.save('seatback' if install else 'seat')


def battery():
    p=Plate('バッテリーの端子','左右の位置は実車の ＋ と − の刻印で確認','端子の識別','色と刻印を確認')
    for y,name,dir_ in ((223,'外す',1),(392,'戻す',-1)):
        p.label(85,y,name,38)
        p.arrow(278,y,370,y,MUTED)
        for x,polarity in ((208,-dir_),(444,dir_)):
            p.disk(x,y,51,RED if polarity==1 else INK)
            p.line([(x-25,y),(x+25,y)],WHITE,10)
            if polarity==1:
                p.line([(x,y-25),(x,y+25)],WHITE,10)
    p.label(731,253,'黒　−',46)
    p.label(731,340,'赤　＋',46,RED)
    p.save('battery')


def side():
    for name in ('whole','exploded'):
        p=Plate('サイドとアンダー','上下はつないだまま、車体の片側ずつ扱う','側面と底面','上下で１組')
        p.scene(SIDE,'lower belly',.36,.18,0,'RC')
        p.position('右側の例   前方 →')
        p.box(666,222,798,274,MUTED,6)
        p.box(666,280,798,358,RED,6)
        p.label(732,247,'上',32,WHITE)
        p.label(732,317,'下',32,WHITE)
        p.save(name)
    for name in ('lift','trim'):
        lift=name=='lift'
        p=Plate('コックピット内板の後端',
                '後端を少し持ち上げ、車体の後ろへずらす' if lift else 'ハンドルの下からタンク側へ伸びる内板を探す',
                '外す順番' if lift else 'タンク側のねじ','後方へ' if lift else '左右各１本')
        p.scene('trim noseWing','trim',-.47,1.03,.64,'RC')
        p.position('右側の例   前方 →')
        p.spot((812,202,182),28)
        if lift:
            p.arrow(816,365,816,225)
            p.arrow(778,225,625,225)
            p.label(764,315,'①',40)
            p.label(688,282,'②',40)
        else:
            p.screws(1)
        p.save(name)
    for name,desc,selected,sub,count,tip in [
        ('rad','ラジエター周辺の内板','rivet','片側のリベット','左右計８個','外すときは下から、戻すときは上から'),
        ('high','上の内板','radUpper','片側のリベット','左右各２個','上の内板は左右に１枚ずつ'),
        ('low','下の内板','radLower','リベット','左右計４個','左右共通の１枚を支え、片側２個ずつ外す'),
    ]:
        p=Plate(desc,tip,sub,count)
        p.scene(RAD,selected,.62,.04,0,'RC')
        p.position('右側の例   前方 →')
        for i,point in enumerate([(1054,344,123),(970,406,134),(925,489,121),(906,591,114)]):
            if (name=='high' and i>=2) or (name=='low' and i<2):
                continue
            p.spot(point,19)
        if name=='rad':
            p.label(731,252,'上  ２個',38)
            p.label(731,335,'下  ２個',38)
        else:
            p.screws(2 if name=='high' else 4,'rivet')
        p.save(name)
    p=Plate('フロントとサイドの合わせ目','内板の下にある上縁を、前から後ろまで確認','上縁のねじ','左右各３本')
    p.scene('upper lower flange vent lip','flange',.14,.61,0)
    points=[p.project(*pt) for pt in [(832,257,143),(900,261,143),(974,270,138),(1050,278,129),(1111,288,114)]]
    p.line(points,WHITE,17)
    p.line(points,RED,10)
    p.position('右側の例   前方 →')
    p.screws(3)
    p.save('three')
    p=Plate('アンダーカウルの底面','左右の下端が重なる合わせ目を下から確認','連結ねじ','左右計２本')
    p.scene('belly lower','belly',.06,-1.32,0,'RLC')
    p.position('下から見た図')
    pts=[p.project(661,636,0),p.project(879,639,0)]
    p.line(pts,WHITE,18)
    p.line(pts,INK,8)
    p.screws(2)
    p.save('both')
    p=Plate('純正プロテクター装着車のみ','未装着なら次へ。社外品は製品の手順を参照','中央のねじ','左右各２本')
    p.position('固定部のイメージ')
    p.box(56,211,508,393,INK,90)
    p.box(74,228,490,376,MUTED,72)
    p.box(154,252,410,352,INK,45)
    for x in (212,352):
        p.disk(x,302,28,RED,WHITE,5)
        p.disk(x,302,8,WHITE)
    p.screws(2)
    p.save('guard')
    p=Plate('フレームへの固定','上と下に１本ずつ。裏のスタッドは別に確認','固定ねじ','左右各２本')
    p.scene(SIDE,'frameBolts',.16,.1,0)
    p.position('右側の例   前方 →')
    for pt in ((769,379,151),(678,572,116)):
        p.spot(pt)
    p.screws(2)
    p.save('two')
    p=Plate('下側のスタッド','根元を支え、ゴム受けから外側へ少しだけ抜く','ゴム受けと突起','車体の外へ')
    p.scene('upper lower stud belly','stud',2.96,.12)
    p.position('右側の裏から')
    p.spot((852,453,124))
    p.box(630,222,660,358,STEEL)
    p.box(610,241,680,340,INK,9)
    p.box(606,274,686,307,WHITE)
    p.box(722,273,818,307,RED,7)
    p.box(802,222,824,358,MUTED,4)
    p.arrow(694,377,817,377)
    p.save('stud')
    for name,back in (('hook',True),('hookin',False)):
        p=Plate('上端のフック２か所',
                '上下を両手で支え、シート側へずらす' if back else '前後２か所を溝に合わせ、前へ滑らせる',
                '外す方向' if back else '戻す方向',
                '車体後方へ' if back else '車体前方へ')
        p.scene('upper hooks flange vent lip','hooks',.06,.48,.34)
        p.position('右側の例   前方 →')
        for pt in ((855,232,207),(1098,259,189)):
            p.spot(pt,24)
        p.poly([(664,311),(664,228),(760,228),(760,254),(701,254),(701,311)],MUTED)
        p.box(639,305,826,325,INK,3)
        p.arrow(836 if back else 626,366,626 if back else 836,366)
        p.save(name)
    p=Plate('左カウル裏のレギュレーター','金属の放熱フィンを目印に配線をたどる','カプラー','左だけ２個')
    p.scene('upper reg plug','reg plug',.27,.21,.15,'LC')
    p.position('左側の裏から')
    p.spot((913,383,-62),48)
    p.plug(243)
    p.plug(357)
    p.save('reg')
    for name in ('indy','indicator'):
        lamp=name=='indy'
        p=Plate('フロントウインカー',
                '灯体の裏側で固定ねじと配線の経路を確認' if lamp else '灯体から配線をたどり、カプラー本体を持つ',
                '灯体のねじ' if lamp else 'カプラー',
                '片側１本' if lamp else 'ロックを確認')
        p.scene('upper lip vent blinker indicatorLens','blinker indicatorLens',.32,.18)
        p.spot((992,334,171),34)
        p.position('右側の例   前方 →')
        if lamp:
            p.screws(1)
        else:
            p.plug()
        p.save(name)


def support_pair(p):
    for x in (666,796):
        p.disk(x,251,31,MUTED)
        p.box(x-43,291,x+43,366,INK,25)
    p.box(606,337,856,360,RED,6)


def nose():
    outer='noseWing arch lens screen'
    p=Plate('フロントカウル','ライトごと下から支え、配線に荷重をかけない','作業人数','２人で支える')
    p.scene(outer,'noseWing arch',1.03,.29,0,'RLC')
    support_pair(p)
    p.save('noseview')
    p=Plate('フロントカウルの後端','ライトごと２人で支え、左右の後端を確認','フレーム固定','左右各１本')
    p.scene(outer,'noseWing',-.35,.28,frame=(462,310,15))
    p.spot((843,248,142),33)
    p.position('右側の例   前方 →')
    p.screws(1)
    p.save('nose')
    p=Plate('スクリーンの左右の縁','両端を持つ。外すときは斜め後ろ上方へ','固定ねじ','左右各２本')
    p.scene('screen arch','screen',.07,1.14,.29,'RLC',(478,303,18))
    p.position('上から見た図   前方 →')
    for z in (1,-1):
        p.spot((945,61,z*101),22)
        p.spot((1063,96,z*82),22)
    p.screws(2)
    p.save('glass')
    p=Plate('ミラーの付け根','ミラーを支え、裏側のキャップとゴムを確認','裏側のナット','左右各２個')
    p.scene(outer,'arch',-1.57,.34,0,'RLC',(331,276,50))
    p.position('シート側から')
    for z in (1,-1):
        x,y=p.project(991,137,z*118)
        p.line([(x,y),(x+z*42,y-65),(x+z*67,y-61)],INK,13)
        p.box(x+z*67-41,y-91,x+z*67+41,y-38,INK,18)
        p.disk(x,y,26,None,WHITE,11)
        p.disk(x,y,26,None,RED,6)
    p.screws(2,'nut')
    p.save('mirror')
    p=Plate('ヘッドライト裏の配線','樹脂のカプラー本体を持つ。配線は引かない','接続先','ロックを確認')
    p.scene('noseWing arch lens','lens',-1.35,-.06,0,'RLC')
    p.position('シート側から')
    p.label(731,218,'気圧センサー',30)
    p.plug(298)
    p.label(731,375,'ヘッドライト',30)
    p.save('sensor')
    for name,sign in [('loomr',1),('looml',-1)]:
        right=sign>0
        p=Plate('フロント右後端' if right else 'フロント左後端',
                '結束位置を記録し、配線の保持部を確認' if right else 'ホーンの線と左右のカプラーの保持部を確認',
                '結束バンド','左右各１本')
        p.scene('noseWing arch lens','noseWing',-.55 if right else -2.59,.55,0,'RC' if right else 'LC')
        p.position('右側   前方 →' if right else '左側   ← 前方')
        p.spot((854,247,sign*138),40)
        for i in (-1,0,1):
            p.line([(602,302+i*20),(688,288+i*20),(772,288+i*20),(856,302+i*20)],MUTED,13)
        p.box(714,244,744,329,RED,4)
        p.box(706,236,752,259,INK,3)
        p.line([(729,241),(793,208)],RED,9)
        p.save(name)
    p=Plate('ライト裏の位置決め','突起の受け穴とミラー用のゴムを区別する','位置決め突起','計４本')
    p.scene('noseWing arch lens','lens',-1.57,.08,0,'RLC')
    p.position('シート側から')
    for x in (682,778):
        for y in (249,340):
            p.disk(x,y,32,INK)
            p.disk(x,y,22,WHITE)
            p.disk(x,y,14,RED)
    p.save('rubber')


def tail():
    p=Plate('テール外装の構成','上面と下面の間に、左右のパネルが収まる','パネルの区分','下面',INK)
    p.scene(TAIL,'tail',-.47,.62,.58,'RLC')
    p.label(731,235,'上面',35)
    p.label(731,335,'左右パネル',35,RED)
    p.save('tailview')
    p=Plate('リアシートのロック','鍵穴は車体の左。戻したら後端を引いて確認','着脱方向','戻すときは後方')
    p.scene(TAIL,'tail',2.82,.16,.18,'LC')
    p.position('左側   ← 前方')
    p.label(731,221,'外す',31)
    p.arrow(838,258,624,258)
    p.arrow(624,370,838,370,INK)
    p.label(731,330,'戻す',31)
    p.save('tail-01')
    p=Plate('リアシート下の配線','配線の経路を撮り、復旧後は左右の点灯を確認','ウインカー','接続を確認')
    p.scene(TAIL,'tailTop',.42,1.03,.24,'RLC',(480,310,16))
    p.position('上から見た図   前方 →')
    p.plug()
    p.save('tail-02')
    for name,title,tip,sub,count,n,part,el in [
        ('tail-03','ウインカーステー','下面からステーを支え、取付板とシールを確認','ステー固定ねじ','計４本',4,'tailBase',-.82),
        ('tail-04','上側パネル','左右パネルの縁に引っ掛けないように扱う','固定ねじ','計２本',2,'tailTop',.84),
        ('tail-05','左右のパネル','前端のステー装着車は、向きと位置を記録','固定ねじ','左右計４本',4,'tail',.67),
        ('tail-09','下側パネル','下面を手で支え、ランプ配線に注意する','固定ねじ','左右各２本',2,'tailBase',-.54),
    ]:
        p=Plate(title,tip,sub,count)
        p.scene(TAIL,part,-.48,el,.44,'RLC',(480,310,16))
        p.position('下から見た図   前方 →' if el<0 else '上から見た図   前方 →')
        p.screws(n)
        p.save(name)
    p=Plate('後端と中央のツメ','後ろはテールランプ、中央は下側パネルに掛かる','ツメを扱う順','戻すときは逆順')
    p.scene('tail tailTongue','tailTongue',.15,-.5)
    p.position('右側の例   前方 →')
    p.spot((182,157,59),31)
    p.spot((331,231,84),31)
    p.label(731,240,'外す',32)
    p.label(731,309,'後端 → 中央',36)
    p.save('tail-06')
    p=Plate('前端のツメ','車体の外へ開くときは、前のツメに力をかけない','下側パネル','溝に合わせる')
    p.scene('tail tailTongue','tailTongue',.33,.31)
    p.position('右側の例   前方 →')
    p.spot((511,259,64),30)
    p.box(608,216,857,255,MUTED,4)
    p.poly([(688,249),(779,249),(779,268),(724,291),(688,291)],RED)
    p.box(608,306,857,371,INK,5)
    p.box(677,300,789,342,WHITE,4)
    p.save('tail-07')
    p=Plate('シートロックワイヤー','外すときは被覆から、戻すときは金属線から','ワイヤーの端','左パネル裏')
    p.scene('tail tailTongue','tail',.25,.15,0,'LC')
    p.position('左側の裏から')
    p.line([(603,295),(824,295)],STEEL,9)
    p.box(603,275,717,315,INK,8)
    p.disk(820,295,22,RED)
    p.label(667,226,'被覆',32)
    p.label(794,371,'金属線',32)
    p.save('tail-08')
    p=Plate('テールランプの配線','下面を支えたまま、カプラーのロックを解除','ランプの接続','配線は引かない')
    p.scene(TAIL,'tailBase',-.72,-.64,.52,'RLC',(480,310,16))
    p.position('下から見た図   前方 →')
    p.plug()
    p.save('tail-10')


def fenders():
    p=Plate('フロントフェンダー','車体前部の支持と前輪の取り外しが別途必要','作業条件','前輪の脱着あり')
    p.scene('front frontEar','front',.6,.35,0,'RLC')
    p.position('右側の例   前方 →')
    p.disk(731,294,85,None,INK,22)
    p.disk(731,294,26,STEEL)
    for a in np.linspace(0,6.283,7)[:-1]:
        p.line([(731+cos(a)*26,294+sin(a)*26),(731+cos(a)*78,294+sin(a)*78)],MUTED,10)
    p.save('fend-front-view')
    p=Plate('後輪まわりの見分け方','上の幅広い部品がハガー。下の細長い部品がガード','上側','チェーンガード',INK)
    p.scene('rear chain','rear',2.8,.4,.42,'LC')
    p.position('左側   ← 前方')
    p.label(731,235,'リアハガー',36,RED)
    p.label(731,369,'下側',31,MUTED)
    p.save('fend-identify')
    for install in (False,True):
        suffix='-hole' if install else ''
        p=Plate('フロントフェンダー',
                'ホースを写真どおりに保持部へ戻す' if install else 'ホースの経路を撮影し、保持部から外す',
                'フォーク側のねじ','左右各２本')
        p.scene('front frontEar','frontEar',.48,.72 if install else .16,0,'RC')
        p.position('右側の例   前方 →')
        for point in ((1036,396,52),(1028,441,53)):
            p.spot(point,24)
        p.screws(2)
        p.save('fend-front'+suffix)
        p=Plate('リアハガー',
                '固定後にタイヤとの隙間を確認する' if install else '上から固定位置を確認し、カバーを支える',
                '上側のボルト','計３本')
        p.scene('rear chain','rear',2.6,1.04 if install else .51,.1,'LC')
        p.position('左側   ← 前方')
        p.screws(3)
        p.save('fend-rear'+suffix)
        p=Plate('チェーンガード',
                '固定後にチェーンと接触していないか確認' if install else '前後の脚を確認。後輪は回さない',
                '前後のボルト','各１本・計２本')
        p.scene('chain rear','chain',2.88,.62 if install else .23,.34,'LC')
        p.position('左側   ← 前方')
        for x in (259,432):
            p.spot((x-27,479,-90),24)
        p.screws(2)
        p.save('fend-chain'+suffix)


if __name__ == '__main__':
    seat(False)
    seat(True)
    battery()
    side()
    nose()
    tail()
    fenders()
