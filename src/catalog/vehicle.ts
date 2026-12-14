import type { Guide, Phase, Step, Side, Point } from '../types'
import { guides } from './side'
export { stepForSide } from './side'
import { exteriorAnchors } from '../exterior'

import cockpit from '../../vehicles/daytona-675r-2014/cockpit.json'
import tray from '../../vehicles/daytona-675r-2014/undertray.json'
import vehicle from '../../vehicles/daytona-675r-2014/vehicle.json'
import shortcuts from '../../vehicles/daytona-675r-2014/film-focus.json'
import series from '../../vehicles/daytona-675r-2014/film-series.json'
export const filmSeries: Readonly<Record<string,{base:string,baseLabel:string,detail:string,detailLabel:string}>> = series
export const filmFocus: Readonly<Record<string,Record<Phase,string[][]>>> = shortcuts
import marks from '../../vehicles/daytona-675r-2014/field-check.json'
export const fieldMarks: ReadonlyMap<string,string> = new Map(Object.entries(marks))
export { vehicle }
export const sideText = {R:'右',L:'左',B:'左右',C:'中央'}
export const phaseText = {off:'取り外し',on:'取り付け'}
export function catalog():Guide[]{return guides}

// Earlier combined guides stored their own copies of the tail steps.
// Preserve their course-scoped progress when reading a pre-merge visit.
export function savedStepId(guide:string,phase:Phase,id:string){
 if(guide!=='all'||!id.startsWith('all-'+phase+'-tail-'))return id
 const shared='tail-'+id.slice(4)
 return guides.find(g=>g.key===guide)?.[phase].some(s=>s.id===shared)?shared:id
}

export interface Anchor {
 key:string
 motion:string
 side:Side
 label:string
 position:Point
 axis:Point
 kind:'rivet'|'screw'|'nut'|'terminal'|'coupler'|'point'
}
// Profile coordinates, constrained to the lower skin in the model, not a measured bore.
export const studPosition=(sign:number):Point=>[861,478,121*sign]
// Estimated normal of the upper infill with its two mounting centres
// fixed. The viewer, rivets and guide all use this same orientation.
export const upperInfillAxis=(s:number):Point=>[.194965,-.417972,-.887292*s]
export const anchors:Anchor[]=[]
function anchor(motion:string,side:Side,label:string,position:Point,axis:Point,kind:Anchor['kind']='screw'){
 const key=motion+'-'+side+'-'+anchors.filter(a=>a.motion===motion&&a.side===side).length
 anchors.push({motion,key,side,label,position,axis,kind})
}
for(const side of ['R','L'] as const){
 const s=side==='R'?1:-1
 const up:Point=[0,1,0],out:Point=[0,0,s]
 anchor('seat',side,'シート後端',[420,204,59*s],up)
 anchor('trim',side,'内板の後端',[848,233,127*s],up)
 anchor('lift',side,'前側のツメ',[1044,189,96*s],[-1,0,0],'point')
 anchor('low',side,'下の内板・上',[927,489,87*s],[1,-.65,.76*s],'rivet')
 anchor('low',side,'下の内板・下',[909,589,25*s],[1,-.64,.74*s],'rivet')
 anchor('high',side,'上の内板・上',[1055,343,109*s],upperInfillAxis(s),'rivet')
 anchor('high',side,'上の内板・下',[970,406,120*s],upperInfillAxis(s),'rivet')
 cockpit.fixings.forEach(([x,h,d],i)=>anchor('three',side,['上縁・前','上縁・中','上縁・後'][i],[x,h,d*s],up))
 anchor('guard',side,'プロテクター・前',[885,310,165*s],out)
 anchor('guard',side,'プロテクター・後',[817,312,165*s],out)
 anchor('two',side,'フレーム・上',[784,379,133*s],out)
 anchor('two',side,'フレーム・下',[682,570,130.05*s],out)
 anchor('stud',side,'差し込み突起',studPosition(s),out,'point')
 cockpit.lugs.forEach(([x,h,d],i)=>anchor('hook',side,['フック・前','フック・後'][i],[x,h,d*s],[-1,0,0],'point'))
 anchor('indicator',side,'ウインカー',[990,342,109*s],[0,1,0],'coupler')
}
// Estimated free connectors on the inboard side, clear of the fin tips.
anchor('reg','L','レギュレーター A',[910,361,-73],[0,1,0],'coupler')
anchor('reg','L','レギュレーター B',[948,361,-73],[0,1,0],'coupler')
tray.fixings.forEach(([x,h,d],i)=>anchor('both','C',['底面・前','底面・後'][i],[x,h,d],[0,-1,0]))
anchor('battery','C','黒 −',[440,215,39],[0,1,0],'terminal')
anchor('battery','C','赤 ＋',[440,215,-39],[0,1,0],'terminal')
anchors.push(...exteriorAnchors)
export function targets(step:Step,phase:Phase){
 if(step.clip?.parked!==undefined)return []
 const found=anchors.filter(a=>(a.motion===(step.motion==='fend-front-hole'?'fend-front':step.motion==='fend-chain-hole'?'fend-chain':step.motion==='fend-rear-hole'?'fend-rear':step.motion==='hookin'?'hook':step.motion==='seatback'?'seat':step.motion)
    ||step.motion==='rad'&&['low','high'].includes(a.motion))
   && (step.side==='B'||step.side==='C'||a.side===step.side||a.side==='C'))
 // Rear indicators reconnect with the hanger. The later powered check has no plug operation.
 if(phase==='on'&&step.motion==='tail-02')return []
 if(phase==='on'&&step.motion==='tail-06')return found.reverse()
 if(phase==='on'&&step.motion==='tail-07')return found.filter(a=>a.side==='R')
 // Left lugs are the same physical points in both phases. On installation
 // they precede the inner tip and its sleeve (workshop manual 16.22–23).
 if(phase==='on'&&step.motion==='tail-08')return anchors.filter(a=>a.motion==='tail-07'&&a.side==='L').reverse().concat(found.reverse())
 if(phase==='on'&&step.motion==='tail-03')return found.concat(anchors.filter(a=>a.motion==='tail-02'))
 return phase==='on'&&step.motion==='battery'?found.reverse():found
}
