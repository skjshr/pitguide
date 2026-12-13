(function () {
  'use strict'

  const finitePoint = point => Array.isArray(point) && point.length === 2 &&
    Number.isFinite(point[0]) && Number.isFinite(point[1])
  const distance2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2
  const orient = (a, b, c) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  const onSegment = (a, b, p, eps) =>
    Math.abs(orient(a, b, p)) <= eps &&
    p[0] >= Math.min(a[0], b[0]) - eps && p[0] <= Math.max(a[0], b[0]) + eps &&
    p[1] >= Math.min(a[1], b[1]) - eps && p[1] <= Math.max(a[1], b[1]) + eps
  const intersects = (a, b, c, d, eps) => {
    const abC = orient(a, b, c), abD = orient(a, b, d)
    const cdA = orient(c, d, a), cdB = orient(c, d, b)
    if (((abC > eps && abD < -eps) || (abC < -eps && abD > eps)) &&
        ((cdA > eps && cdB < -eps) || (cdA < -eps && cdB > eps))) return true
    return (Math.abs(abC) <= eps && onSegment(a, b, c, eps)) ||
      (Math.abs(abD) <= eps && onSegment(a, b, d, eps)) ||
      (Math.abs(cdA) <= eps && onSegment(c, d, a, eps)) ||
      (Math.abs(cdB) <= eps && onSegment(c, d, b, eps))
  }
  const pointInPolygon = (point, polygon) => {
    let inside = false
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[j], b = polygon[i]
      if (onSegment(a, b, point, 1e-8)) return false
      if ((a[1] > point[1]) !== (b[1] > point[1]) &&
          point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) {
        inside = !inside
      }
    }
    return inside
  }

  function check(obj) {
    const problems = []
    const fail = message => problems.push(message)
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return ['データはオブジェクトで指定してください']
    }
    if (typeof obj.part !== 'string' || !obj.part.trim()) fail('純正品番を入力してください')
    if (!Array.isArray(obj.size) || obj.size.length !== 2 ||
        !obj.size.every(Number.isFinite) || obj.size[0] <= 0 || obj.size[1] <= 0) {
      fail('sizeは幅・高さが正の有限数である2要素配列にしてください')
    }
    const validSize = Array.isArray(obj.size) && obj.size.length === 2 &&
      obj.size.every(Number.isFinite) && obj.size[0] > 0 && obj.size[1] > 0
    const arrays = [['bores', 2], ['outline', 3], ['crease', 0]]
    for (const [key, min] of arrays) {
      const points = obj[key]
      if (!Array.isArray(points) || points.length < min || (key === 'bores' && points.length !== 2)) {
        fail(`${key}は${key === 'bores' ? '2点' : `${min}点以上`}で指定してください`)
        continue
      }
      if (key === 'crease' && points.length === 0) continue
      if (key === 'crease' && points.length === 1) fail('creaseは空または2点以上にしてください')
      for (let i = 0; i < points.length; i++) {
        const p = points[i]
        if (!finitePoint(p)) {
          fail(`${key}[${i}]は有限な[x,y]座標にしてください`)
          continue
        }
        if (validSize && (p[0] < 0 || p[1] < 0 || p[0] >= obj.size[0] || p[1] >= obj.size[1])) {
          fail(`${key}[${i}]が画像範囲外です`)
        }
        const nextIndex = i + 1 < points.length ? i + 1 : key === 'outline' ? 0 : -1
        const next = nextIndex >= 0 ? points[nextIndex] : null
        if (finitePoint(next) && distance2(p, next) <= 1e-12) {
          fail(`${key}[${i}]と隣接点が重複しています`)
        }
      }
    }
    if (Array.isArray(obj.bores) && obj.bores.length === 2 &&
        obj.bores.every(finitePoint) && distance2(obj.bores[0], obj.bores[1]) <= 1) {
      fail('基準穴の2点が近すぎます（1画素以内）')
    }
    if (Array.isArray(obj.outline) && obj.outline.length >= 3 && obj.outline.every(finitePoint)) {
      const n = obj.outline.length
      const area2 = obj.outline.reduce((sum, p, i) => {
        const q = obj.outline[(i + 1) % n]
        return sum + p[0] * q[1] - q[0] * p[1]
      }, 0)
      if (Math.abs(area2) <= 1e-8) fail('outlineの面積がありません')
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          if (j === i + 1 || (i === 0 && j === n - 1)) continue
          if (intersects(obj.outline[i], obj.outline[(i + 1) % n],
            obj.outline[j], obj.outline[(j + 1) % n], 1e-8)) {
            fail(`outlineの辺${i}と${j}が交差しています`)
            return problems
          }
        }
      }
      if (Array.isArray(obj.bores) && obj.bores.length === 2 && obj.bores.every(finitePoint)) {
        for (let i = 0; i < 2; i++) {
          if (!pointInPolygon(obj.bores[i], obj.outline)) fail(`bores[${i}]がoutlineの内側にありません`)
        }
      }
    }
    return problems
  }

  function closest(points, point, closed) {
    if (!Array.isArray(points) || points.length <= 1 || !finitePoint(point)) {
      return Array.isArray(points) ? points.length : 0
    }
    let bestIndex = points.length
    let bestDistance = Infinity
    const count = closed ? points.length : points.length - 1
    for (let i = 0; i < count; i++) {
      const a = points[i], b = points[(i + 1) % points.length]
      if (!finitePoint(a) || !finitePoint(b)) continue
      const dx = b[0] - a[0], dy = b[1] - a[1]
      const length2 = dx * dx + dy * dy
      const t = length2 ? Math.max(0, Math.min(1,
        ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / length2)) : 0
      const ex = point[0] - (a[0] + t * dx), ey = point[1] - (a[1] + t * dy)
      const d2 = ex * ex + ey * ey
      if (d2 < bestDistance) {
        bestDistance = d2
        bestIndex = closed && i === points.length - 1 ? points.length : i + 1
      }
    }
    return bestIndex
  }

  function register(bores, target) {
    if (!Array.isArray(bores) || bores.length !== 2 || !bores.every(finitePoint) ||
        !Array.isArray(target) || target.length !== 2 || !target.every(finitePoint)) {
      throw new TypeError('registerには有限な基準点2組を指定してください')
    }
    const ax = bores[1][0] - bores[0][0], ay = bores[1][1] - bores[0][1]
    const bx = target[1][0] - target[0][0], by = target[1][1] - target[0][1]
    const sourceLength = Math.hypot(ax, ay), targetLength = Math.hypot(bx, by)
    if (sourceLength <= 1e-12 || targetLength <= 1e-12) {
      throw new RangeError('registerの基準点は互いに離して指定してください')
    }
    const scale = targetLength / sourceLength
    const cos = (ax * bx + ay * by) / (sourceLength * targetLength)
    const sin = (ax * by - ay * bx) / (sourceLength * targetLength)
    const [sx, sy] = bores[0], [tx, ty] = target[0]
    return ([x, y]) => {
      const dx = x - sx, dy = y - sy
      return [tx + scale * (cos * dx - sin * dy), ty + scale * (sin * dx + cos * dy)]
    }
  }

  window.traceGeometry = { check, closest, register }
})()
