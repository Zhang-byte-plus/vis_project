import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {decodeFullTrackChunk,filterFullTrackChunk,createFullTrackStore,fullReplayWindow,fullReplayHeads} from '../src/lib/full-tracks.js'

const base=new URL('../public/data/full-tracks/',import.meta.url)
const manifest=JSON.parse(readFileSync(new URL('manifest.json',base),'utf8'))
const chunks=manifest.chunks.map(entry=>{
  const bytes=readFileSync(new URL(entry.file,base))
  return decodeFullTrackChunk(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),entry)
})
const all={day:-1,start:360,end:600,region:'all'}

test('full GPS buffers reconcile all raw records without sampling or truncation',()=>{
  const audit=JSON.parse(readFileSync(new URL('../data/audit.json',import.meta.url),'utf8')).audit
  assert.equal(manifest.sampled,false)
  assert.equal(manifest.totals.sourceRows,audit.trajectory_source_points)
  assert.equal(manifest.totals.points+manifest.totals.invalidRows,manifest.totals.sourceRows)
  assert.equal(chunks.reduce((s,c)=>s+c.count,0),2849243)
  assert.equal(chunks.reduce((s,c)=>s+c.starts.length-1,0),148424)
  assert.equal(manifest.totals.speedBreaks,audit.trajectory_speed_breaks)
  for(const c of chunks)assert.equal(filterFullTrackChunk(c,all,manifest.regions),c)
})

test('every record belongs to a path and every retained edge obeys the source continuity rule',()=>{
  let singletons=0,edges=0
  for(const c of chunks){
    for(let p=0;p<c.starts.length-1;p++){
      const first=c.starts[p],end=c.starts[p+1]
      assert.ok(end>first)
      if(end-first===1)singletons++
      for(let i=first;i<end;i++){
        assert.ok(c.times[i]>=0&&c.times[i]<=14400)
        assert.ok(c.regions[i]<manifest.regions.length)
        assert.ok(Number.isFinite(c.positions[i*3])&&Number.isFinite(c.positions[i*3+1]))
        if(i>first){
          const dt=c.times[i]-c.times[i-1]
          assert.ok(dt>0&&dt<=120)
          const lat1=(manifest.origin[1]+c.positions[(i-1)*3+1])*Math.PI/180
          const lat2=(manifest.origin[1]+c.positions[i*3+1])*Math.PI/180
          const dlat=lat2-lat1,dlng=(c.positions[i*3]-c.positions[(i-1)*3])*Math.PI/180
          const h=Math.sin(dlat/2)**2+Math.cos(lat1)*Math.cos(lat2)*Math.sin(dlng/2)**2
          const speed=6371008.8*2*Math.asin(Math.min(1,Math.sqrt(h)))/dt*3.6
          assert.ok(speed<=50.05,`Unexpected connection at ${c.day}:${i}: ${speed}`)
          edges++
        }
      }
    }
  }
  assert.equal(singletons,manifest.totals.singletonPaths)
  assert.equal(edges,manifest.totals.edges)
})

test('time and region filters partition every source point, including the final 10:00 endpoint',()=>{
  let byTime=0,byRegion=0
  for(const c of chunks){
    for(let minute=360;minute<600;minute+=30)byTime+=filterFullTrackChunk(c,{...all,start:minute,end:minute+30},manifest.regions).count
    for(const region of manifest.regions)byRegion+=filterFullTrackChunk(c,{...all,region},manifest.regions).count
    assert.equal(filterFullTrackChunk(c,{...all,day:(c.day+1)%5},manifest.regions),null)
  }
  assert.equal(byTime,manifest.totals.points)
  assert.equal(byRegion,manifest.totals.points)
})

test('filtering never bridges a skipped point or two separate source paths',()=>{
  const c={day:0,count:6,positions:Float32Array.from([0,0,0,1,1,0,2,2,0,3,3,0,4,4,0,5,5,0]),
    times:Float32Array.from([0,10,20,30,40,14400]),regions:Uint8Array.from([0,1,0,0,0,0]),starts:Uint32Array.from([0,4,6])}
  const filtered=filterFullTrackChunk(c,{...all,region:'a'},['a','b'])
  assert.deepEqual([...filtered.starts],[0,1,3,5])
  assert.equal(filtered.count,5)
  assert.deepEqual([...filtered.times],[0,20,30,40,14400])
  assert.deepEqual([...filtered.positions.filter((_,i)=>i%3===0)],[0,2,3,4,5])
  const half=filterFullTrackChunk(c,{...all,end:360.5},['a','b'])
  assert.equal(half.count,3)
  assert.deepEqual([...half.starts],[0,3])
})

