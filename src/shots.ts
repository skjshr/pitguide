import type {Step,Point} from './types'
import {exteriorShots} from './exterior'

export const alias=(k:string)=>({'fend-chain-hole':'fend-chain','fend-rear-hole':'fend-rear','fend-front-hole':'fend-front',seatback:'seat',hookin:'hook'} as Record<string,string>)[k]||k
export type Shot={center:Point,dir:Point,span:number}
export const whole:Shot={center:[670,381,0],dir:[.55,.215,1],span:1480}

const shots:Record<string,Shot>={
 seat:{center:[439,168,0],dir:[-.57,1,.56],span:520},
 battery:{center:[458,209,0],dir:[-.25,1,.12],span:275},
 trim:{center:[888,224,0],dir:[-.45,1,.06],span:480},
 lift:{center:[937,201,0],dir:[-.2,1,.3],span:590},
 rad:{center:[957,459,0],dir:[1,.16,.35],span:670},
 high:{center:[1003,377,0],dir:[1,-.85,.20],span:545},
 low:{center:[938,556,0],dir:[1,-.32,.22],span:566},
 three:{center:[967,264,0],dir:[-.26,1,.07],span:540},
 both:{center:[801,629,0],dir:[0,-1,.45],span:370},
 guard:{center:[845,307,100],dir:[.26,.43,1],span:565},
 two:{center:[744,468,121],dir:[.25,.22,1],span:500},
 stud:{center:[850,478,128],dir:[-.88,.18,.41],span:129},
 hook:{center:[942,268,139],dir:[-.24,.25,1],span:292},
 indicator:{center:[937,341,150],dir:[-.46,.17,1],span:258},
 reg:{center:[929,355,73],dir:[-.18,.13,-1],span:135},
 mirror:{center:[1005,105,0],dir:[.72,.34,1],span:834},
 glass:{center:[1009,126,0],dir:[.48,.34,1],span:632},
 nose:{center:[1095,227,0],dir:[.74,.22,1],span:680},
 tail:{center:[306,184,0],dir:[-.58,.3,1],span:779},
 front:{center:[1060,426,0],dir:[.42,.24,1],span:680},
 rear:{center:[379,404,0],dir:[-.35,.39,-1],span:707},
 indy:{center:[1013,336,187],dir:[-1.48,.46,1],span:215},
 'cockpit-check':{center:[1110,229,0],dir:[1,.1,.04],span:598},
 final:{center:[1012,339,0],dir:[1,.09,.06],span:627}
}
export function focus(s:Step):Shot{
 const k=alias(s.motion)
 const key=k.startsWith('tail-')?'tail':k.startsWith('fend-front')?'front':/^(fend-|chain)/.test(k)?'rear':/sensor|rubber|loom/.test(k)?'nose':k
 const v=exteriorShots[k]||shots[key]||whole
 const sign=s.side==='L'?-1:1
 return {center:[v.center[0],v.center[1],v.center[2]*sign],dir:[v.dir[0],v.dir[1],v.dir[2]*sign],span:v.span}
}
