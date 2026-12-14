import {anchors, catalog, fieldMarks, sideText, targets} from './catalog/vehicle'
import type {Anchor} from './catalog/vehicle'
import {icon} from './icons'

type Notes = Readonly<Record<string, string>>
const recordable = (item: Anchor) => ['screw', 'rivet', 'terminal', 'nut'].includes(item.kind)
const location = (item: Anchor) => sideText[item.side]+' '+item.label

// The display order can reverse (battery) or split by side (upper edge).
// Only the anchor key, never the current callout number, identifies a note.
export function traySummary(items: Anchor[]) {
  if (!items.some(recordable)) return ''
  return '<div class="step-tray"><button data-action="step-tray" aria-haspopup="dialog">'+
    icon('tray')+'<span></span>'+icon('down')+'</button><ul></ul></div>'
}

export function recall(root: HTMLElement, items: Anchor[], notes: Notes) {
  const host = root.querySelector<HTMLElement>('.step-tray')
  if (!host) return
  const rows = host.querySelector('ul')!
  rows.replaceChildren()
  items.forEach((item, index) => {
    const text = notes[item.key]?.trim()
    if (!recordable(item) || !text) return
    const row = document.createElement('li')
    const number = document.createElement('b')
    number.textContent = String(index+1)
    const value = document.createElement('span')
    value.textContent = text
    row.append(number,location(item),value)
    rows.append(row)
  })
  host.querySelector('button span')!.textContent = rows.childElementCount
    ? '保管メモ　'+rows.childElementCount+'件を編集'
    : '長さ・保管場所を記録'
}

export function trayContent(items: Anchor[], notes: Notes, working: boolean, canZoom: boolean) {
  const current = items.filter(recordable)
  const visible = new Set(catalog().flatMap(guide =>
    (['off','on'] as const).flatMap(phase => guide[phase].flatMap(step => targets(step,phase)))))
  const others = anchors.filter(item => recordable(item) && !current.includes(item))
  const saved = others.filter(item => notes[item.key]?.trim())
  const empty = others.filter(item => visible.has(item) && !notes[item.key]?.trim())
  function fields(list: Anchor[]) {
    return list.map(item => {
      const index = items.indexOf(item)
      const mark = fieldMarks.get(item.key)
      const ticket = mark ? '<span class="field-mark">記録票 '+mark+'</span>' : ''
      const label = (index<0 ? '' : '<b>'+(index+1)+'</b>')+location(item)+ticket
      const zoom = index>=0 && canZoom
        ? '<button data-action="tray-focus" data-value="'+index+'" aria-label="'+location(item)+'を3Dで見る">'+icon('zoomIn')+'3D</button>' : ''
      return '<div class="note"><label for="note-'+item.key+'">'+label+'</label>'+zoom+
        '<input id="note-'+item.key+'" data-key="'+item.key+'" maxlength="200" autocomplete="off" placeholder="例　短いねじ・右の袋"></div>'
    }).join('')
  }
  return '<p class="tray-hint">長さ・色・保管先をこの端末に保存。取り付け時も元の位置にメモが出ます。</p>'+
    (working ? (current.length ? '<h3>この工程の固定具</h3><div class="tray-current">'+fields(current)+'</div>' :
      '<p>この工程に記録対象の固定具はありません。</p>') : '')+
    (saved.length ? '<h3>'+(current.length?'ほかの':'')+'記録済みの固定具（'+saved.length+'）</h3>'+fields(saved) : '')+
    (empty.length ? '<details><summary>'+(working||saved.length?'その他の固定具':'全固定具')+'（'+empty.length+'）</summary>'+fields(empty)+'</details>' : '')
}