test('full replay retains every crossing edge and interpolates all active paths without a limit',()=>{
  const count=5002
  const positions=new Float32Array(count*6),times=new Float32Array(count*2),starts=new Uint32Array(count+1)
  for(let p=0;p<count;p++){
    starts[p]=p*2;times[p*2]=100;times[p*2+1]=200
    positions[p*6]=0;positions[p*6+3]=10
  }
  starts[count]=count*2
  const chunk={day:0,count:count*2,positions,times,starts}
  const window=fullReplayWindow(chunk,140,160)
  assert.equal(window.count,count*2) // endpoints lie outside the time window but the edge crosses it
  assert.equal(window.starts.length-1,count)
  const heads=fullReplayHeads(window,150)
  assert.equal(heads.count,count)
  for(let i=0;i<count;i++)assert.equal(heads.positions[i*3],5)
  assert.equal(fullReplayHeads(window,99).count,0)
  assert.equal(fullReplayHeads(window,201).count,0)
})

test('full replay honors original breaks, stationary observations, singletons, and seeks',()=>{
  const c={day:0,count:5,positions:Float32Array.from([0,0,0,10,0,0,30,0,0,30,0,0,70,0,0]),
    times:Float32Array.from([0,10,20,30,25]),starts:Uint32Array.from([0,2,4,5])}
  assert.equal(fullReplayHeads(c,15).count,0) // no interpolation across the gap between two paths
  assert.deepEqual([...fullReplayHeads(c,25).positions],[30,0,0,70,0,0])
  assert.equal(fullReplayHeads(c,26.1).count,1) // singleton is an observed blink, never a made-up route
  const window=fullReplayWindow(c,19,31)
  assert.equal(window.count,3)
  assert.deepEqual([...window.starts],[0,2,3])
  assert.equal(fullReplayHeads(fullReplayWindow(c,0,5),5).positions[0],5)
})

test('time culling produces exactly the same active positions as all source trajectories',()=>{
  for(const time of [0,7199.5,7200,7500,14399]){
    for(const c of chunks){
      const bucket=Math.floor(time/60)
      const window=fullReplayWindow(c,bucket*60-180,(bucket+1)*60)
      assert.deepEqual(fullReplayHeads(window,time),fullReplayHeads(c,time))
    }
  }
})

test('loader caches completed days, selects requested dates and can recover after an abort',async()=>{
  const original=globalThis.fetch,calls=[]
  globalThis.fetch=async(url)=>{
    calls.push(url)
    if(url.endsWith('manifest.json'))return {ok:true,json:async()=>manifest}
    const bytes=readFileSync(new URL(url.split('/').at(-1),base))
    return {ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)}
  }
  try{
    const store=createFullTrackStore(),progress=[]
    const first=await store.load({...all,day:0},p=>progress.push(p.loaded),new AbortController().signal)
    assert.equal(first.chunks[0].count,manifest.chunks[0].points)
    const slot=await store.load({...all,day:0,start:480,end:510},()=>{},new AbortController().signal)
    assert.equal(slot.chunks[0].replaySource.count,manifest.chunks[0].points)
    const slotStart=slot.chunks[0].replaySource
    assert.deepEqual(fullReplayHeads(fullReplayWindow(slotStart,7200,7260),7200),fullReplayHeads(slotStart,7200))
    await store.load({...all,day:0},()=>{},new AbortController().signal)
    assert.equal(calls.length,2)
    const aborted=new AbortController();aborted.abort()
    await assert.rejects(()=>store.load(all,()=>{},aborted.signal),{name:'AbortError'})
    assert.equal((await store.load({...all,day:1},()=>{},new AbortController().signal)).chunks[0].day,1)
    assert.deepEqual(progress,[0,manifest.chunks[0].points])
  }finally{globalThis.fetch=original}
})

test('decoder rejects truncated and mismatched buffers instead of showing partial coverage',()=>{
  assert.throws(()=>decodeFullTrackChunk(new ArrayBuffer(12)))
  const bytes=readFileSync(new URL(manifest.chunks[0].file,base))
  const buffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)
  assert.throws(()=>decodeFullTrackChunk(buffer,{...manifest.chunks[0],points:1}))
})
