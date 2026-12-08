// Unsampled source GPS, stored as typed arrays rather than millions of JS objects.
export function decodeFullTrackChunk(buffer, expected) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 32) throw Error('全量 GPS 文件不完整')
  const h = new DataView(buffer)
  const [magic, version, count, paths, timeOffset, regionOffset, startOffset, day] =
    Array.from({length:8}, (_, i) => h.getUint32(i * 4, true))
  if (magic !== 0x31545043 || version !== 1 || timeOffset !== 32 + count * 12 ||
      regionOffset !== timeOffset + count * 4 || startOffset !== Math.ceil((regionOffset + count) / 4) * 4 ||
      buffer.byteLength !== startOffset + (paths + 1) * 4 ||
      (expected && (count !== expected.points || paths !== expected.paths || day !== expected.day || buffer.byteLength !== expected.bytes))) {
    throw Error('全量 GPS 文件版本或记录数不匹配')
  }
  const result = {day, count, positions:new Float32Array(buffer,32,count*3),
    times:new Float32Array(buffer,timeOffset,count), regions:new Uint8Array(buffer,regionOffset,count),
    starts:new Uint32Array(buffer,startOffset,paths+1)}
  if (result.starts[0] !== 0 || result.starts[paths] !== count) throw Error('全量 GPS 路径索引不完整')
  return result
}

export function filterFullTrackChunk(chunk, filters, regionIds) {
  if (filters.day !== -1 && filters.day !== chunk.day) return null
  const start = filters.start * 60 - 21600, end = filters.end * 60 - 21600
  const region = filters.region === 'all' ? -1 : regionIds.indexOf(filters.region)
  // Include the source's final 10:00 endpoint, so "全时段" truly covers every record.
  const selected = i => chunk.times[i] >= start && (chunk.times[i] < end || end === 14400 && chunk.times[i] === end) &&
    (filters.region === 'all' || chunk.regions[i] === region)
  if (start === 0 && end === 14400 && filters.region === 'all') return chunk
  let count = 0
  for (let i=0;i<chunk.count;i++) if (selected(i)) count++
  const positions = new Float32Array(count * 3), times = new Float32Array(count), starts = []
  let cursor = 0
  for (let p=0;p<chunk.starts.length-1;p++) {
    let connected = false
    for (let i=chunk.starts[p];i<chunk.starts[p+1];i++) {
      if (!selected(i)) {connected=false;continue}
      if (!connected) starts.push(cursor)
      positions.set(chunk.positions.subarray(i*3,i*3+3),cursor*3)
      times[cursor]=chunk.times[i]
      cursor++; connected=true
    }
  }
  starts.push(count)
  return {day:chunk.day,count,positions,times,starts:Uint32Array.from(starts)}
}

// Select every edge intersecting a time interval, including its two observed endpoints.
// This is temporal culling, not sampling: no edge visible in the replay trail is omitted.
export function fullReplayWindow(chunk, start, end) {
  const ranges=[]
  let count=0
  for(let p=0;p<chunk.starts.length-1;p++) {
    const first=chunk.starts[p],last=chunk.starts[p+1]-1
    if(chunk.times[first]>end||chunk.times[last]<start)continue
    let lo=first,hi=last
    while(lo<hi){const mid=(lo+hi)>>>1;if(chunk.times[mid]<start)lo=mid+1;else hi=mid}
    const a=lo>first?lo-1:first
    lo=first;hi=last
    while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(chunk.times[mid]>end)hi=mid-1;else lo=mid}
    const b=lo<last?lo+1:last
    ranges.push([a,b]);count+=b-a+1
  }
  const positions=new Float32Array(count*3),times=new Float32Array(count),starts=new Uint32Array(ranges.length+1)
  let offset=0
  ranges.forEach(([a,b],p)=>{
    starts[p]=offset
    positions.set(chunk.positions.subarray(a*3,(b+1)*3),offset*3)
    times.set(chunk.times.subarray(a,b+1),offset)
    offset+=b-a+1
  })
  starts[ranges.length]=count
  return {day:chunk.day,count,positions,times,starts}
}

// Interpolate every active continuous segment. No maximum number of heads is applied.
export function fullReplayHeads(chunk, time) {
  const active=[]
  for(let p=0;p<chunk.starts.length-1;p++){
    const first=chunk.starts[p],last=chunk.starts[p+1]-1
    if(time<chunk.times[first]||time>chunk.times[last]+(first===last?1:0))continue
    let lo=first,hi=last
    while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(chunk.times[mid]<=time)lo=mid;else hi=mid-1}
    active.push([lo,Math.min(lo+1,last)])
  }
  const positions=new Float32Array(active.length*3)
  active.forEach(([a,b],index)=>{
    const fraction=a===b?0:(time-chunk.times[a])/(chunk.times[b]-chunk.times[a])
    for(let axis=0;axis<3;axis++)positions[index*3+axis]=chunk.positions[a*3+axis]+(chunk.positions[b*3+axis]-chunk.positions[a*3+axis])*fraction
  })
  return {count:active.length,positions}
}

export function createFullTrackStore() {
  let manifest
  const cache = new Map()
  const replayCache = new Map()
  return {
    async load(filters, onProgress, signal) {
      if (!manifest) {
        const response = await fetch('/data/full-tracks/manifest.json',{signal})
        if (!response.ok) throw Error(`全量 GPS 清单加载失败（${response.status}）`)
        manifest = await response.json()
        if (manifest.schemaVersion !== 1 || manifest.sampled !== false) throw Error('全量 GPS 清单格式不正确')
      }
      const wanted = manifest.chunks.filter(c=>filters.day===-1 || filters.day===c.day)
      const target = wanted.reduce((sum,c)=>sum+c.points,0)
      let loaded = 0
      onProgress({manifest,loaded,target})
      const result = []
      for (const entry of wanted) {
        if (signal.aborted) throw new DOMException('Aborted','AbortError')
        if (!cache.has(entry.day)) {
          const response = await fetch(`/data/full-tracks/${entry.file}`,{signal})
          if (!response.ok) throw Error(`全量 GPS ${entry.date} 加载失败（${response.status}）`)
          cache.set(entry.day,decodeFullTrackChunk(await response.arrayBuffer(),entry))
        }
        loaded += entry.points
        onProgress({manifest,loaded,target})
        // Give progress feedback a frame before scanning a large day's buffers.
        await new Promise(resolve=>setTimeout(resolve,0))
        if (signal.aborted) throw new DOMException('Aborted','AbortError')
        const source=cache.get(entry.day)
        const filtered=filterFullTrackChunk(source,filters,manifest.regions)
        const replayKey=`${entry.day}:${filters.region}`
        if(!replayCache.has(replayKey))replayCache.set(replayKey,filterFullTrackChunk(source,{...filters,start:360,end:600},manifest.regions))
        // Boundary observations outside the statistics window are needed to locate
        // a bike already travelling at the beginning of that window.
        result.push({...filtered,replaySource:replayCache.get(replayKey)})
      }
      return {manifest,chunks:result.filter(c=>c?.count)}
    },
    clear() {cache.clear();replayCache.clear();manifest=undefined}
  }
}
