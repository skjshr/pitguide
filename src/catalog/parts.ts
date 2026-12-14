import index from '../../public/cad/index.json'
import {anchors,catalog,sideText} from './vehicle'
import type {Side,Point} from '../types'
import type {Model} from '../model'

const labels:Record<string,string>={
 backing:'サイドカウル裏の内張り',slotBridge:'コックピットの受け',duct:'開口部の内壁',rib:'開口部の縁',sill:'下部の折り返し',ventBack:'下部開口の内壁',
 regulatorBracket:'レギュレーター取付金具（形状推定）',harness:'ウインカー配線',mirror:'ミラー',receiver:'ゴム受け',guard:'純正フレームプロテクター'
}
// These parts share the packed chassis geometry but are serviced with the tail.
const noseParts:Record<string,[Side,string,boolean?]>={
 lampBack:['C','ヘッドライト背面と電球カバー'],
 lampPins:['C','ライト側の位置決め部4か所（推定）'],
 noseStay:['C','フロントサブフレーム（推定）',true],
 lampSeats:['C','車体側の受け4か所（推定）',true],
 mirrorPads:['C','ミラー用ゴムの位置（推定）',true],
 frontMask:['C','ライト裏の側板（推定）'],
 noseEarR:['R','カウル後端の取付耳（推定）'],noseEarL:['L','カウル後端の取付耳（推定）'],
 noseReceiverR:['R','後端のねじ受け（推定）',true],noseReceiverL:['L','後端のねじ受け（推定）',true],
}
const tailParts:Record<string,[Side,string]>={
 tailLamp:['C','後部ウインカーステー'],
 tailLens:['C','尾灯レンズとケース'],
 rearSignalL:['L','後部ウインカーのレンズ'],rearSignalR:['R','後部ウインカーのレンズ'],
 rearSignalStemL:['L','後部ウインカーの支持部'],rearSignalStemR:['R','後部ウインカーの支持部'],
}
const offsets:Record<string,Point>={
 side:[-26,0,294],indicator:[0,0,383],nose:[225,35,50],screen:[0,159,116],
 tail:[-180,50,144],rad:[62,-64,137],trim:[-55,127,164],front:[68,110,0],
 rear:[-92,98,0],chain:[-60,57,110]
}
export function parts(model:Model){
 const menu=catalog()
 return model.pieces.flatMap(({id,group})=>{
  const a=anchors.find(a=>a.key===id)
  // The same four bores serve both procedures. List each exactly once.
  if(a?.motion==='fend-front-hole')return []
  const tail=tailParts[id],nose=noseParts[id]
  if(!tail&&!nose&&(group==='hole'||a?.motion==='battery'||(group==='frame'&&!id.startsWith('receiver'))))return []
  const side=(nose?.[0]||tail?.[0]||a?.side||id.slice(-1)) as Side
  const pos=index.find(obj=>obj.id+obj.side===id)
  const name=nose?.[1]||tail?.[1]||a?.label||pos?.name||labels[id.slice(0,-1)]
  if(!name||!(side in sideText))return []
  const groupKey=nose?'nose':tail?'tail':a?(a.key.startsWith('ex-')?(a.motion.startsWith('tail-')?'tail':a.motion==='fend-chain'?'chain':a.motion==='fend-rear'?'rear':a.motion==='fend-front'?'front':a.motion==='nose'?'nose':'screen'):['low','high'].includes(a.motion)?'rad':a.motion==='trim'?'trim':'side'):id.startsWith('receiver')||id.startsWith('guard')?'side':group
  // A loose part in the diagram returns to that side's bench instructions,
  // even when the complete removal sequence is also available.
  const guide=menu.find(g=>g.benchAfter&&g.highlightGroup===groupKey)??menu.find(g=>g.key===groupKey)??menu.find(g=>g.highlightGroup===groupKey)
  if(!guide)return []
  const key=guide.key
  const dir=offsets[groupKey]||offsets.side
  const move:Point=nose?.[2]?[0,0,0]:groupKey==='nose'&&!a?[dir[0],dir[1],0]:[dir[0],dir[1],dir[2]*(side==='C'?0:side==='L'?-1:1)]
  return [{key,id,side,label:a?.motion==='fend-rear'&&name.startsWith(sideText[side])?name:sideText[side]+'　'+name,move,fastener:!!a,kind:a?.kind}]
 }).sort((a,b)=>Number(!a.id.startsWith('upper'))-Number(!b.id.startsWith('upper')))
}
export type Part=ReturnType<typeof parts>[number]
