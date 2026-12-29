import { ACC_CAR_OPTIONS } from '~/constants/accCatalog'
import { getCarCategory } from '~/utils/telemetryFormat'
import type { Time } from './accLapMinima'
export { extractTimes, grips, type Time } from './accLapMinima'

const categories = new Map<string, string>()
for (const model of ACC_CAR_OPTIONS) {
  categories.set(model.id.toLowerCase(), model.category.toUpperCase())
  categories.set(model.name.toLowerCase(), model.category.toUpperCase())
}

export function rankingCategory(car: string) {
  return categories.get(car.trim().toLowerCase()) ?? getCarCategory(car)
}

export function rankTimes(times: Time[], category: string, car: string, grip: string, categoryOf: (car: string) => string = rankingCategory) {
  const best = new Map<string, Time>()
  for (const row of times) {
    if ((category && categoryOf(row.car) !== category) || (car && car !== row.car)) continue
    if (grip === 'dry' ? !row.dry : grip && row.grip !== grip) continue
    if (row.ms < (best.get(row.uid)?.ms ?? Infinity)) best.set(row.uid, row)
  }
  const sorted = [...best.values()].sort((a,b) => a.ms - b.ms || a.uid.localeCompare(b.uid))
  let rank = 0
  return sorted.map((row,i) => {
    if (row.ms !== sorted[i-1]?.ms) rank = i + 1
    return { ...row, rank, gap: row.ms - sorted[0]!.ms, next: rank > 1 ? row.ms - sorted[rank-2]!.ms : 0 }
  })
}

export function monthDays(date: Date) {
  const y = date.getFullYear(), m = date.getMonth()
  const offset = (new Date(y,m,1).getDay() + 6) % 7
  const count = new Date(y,m+1,0).getDate()
  return Array.from({ length: Math.ceil((offset+count)/7)*7 }, (_,i) =>
    i < offset || i >= offset+count ? null : new Date(y,m,i-offset+1))
}

export function countdown(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  const days = Math.floor(seconds/86400)
  return (days ? days+'d ' : '') + [Math.floor(seconds/3600)%24, Math.floor(seconds/60)%60, seconds%60]
    .map(n => String(n).padStart(2,'0')).join(':')
}
