// Times are original UTC+8 seconds since local midnight, not Unix timestamps.
export function replayTracks(tracks, filters, limit = 900) {
  const eligible = tracks.filter(t => Array.isArray(t.times) && t.times.length === t.points.length &&
    (filters.day === -1 || filters.day === t.day) &&
    (filters.region === 'all' || filters.region === t.region) &&
    t.times[0] < filters.end * 60 && t.times.at(-1) >= filters.start * 60)
  if (eligible.length <= limit) return eligible
  return Array.from({length:limit}, (_,i) => eligible[Math.floor(i * eligible.length / limit)])
}
export function positionAt(track, time) {
  const times = track.times
  if (!times?.length || time < times[0] || time > times.at(-1)) return null
  let lo = 0, hi = times.length - 1
  while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (times[mid] <= time) lo = mid; else hi = mid - 1 }
  if (lo === times.length - 1) return track.points[lo]
  const fraction = (time - times[lo]) / (times[lo + 1] - times[lo])
  const a = track.points[lo], b = track.points[lo + 1]
  return [a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction]
}
export function advanceReplay(time, elapsedSeconds, rate, startMinute, endMinute) {
  const start = startMinute * 60, span = (endMinute - startMinute) * 60
  if (span <= 0) return start
  return start + ((time - start + Math.max(0,elapsedSeconds) * rate) % span + span) % span
}
