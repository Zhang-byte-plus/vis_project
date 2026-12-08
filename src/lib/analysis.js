export const DATES = ['2020-12-21', '2020-12-22', '2020-12-23', '2020-12-24', '2020-12-25']
export const SLOTS = Array.from({ length: 8 }, (_, i) => `${String(6 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)
export const formatNumber = n => new Intl.NumberFormat('zh-CN').format(Math.round(n || 0))
export function timeLabel(minute) { return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(Math.floor(minute % 60)).padStart(2, '0')}` }
export function timestampLabel(minute) { const total=Math.round(minute*60);return `${String(Math.floor(total/3600)).padStart(2,'0')}:${String(Math.floor(total/60)%60).padStart(2,'0')}:${String(total%60).padStart(2,'0')}` }
export function inWindow(day, minute, filters) {
  return (filters.day === -1 || day === filters.day) && minute >= filters.start && minute < filters.end
}
export function analyze(data, filters) {
  const cells = data.cells.map(c => ({ ...c, out: 0, in: 0, net: 0 }))
  const byId = new Map(cells.map(c => [c.id, c]))
  const days = Array(5).fill(0), slots = Array(8).fill(0), heat = Array.from({ length: 5 }, () => Array(8).fill(0))
  const bikes = new Set(), od = new Map(), fenceCounts = new Map(), selected = []
  let duration = 0, distance = 0, parked = 0, checked = 0, total = 0
  for (const trip of data.trips) {
    const [day, start, end, origin, destination, bike, seconds, meters, fence] = trip
    const o = byId.get(origin), d = byId.get(destination)
    const regionMatches = filters.region === 'all' || o?.region === filters.region || d?.region === filters.region
    if (!regionMatches) continue
    if (inWindow(day, start, filters)) {
      total++; bikes.add(bike); duration += seconds; distance += meters
      if (o) { o.out++; o.net++ }
      selected.push(trip)
      days[day]++; const slot = Math.floor((start - 360) / 30)
      if (slot >= 0 && slot < 8) { slots[slot]++; heat[day][slot]++ }
      const key = `${origin}:${destination}`
      if (!od.has(key)) od.set(key, { origin, destination, count: 0 })
      od.get(key).count++
      if (fence !== null && fence !== undefined) { checked++; if (fence >= 0) { parked++; fenceCounts.set(fence, (fenceCounts.get(fence) || 0) + 1) } }
    }
    // Return events are filtered by their own timestamp, independently of pickup events.
    if (inWindow(day, end, filters) && d) { d.in++; d.net-- }
  }
  const dailyContext = Array(5).fill(0), slotContext = Array.from({ length: 5 }, () => Array(8).fill(0))
  for (const [day, minute, , origin, destination] of data.trips) {
    const o = byId.get(origin), d = byId.get(destination)
    if (filters.region !== 'all' && o?.region !== filters.region && d?.region !== filters.region) continue
    const slot = Math.floor((minute - 360) / 30)
    if (slot >= 0 && slot < 8) slotContext[day][slot]++
    if (minute >= filters.start && minute < filters.end) dailyContext[day]++
  }
  return { total, bikes: bikes.size, duration: total ? duration / total / 60 : 0, distance: total ? distance / total / 1000 : 0,
    days, slots, heat, dailyContext, slotContext, cells, selected, od: [...od.values()].sort((a,b) => b.count-a.count),
    fenceCounts: [...fenceCounts].map(([index,count]) => ({ index, count, ...data.fences[index] })).sort((a,b)=>b.count-a.count),
    parkingRate: checked ? parked / checked : null, checked, parked }
}
export function downloadFile(name, content, type = 'application/json') {
  const url = URL.createObjectURL(new Blob(['\uFEFF', content], { type: `${type};charset=utf-8` }))
  const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}
