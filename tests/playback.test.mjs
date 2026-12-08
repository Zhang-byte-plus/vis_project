import {test} from 'node:test'
import assert from 'node:assert/strict'
import {replayTracks,positionAt,advanceReplay} from '../src/lib/playback.js'
const track={day:0,region:'a',points:[[118,24],[118.01,24.02],[118.02,24.03]],times:[23340,23400,23460]}
test('GPS interpolation uses observed node timestamps and excludes inactive tracks',()=>{
  assert.equal(positionAt(track,23339),null)
  assert.deepEqual(positionAt(track,23340),[118,24])
  const midpoint=positionAt(track,23370)
  assert.ok(Math.abs(midpoint[0]-118.005)<1e-10)
  assert.ok(Math.abs(midpoint[1]-24.01)<1e-10)
  assert.deepEqual(positionAt(track,23460),[118.02,24.03])
  assert.equal(positionAt(track,23461),null)
})
test('tracks crossing the start of a time window remain visible',()=>{
  const filters={day:0,region:'all',start:390,end:420}
  assert.equal(replayTracks([track],filters).length,1)
  assert.equal(replayTracks([track],{...filters,day:1}).length,0)
  assert.equal(replayTracks([track],{...filters,region:'b'}).length,0)
})
test('playback rate and looping remain within the selected observation window',()=>{
  assert.equal(advanceReplay(21600,1,120,360,600),21720)
  assert.equal(advanceReplay(35990,1,120,360,600),21710)
  assert.equal(advanceReplay(23400,1,120,390,390),23400)
})
