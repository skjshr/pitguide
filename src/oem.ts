import mouldings from '../vehicles/daytona-675r-2014/mouldings.json'
import records from '../vehicles/daytona-675r-2014/oem.json'
import {catalog, phaseText, sideText, vehicle} from './catalog/vehicle'
import type {Part} from './catalog/parts'
import type {Side} from './types'
import {button} from './icons'

const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/×/g,'x').replace(/[\s‐‑−–—-]/gu,'')
const guides=catalog()
const rows=records.map(record=>{
 const side=record.side==='U'?'位置未確認':sideText[record.side as Side]
 const guide=guides.find(g=>g.key===record.guide)??guides.find(g=>g.benchAfter&&g.off.some(s=>s.partNo===record.number))
 const names=normalize([record.number,record.name,record.name.replace('フェアリング','カウル'),side,guide?.name,record.note].join(' '))
 return {record,side,guide,names}
})

export function lookup(element:HTMLElement, query:string, parts:Part[]){
 const input=element.querySelector<HTMLInputElement>('#number-search')!
 const vin=element.querySelector<HTMLInputElement>('#oem-vin')!
 const count=element.querySelector<HTMLElement>('#oem-count')!
 const results=element.querySelector<HTMLElement>('#oem-list')!
 const byId=new Map(parts.map(p=>[p.id,p]))
 function update(){
  const terms=input.value.trim().split(/\s+/u).map(normalize).filter(Boolean)
  const serial=vin.value.normalize('NFKC').trim()
  results.replaceChildren()
  if(serial&&(!/^\d{6}$/.test(serial)||Number(serial)<vehicle.vin)){
   count.textContent='対象範囲　VIN '+vehicle.vin+' 以降'
   results.textContent=/^\d{6}$/.test(serial)?'この車台番号は対象外です。':'VINの末尾を数字6桁で入力してください。'
   return
  }
  // A casting stamp identifies a photographed shell, never a sellable
  // SKU. Surface candidates for that location with the usual VIN limits.
  const marking=mouldings.find(m=>terms.some(t=>t===m.mark||t==='t'+m.mark))
  const keywords=marking?terms.filter(t=>t!==marking.mark&&t!=='t'+marking.mark):terms
  const matches=rows.filter(({record,names})=>
   (!marking||record.pieces.some(id=>id===marking.piece))&&
   keywords.every(t=>names.includes(t))&&(!serial||(
    Number(serial)>=(record.vinFrom??vehicle.vin)&&Number(serial)<=(record.vinTo??Infinity)
   )))
  // Notes mention adjacent parts too. Put the requested part ahead of
  // those cross-references while preserving VIN and casting filters.
  if(!marking&&terms.length===1){
   const exact=matches.findIndex(({record})=>normalize(record.number)===terms[0])
   if(exact>0)matches.unshift(...matches.splice(exact,1))
  }
  count.textContent=matches.length+' 件　/　'+vehicle.year+' 年式　VIN '+(serial||vehicle.vin+' 以降')
  if(marking){
   const note=document.createElement('p')
   note.className='moulding-note'
   note.textContent='裏面刻印 '+marking.mark+' は'+marking.label+'の写真で確認。注文品番は刻印だけでは確定できません。'
    +(matches.length?'下の候補は同じ部位です。VINと塗色を照合してください。':'VINと検索条件に合う候補がありません。')
   results.append(note)
  }
  if(!matches.length){
   if(!marking)results.textContent='登録済みの品番に一致しません。番号の一部や部品名で検索できます。'
   return
  }
  for(const {record,side,guide} of matches){
   const item=document.createElement('article')
   item.dataset.number=record.number
   item.innerHTML='<div class="oem-number"><b></b><small></small></div><h3></h3><p></p><div class="oem-links"></div>'
   item.querySelector('b')!.textContent=record.number
   item.querySelector('small')!.textContent=side
   item.querySelector('h3')!.textContent=record.name
   item.querySelector('p')!.textContent=record.note
   const links=item.querySelector('.oem-links')!
   // Only show a step when that step itself names this part. Sharing a
   // guide or an assembly does not establish a fastener's position.
   if(guide){
    const refs=(['off','on'] as const).flatMap(phase=>guide[phase].flatMap((step,i)=>
     step.partNo===record.number?[{label:phaseText[phase]+' '+(i+1),title:step.title}]:[]))
    if(refs.length){
     const detail=document.createElement('details')
     detail.className='oem-steps'
     const summary=document.createElement('summary')
     summary.textContent='この品番を使う工程（'+refs.length+'件）'
     detail.append(summary)
     for(const ref of refs){
      const row=document.createElement('div')
      const label=document.createElement('b')
      label.textContent=ref.label
      row.append(label,ref.title)
      detail.append(row)
     }
     links.before(detail)
    }
   }
   // Resolve a detached part directly from the course master. This works
   // before WebGL starts and on the release that has no separate CAD page.
   if(guide?.benchAfter){
    for(const phase of ['off','on'] as const){
     const row=guide[phase].find(s=>s.partNo===record.number&&s.side===record.side)
     if(!row)continue
     const action=document.createElement('button')
     action.type='button'
     action.className='oem-step-link'
     Object.assign(action.dataset,{action:'oem-step',guide:guide.key,phase,step:row.id,side:row.side})
     action.textContent=row.title+'（カウル取り外し後）'
     links.append(action)
    }
   }
   for(const id of record.pieces){
    const piece=byId.get(id)
    if(!piece)continue
    // Indicator cards can open the side-selectable lamp-only inspection
    // steps. Derive the selected side from the catalog piece, and the step
    // IDs from the guide master so the left/right mapping stays data-led.
    if(guide?.key==='indicator'&&(piece.side==='R'||piece.side==='L')){
     for(const phase of ['off','on'] as const){
      const step=guide[phase].find(s=>s.selectSide&&s.motion==='indy')
      if(!step)continue
      const action=document.createElement('button')
      action.type='button'
      action.className='oem-step-link'
      action.dataset.action='oem-step'
      action.dataset.guide=guide.key
      action.dataset.phase=phase
      action.dataset.step=step.id
      action.dataset.side=piece.side
      action.textContent='前'+sideText[piece.side]+'灯体（カウル取り外し後）　'+phaseText[phase]+'工程へ'
      links.append(action)
     }
    }
    const link=document.createElement('a')
    link.href='cad.html?'+new URLSearchParams({part:piece.key,side:piece.side,piece:id})
    link.textContent='3D　'+piece.label
    links.append(link)
   }
   if(guide&&!guide.benchAfter)links.insertAdjacentHTML('beforeend',button('oem-guide',guide.name+'の手順','book','',guide.key))
   const source=document.createElement('a')
   source.href=record.source
   source.target='_blank'
   source.rel='noopener noreferrer'
   source.textContent='部品表 ↗'
   source.setAttribute('aria-label',record.number+' の部品表を新しいタブで開く')
   links.append(source)
   results.append(item)
  }
 }
 input.value=query
 vin.oninput=update
 input.oninput=update
 update()
 if(!query)input.focus({preventScroll:true})
}
