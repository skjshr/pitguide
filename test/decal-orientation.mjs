// Verify the final textured pixels. A mirrored texture can have correct UVs
// after import yet reverse the printed word. In either exterior side view,
// the small red 675 must read under the right half of the dark DAYTONA mark.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

export function checkLettering(out, ffmpeg = process.env.FFMPEG ?? 'ffmpeg') {
  for (const [part, view] of [['upperR','right'], ['upperL','left']]) {
    const file = join(out, part, view + '.png')
    const result = spawnSync(ffmpeg, [
      '-v','error','-i',file,'-vf','scale=640:512,crop=232:104:204:192',
      '-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1',
    ])
    assert.equal(result.status, 0, String(result.stderr))
    const rgb = result.stdout
    assert.equal(rgb.length, 232 * 104 * 3)
    let text = 0, digits = 0, sumText = 0, sumDigits = 0
    for (let i = 0; i < rgb.length; i += 3) {
      const r = rgb[i], g = rgb[i + 1], b = rgb[i + 2], x = (i / 3) % 232
      if (r > g + 40 && r > b + 30) { digits++; sumDigits += x }
      else if (Math.max(r,g,b) < 83) { text++; sumText += x }
    }
    assert.ok(text > 180 && digits > 10, part + ': missing exterior lettering or digits')
    const offset = sumDigits/digits - sumText/text
    assert.ok(offset > 10, part + ': suspect mirrored decal, red offset ' + offset.toFixed(1))
  }
}
