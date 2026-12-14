// This six-second check illustrates observable states, not flasher timing.
export function rearCheck(time: number) {
  const label = time < .17 ? '尾灯・番号灯は現車で' : time < .33 ? 'ブレーキで増光' :
    time < .40 ? '離して元の明るさへ' : time < .66 ? '右ウインカーを確認' :
    time < .92 ? '左ウインカーを確認' : '電源を切る'
  const side = time >= .40 && time < .66 ? 'R' : time >= .66 && time < .92 ? 'L' : ''
  const elapsed = time - (side === 'R' ? .40 : .66)
  const pulse = elapsed < .112 || (elapsed >= .158 && elapsed < .25)
  return { label, side: pulse ? side : '', tail: time < .92, brake: time >= .17 && time < .33 }
}
