export function animatePress(){
  const reduce=window.matchMedia('(prefers-reduced-motion: reduce)')
  document.addEventListener('pointerdown',e=>{
    const button=e.target.closest('button,.primary,a.brand,#cadOpen')
    if(!button||button.disabled||reduce.matches)return
    button.animate([{transform:'scale(1)'},{transform:'scale(.945)'},{transform:'scale(1)'}],{duration:220,easing:'cubic-bezier(.2,.85,.35,1)'})
  },{passive:true})
}
const icons={
 minus:'M5 12h14',plus:'M5 12h14M12 5v14',
 reset:'M3 11a9 9 0 1 1 2 7M3 4v7h7',
 expand:'M9 4H4v5M15 4h5v5M4 15v5h5M15 20h5v-5',
 collapse:'M4 9h5V4M15 4v5h5M4 15h5v5M15 20v-5h5'
}
export function mountControls(stage,view){
 const icon=key=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true"><path d="'+icons[key]+'"/></svg>'
 const buttons=stage.querySelector('[data-controls]')
 buttons.innerHTML=Object.entries({minus:'縮小',plus:'拡大',reset:'視点を戻す',expand:'全画面'}).map(([k,v])=>'<button title="'+v+'" aria-label="'+v+'" data-tool="'+k+'">'+icon(k)+'</button>').join('')
 const expand=buttons.querySelector('[data-tool="expand"]')
 function full(on){
  stage.classList.toggle('expanded',on)
  document.body.classList.toggle('expanded',on)
  expand.setAttribute('aria-label',on?'元の画面':'全画面')
  expand.innerHTML=icon(on?'collapse':'expand')
  view.redraw()
 }
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&stage.classList.contains('expanded'))full(false)})
 stage.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(!b)return
  if(b.dataset.view)view.moveView(b.dataset.view)
  if(b.dataset.tool==='plus')view.mag(1.25)
  if(b.dataset.tool==='minus')view.mag(.8)
  if(b.dataset.tool==='reset')view.reset()
  if(b.dataset.tool==='expand')full(!stage.classList.contains('expanded'))
 })
}
