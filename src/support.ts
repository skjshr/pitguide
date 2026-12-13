/** Draw a gloved hand supporting a panel from below.
 * (x, y) is the palm/fingertip contact line under the panel edge.
 * Width is the full icon width; its height is 0.62 × width.
 */
export function drawSupport(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  side: 'R' | 'L',
): void {
  if (!Number.isFinite(width) || width <= 0) return

  c.save()
  c.translate(x, y)
  // Shift the fingertips to the contact line, then compress only vertically
  // so the full silhouette stays within the 0.64 × width height budget.
  c.translate(0, 38 * 0.72 * width / 100)
  c.scale((side === 'L' ? -1 : 1) * width / 100, width * 0.72 / 100)
  c.lineJoin = 'round'
  c.lineCap = 'round'

  // Closed glove silhouette: fingertips reach the panel edge, with the thumb
  // and cuff making the palm-up support gesture legible at small sizes.
  c.beginPath()
  c.moveTo(-34, 1)
  c.lineTo(-37, -5)
  c.quadraticCurveTo(-40, -11, -36, -14)
  c.quadraticCurveTo(-32, -17, -28, -11)
  c.lineTo(-26, -20)
  c.quadraticCurveTo(-25, -26, -20, -26)
  c.quadraticCurveTo(-15, -26, -14, -20)
  c.lineTo(-13, -29)
  c.quadraticCurveTo(-12, -35, -7, -35)
  c.quadraticCurveTo(-2, -35, -1, -29)
  c.lineTo(0, -19)
  c.lineTo(2, -32)
  c.quadraticCurveTo(3, -38, 8, -37)
  c.quadraticCurveTo(13, -36, 13, -30)
  c.lineTo(12, -15)
  c.quadraticCurveTo(17, -22, 23, -25)
  c.quadraticCurveTo(29, -28, 32, -23)
  c.quadraticCurveTo(34, -19, 29, -14)
  c.lineTo(20, -5)
  c.quadraticCurveTo(17, 0, 17, 7)
  c.lineTo(19, 26)
  c.quadraticCurveTo(19, 33, 12, 36)
  c.lineTo(7, 38)
  c.lineTo(7, 49)
  c.lineTo(-25, 49)
  c.lineTo(-25, 38)
  c.quadraticCurveTo(-34, 32, -35, 22)
  c.lineTo(-37, 9)
  c.quadraticCurveTo(-38, 3, -34, 1)
  c.closePath()
  c.fillStyle = '#c83232'
  c.strokeStyle = '#17191c'
  c.lineWidth = 3.2
  c.fill()
  c.stroke()

  // White glove panels separate the fingers and show a padded palm rather
  // than a bare hand or an ambiguous red marker.
  c.beginPath()
  c.moveTo(-29, 1)
  c.quadraticCurveTo(-22, 5, -16, 1)
  c.moveTo(-13, -1)
  c.lineTo(-12, -19)
  c.moveTo(-1, -1)
  c.lineTo(0, -17)
  c.moveTo(11, -2)
  c.lineTo(11, -14)
  c.moveTo(-25, 14)
  c.quadraticCurveTo(-7, 8, 12, 14)
  c.quadraticCurveTo(16, 17, 12, 21)
  c.quadraticCurveTo(-5, 16, -23, 23)
  c.strokeStyle = '#fff'
  c.lineWidth = 2.5
  c.stroke()

  // Cuff edge and short wrist seam make the lower portion read as a glove.
  c.beginPath()
  c.moveTo(-25, 37)
  c.quadraticCurveTo(-9, 42, 7, 37)
  c.moveTo(-20, 45)
  c.lineTo(-20, 49)
  c.moveTo(2, 45)
  c.lineTo(2, 49)
  c.strokeStyle = '#fff'
  c.lineWidth = 2
  c.stroke()

  c.restore()
}
