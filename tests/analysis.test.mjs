import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyze, inWindow, timeLabel, timestampLabel } from '../src/lib/analysis.js'
const data={cells:[{id:0,region:'a',name:'A'},{id:1,region:'b',name:'B'}],fences:[{id:'F1',points:[[118,24]]}],trips:[
  [0,389,391,0,1,10,120,300,0],
  [0,390,400,1,0,10,600,800,-1],
  [0,415,425,0,1,20,600,900,0],
  [1,390,400,1,0,30,600,700,-1]
]}
const filters={day:0,start:390,end:420,region:'all'}
test('half-open windows exclude next slot and other dates',()=>{
  assert.equal(inWindow(0,390,filters),true);assert.equal(inWindow(0,420,filters),false);assert.equal(inWindow(1,400,filters),false)
})
test('bike totals are distinct; departure selection drives KPIs and OD',()=>{
  const result=analyze(data,{...filters,start:360,end:600})
  assert.equal(result.total,3);assert.equal(result.bikes,2)
  assert.equal(result.od.reduce((n,f)=>n+f.count,0),3)
  assert.equal(result.slots.reduce((n,v)=>n+v,0),3)
  assert.equal(result.parkingRate,2/3)
})
test('arrival counts use return timestamps, including trips departing before the slot',()=>{
  const result=analyze(data,filters)
  assert.equal(result.total,2)
  assert.equal(result.cells[1].in,1)
  assert.equal(result.cells[0].in,1)
  assert.equal(result.cells[1].out,1)
  assert.equal(result.cells[0].out,1)
  assert.equal(result.cells.reduce((n,c)=>n+c.net,0),0)
})
test('region filtering includes either endpoint and date comparison keeps other days',()=>{
  const result=analyze(data,{...filters,region:'a'})
  assert.equal(result.total,2);assert.equal(result.dailyContext[1],1)
  assert.equal(analyze(data,{...filters,region:'unknown'}).total,0)
})
test('empty windows return finite KPIs and absent parking rate',()=>{
  const result=analyze(data,{...filters,start:500,end:530})
  assert.equal(result.total,0);assert.equal(result.duration,0);assert.equal(result.parkingRate,null)
})
test('time labels preserve whole minutes and CSV timestamps preserve seconds',()=>{
  assert.equal(timeLabel(392.8),'06:32');assert.equal(timestampLabel(392.8),'06:32:48');assert.equal(timeLabel(600),'10:00')
})
