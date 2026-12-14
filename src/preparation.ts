import type { Guide, Phase } from './types'
import source from '../vehicles/daytona-675r-2014/preparation.json'

type PreparationNotes = {
  tools: string[]
  checks: string[]
  conditions: string[]
  filmNotice?: Partial<Record<Phase,string>>
}

const notes = source as Record<string, PreparationNotes>

const sideName = (side: Guide['on'][number]['side']): string => ({
  R: '右', L: '左', B: '左右', C: '中央',
}[side])

const escapeHtml = (value: string): string => {
  const entities: Record<string, string> = {
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }
  return value.replace(/[&<>"']/g, char => entities[char] ?? char)
}

const list = (items: string[]): string =>
  '<ul>' + items.map(item => '<li>' + escapeHtml(item) + '</li>').join('') + '</ul>'

export function preparation(guide: Guide): string {
  const info = notes[guide.key] ?? {
    tools: ['固定具の頭に合う工具。サイズ・形状は推測しない。', '部品を分けるトレー、小袋、保護布。'],
    checks: ['対象部位・左右・固定具を現物と工程本文で確認する。'],
    conditions: ['資料に指定がない工具寸法や締付値を推測しない。現物が説明と異なる場合は中止する。'],
  }
  const torqueRows = guide.on.flatMap((step, index) => step.torque ? [
    '<div class="torque-row"><span>' + escapeHtml(
      '取付 ' + String(index + 1).padStart(2, '0') + '　' + sideName(step.side) + '　' + step.title + '（' + step.loc + '）',
    ) + '</span><strong>' + escapeHtml(step.torque) + '</strong><small>' + escapeHtml('注意：' + step.note + '　出典：' + step.ref) + '</small></div>',
  ] : []).join('')
  const torqueSection = torqueRows
    ? '<h3>取り付け時の指定トルク</h3><div class="torque-list">' + torqueRows + '</div>'
    : '<h3>取り付け時の指定トルク</h3><p>資料に指定値なし。</p>'

  return '<div class="preparation">' +
    '<p class="preparation-guide"><strong>' + escapeHtml(guide.name) + '</strong></p>' +
    '<h3>先にそろえるもの</h3>' + list(info.tools) +
    '<h3>作業前に確認</h3>' + list(info.checks) +
    torqueSection +
    '<h3>条件・中止の目安</h3>' + list(info.conditions) +
    '</div>'
}

export function filmPreparation(guide: Guide, phase: Phase): string {
  const info = notes[guide.key]
  const prompt = info?.filmNotice?.[phase]
  const notice = prompt
    ? '<p class="film-preflight" role="note"><strong>再生前に確認</strong><span>' + escapeHtml(prompt) + '</span></p>'
    : ''
  return '<section class="film-preparation" aria-label="作業前の準備と中止条件">' + notice +
    '<details class="film-prep-details"><summary>準備・中止条件</summary>' + preparation(guide) + '</details>' +
    '</section>'
}
