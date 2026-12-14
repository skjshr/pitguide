type Phase = 'off' | 'on'
type LastVisit = { guide: string; phase: Phase; step: string }

type VehicleState = {
  last: LastVisit | null
  done: Record<string, boolean>
  notes: Record<string, string>
}

type SavedData = {
  version: 1
  vehicles: Record<string, VehicleState>
}

const STORAGE_KEY = 'pitguide.progress.v1'

const emptyVehicle = (): VehicleState => ({
  last: null,
  done: Object.create(null) as Record<string, boolean>,
  notes: Object.create(null) as Record<string, string>,
})

const emptyData = (): SavedData => ({
  version: 1,
  vehicles: Object.create(null) as Record<string, VehicleState>,
})

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const cleanStringMap = (value: unknown, kind: 'boolean' | 'string'): Record<string, boolean | string> => {
  const result: Record<string, boolean | string> = Object.create(null) as Record<string, boolean | string>
  if (!isObject(value)) return result
  for (const [key, item] of Object.entries(value)) {
    if (kind === 'boolean' && typeof item === 'boolean') result[key] = item
    if (kind === 'string' && typeof item === 'string') result[key] = item
  }
  return result
}

const readVehicle = (value: unknown): VehicleState => {
  if (!isObject(value)) return emptyVehicle()
  const rawLast = value.last
  let last: LastVisit | null = null
  if (isObject(rawLast) && typeof rawLast.guide === 'string' &&
      (rawLast.phase === 'off' || rawLast.phase === 'on') && typeof rawLast.step === 'string') {
    last = { guide: rawLast.guide, phase: rawLast.phase, step: rawLast.step }
  }
  return {
    last,
    done: cleanStringMap(value.done, 'boolean') as Record<string, boolean>,
    notes: cleanStringMap(value.notes, 'string') as Record<string, string>,
  }
}

const parseData = (raw: string | null): SavedData | null => {
  if (raw === null) return emptyData()
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isObject(parsed) || parsed.version !== 1 || !isObject(parsed.vehicles)) return null
    const data = emptyData()
    for (const [vehicleId, vehicle] of Object.entries(parsed.vehicles)) {
      data.vehicles[vehicleId] = readVehicle(vehicle)
    }
    return data
  } catch {
    return null
  }
}

const getStorage = (): Storage | null => {
  try {
    return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage
  } catch {
    return null
  }
}

export function progress(vehicleId: string, resolveStep?: (guide: string, phase: Phase, id: string) => string) {
  const memory = emptyVehicle()
  let storageAvailable = false
  let persistenceDirty = false
  // A step renders many completion flags and notes. Parse a given snapshot
  // once while still noticing writes made in a second tab.
  let lastRead: string | undefined

  const load = (): VehicleState => {
    if (persistenceDirty) {
      save()
      return memory
    }
    const storage = getStorage()
    if (!storage) {
      storageAvailable = false
      return memory
    }
    try {
      const raw = storage.getItem(STORAGE_KEY)
      if (raw === lastRead && storageAvailable) return memory
      const data = parseData(raw)
      if (!data) {
        storageAvailable = false
        persistenceDirty = true
        return memory
      }
      storageAvailable = true
      lastRead = raw ?? undefined
      const stored = data.vehicles[vehicleId]
      if (!stored) return memory
      if (resolveStep) {
        const last = stored.last
        if (last) last.step = resolveStep(last.guide, last.phase, last.step)
        for (const oldKey of Object.keys(stored.done)) {
          const [guide, phase, step, ...suffix] = oldKey.split('/')
          if (!step || (phase !== 'off' && phase !== 'on')) continue
          const next = resolveStep(guide, phase, step)
          if (next === step) continue
          const key = [guide, phase, next, ...suffix].join('/')
          stored.done[key] ??= stored.done[oldKey]
          delete stored.done[oldKey]
        }
      }
      memory.last = stored.last
      memory.done = stored.done
      memory.notes = stored.notes
      return memory
    } catch {
      storageAvailable = false
      persistenceDirty = true
      return memory
    }
  }

  const save = (): void => {
    const storage = getStorage()
    if (!storage) {
      storageAvailable = false
      persistenceDirty = true
      return
    }
    try {
      const data = parseData(storage.getItem(STORAGE_KEY))
      if (!data) {
        storageAvailable = false
        persistenceDirty = true
        return
      }
      data.vehicles[vehicleId] = {
        last: memory.last,
        done: { ...memory.done },
        notes: { ...memory.notes },
      }
      const encoded = JSON.stringify(data)
      storage.setItem(STORAGE_KEY, encoded)
      lastRead = encoded
      storageAvailable = true
      persistenceDirty = false
    } catch {
      storageAvailable = false
      persistenceDirty = true
    }
  }

  const current = (): VehicleState => load()

  return {
    get last(): LastVisit | null {
      const value = current().last
      return value ? { ...value } : null
    },

    visit(guide: string, phase: Phase, step: string): void {
      current()
      memory.last = { guide, phase, step }
      save()
    },

    has(key: string): boolean {
      return current().done[key] === true
    },

    mark(key: string, done: boolean): void {
      current().done[key] = done
      save()
    },

    note(key: string): string {
      return current().notes[key] ?? ''
    },

    notes(): Readonly<Record<string, string>> {
      return { ...current().notes }
    },

    record(key: string, value: string): void {
      current().notes[key] = value
      save()
    },

    get available(): boolean {
      load()
      return storageAvailable
    },
  }
}
