from shell import *
from pathlib import Path
import struct
dest=Path('public/cad');dest.mkdir(parents=True,exist_ok=True)
asm=cq.Assembly(name='Daytona675R_REFERENCE_ONLY')
table=[];chunks=[];file=dest/'body.bin'
paint={'silver':(198,211,223),'graphite':(68,81,99),'carbon':(42,53,68),'teal':(18,151,154),'gold':(235,156,47),'red':(222,54,39),'glass':(111,159,185),'metal':(153,165,180)}
def add(k,name,area,pic,c='silver',delta=(0,0,230),sides='RL'):
 model=load(k)
 for side in sides:
  s=-1 if side=='L' else 1
  obj=model.mirror('XZ') if s<0 else model
  assert obj.isValid(),k
  color=paint[c]
  asm.add(obj,name=k+'_'+side,color=cq.Color(*[p/255 for p in color]))
  P,T=obj.tessellate(.48,.26);points=np.array([p.toTuple() for p in P])
  points=np.round(np.column_stack([points[:,0]/S+260,533-points[:,2]/S,-points[:,1]/S])*20).astype('<i2')
  tris=np.array(T,dtype='<u2')
  assert points.shape[0]<65535
  chunks.extend([points.tobytes(),tris.tobytes()])
  table.append(dict(id=k,side=side,name=name,g=area,img=pic,c=color,offset=[delta[0],delta[1],s*delta[2]],n=len(P),t=len(T)))
add('upper','サイド上部','side','three')
add('lower','アンダー側面','side','two','graphite',(0,0,230))
add('belly','底面の折り返し','side','both','graphite')
add('lip','上部のリブ','side','exploded','silver')
add('vent','開口部の内側','side','exploded','carbon')
add('flange','上端の合わせ面','side','three','graphite')
add('hooks','上端のフック 2個','side','hook','gold',(0,-64,196))
add('stud','スタッド','side','stud','gold',(0,0,142))
add('frameBolts','フレームねじ 2本','side','two','teal',(0,0,337))
add('blinker','前ウインカー','indicator','indy','carbon',(0,0,311))
add('indicatorLens','ウインカーレンズ','indicator','indicator','gold',(0,0,317))
add('reg','レギュレーター','side','reg','metal',(-40,0,110),'L')
add('plug','左のカプラー 2個','side','reg','teal',(-68,45,28),'L')
add('radUpper','ラジエター上部内板','rad','high','graphite',(55,0,98))
add('radLower','ラジエター下部内板','rad','low','carbon',(124,105,0),'C')
add('rivet','樹脂リベット 4個','rad','rad','teal',(78,8,163))
add('noseWing','フロント外殻','nose','nose','silver',(182,-32,0))
add('arch','スクリーン周囲','nose','noseview','silver',(182,-32,0))
add('lens','ライト位置','nose','sensor','glass',(182,-32,0))
add('screen','スクリーン','screen','glass','glass',(-10,-169,0),'C')
add('trim','コックピット内板','trim','lift','carbon',(-20,-65,92))
add('tail','テール側面','tail','tail-05','silver',(-120,-18,152))
add('tailTongue','テールのツメ 3個','tail','tail-06','gold',(-120,-18,152))
add('tailBase','テール下面','tail','tail-09','graphite',(-87,99,0),'C')
add('tailTop','テール上面','tail','tail-04','silver',(-88,-99,0),'C')
add('front','フロントフェンダー','front','fend-front','graphite',(110,40,0),'C')
add('frontEar','フェンダー取付部','front','fend-front','graphite',(110,40,0))
add('rear','リアハガー','rear','fend-rear','graphite',(-95,71,0),'C')
add('chain','チェーンガード','chain','fend-chain','graphite',(-80,60,35),'L')
file.write_bytes(b''.join(chunks))
(dest/'index.json').write_text(json.dumps(table,ensure_ascii=False))
print(len(table),sum(x['t'] for x in table),file.stat().st_size,flush=True)
path=str(dest/'Daytona675R-reference.step')
asm.export(path)
obj=cq.importers.importStep(path).val()
print('Reimport',obj.isValid(),len(obj.Solids()),flush=True)
if len(table) != 49 or len(obj.Solids()) != 76 or not obj.isValid():
 raise RuntimeError('Invalid or incomplete STEP assembly')
for i,sh in enumerate(obj.Solids()):
 if not sh.isValid():
  raise RuntimeError(f'Invalid solid {i} at {sh.Center()}')
