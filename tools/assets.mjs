// Only these source paths are copied. Never glob local references or render output.
import { stat } from 'node:fs/promises'

export const staticFiles = [
  'garage.html', 'hero.webp', 'locator.webp', 'index.html', 'cad.html', 'bench.css', 'mark.svg',
  'cad/body.bin', 'cad/index.json', 'cad/chassis.bin', 'cad/chassis-groups.json',
  'cad/fairing.glb', 'cad/detail.glb', 'cad/Daytona675R-reference.zip',
]
export const webFiles = [...staticFiles, 'bench.js', 'diagram.js', 'media.js']
export const offlineFiles = webFiles.filter(file =>
  file !== 'garage.html' && !file.endsWith('.zip'))
const videoFiles = ['media/chapters.json', 'media/off.mp4', 'media/on.mp4']

export async function publishedFiles() {
  const present = await Promise.all(videoFiles.map(async file => {
    try { return (await stat('out/' + file)).isFile() }
    catch (e) { if (e.code === 'ENOENT') return false; throw e }
  }))
  if (present.some(Boolean) && !present.every(Boolean)) throw new Error('Stage both videos and chapters.json together under out/media')
  return [...webFiles, 'sw.js', ...(present[0] ? [...videoFiles, 'media/preview.webp'] : [])].sort()
}
