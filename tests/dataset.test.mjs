import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyze } from '../src/lib/analysis.js'
const data=JSON.parse(readFileSync(new URL('../public/data/city-pulse.json',import.meta.url),'utf8'))
const all=analyze(data,{day:-1,start:360,end:600,region:'all'})
test('real dataset reconciles event pairs, cleaning exclusions, and retained totals',()=>{
  const a=data.meta.audit
  assert.equal(a.order_event_rows/2-a.duration_rejected-a.cross_key_pair_rejected,data.trips.length)
  assert.equal(all.total,a.retained_trips);assert.equal(all.bikes,a.unique_bicycles)
  assert.equal(all.parked,a.matched_parking_trips)
  assert.equal(data.meta.isDemo,false)
})
test('all crossfilters partition total trips and OD counts conserve departures',()=>{
  assert.equal(all.days.reduce((a,b)=>a+b,0),all.total)
  assert.equal(all.slots.reduce((a,b)=>a+b,0),all.total)
  assert.equal(all.od.reduce((a,b)=>a+b.count,0),all.total)
  assert.equal(all.cells.reduce((a,b)=>a+b.out,0),all.total)
  const arrivals=data.trips.filter(t=>t[2]>=360&&t[2]<600).length
  assert.equal(all.cells.reduce((a,b)=>a+b.in,0),arrivals)
  assert.equal(all.cells.reduce((a,b)=>a+b.net,0),all.total-arrivals)
})
test('all records reference valid grids, bikes, dates and fence indices',()=>{
  for(const t of data.trips){
    assert.ok(t[0]>=0&&t[0]<5);assert.ok(t[1]>=360&&t[1]<600)
    assert.ok(t[6]>=60&&t[6]<=3600);assert.ok(t[2]>t[1])
    assert.equal(data.cells[t[3]].id,t[3]);assert.equal(data.cells[t[4]].id,t[4])
    assert.ok(t[8]===-1||(t[8]>=0&&t[8]<data.fences.length))
    assert.ok(Number.isFinite(t[7])&&t[7]>=0)
  }
})
test('GPS sampling covers every day; weather missing values stay missing',()=>{
  assert.equal(data.meta.schemaVersion,2)
  assert.equal(data.meta.gpsTimeUnit,'seconds since local midnight UTC+8')
  for(let day=0;day<5;day++){
    assert.equal(data.tracks.filter(t=>t.day===day).length,360)
    assert.equal(data.weather[day].hours,4)
    assert.equal(data.weather[day].rain,null)
  }
  for(const t of data.tracks){
    assert.ok(t.points.length>=3&&t.points.length<=101)
    assert.equal(t.points.length,t.times.length)
    assert.ok(t.times.every((time,i)=>Number.isFinite(time)&&time>=21600&&time<=36000&&(i===0||time>t.times[i-1])))
  }
})
test('different geometries sharing a source fence ID are retained',()=>{
  assert.equal(data.fences.length,data.meta.audit.fence_source_rows)
  const groups=new Map()
  for(const fence of data.fences){if(!groups.has(fence.sourceId))groups.set(fence.sourceId,[]);groups.get(fence.sourceId).push(fence)}
  assert.equal(groups.size,data.meta.audit.fence_distinct_ids)
  assert.equal([...groups.values()].filter(group=>group.length>1).length,5)
  assert.equal(new Set(data.fences.map(f=>f.id)).size,data.fences.length)
})
test('offline vector basemap includes actual land, roads, water and parks',()=>{
  const geo=JSON.parse(readFileSync(new URL('../public/data/basemap.geojson',import.meta.url),'utf8'))
  for(const kind of ['land','road','water','park'])assert.ok(geo.features.some(f=>f.properties.kind===kind))
})
