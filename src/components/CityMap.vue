<script setup>
import { ref, shallowRef, computed, watch, onMounted, onBeforeUnmount, defineAsyncComponent } from 'vue'
import { Deck, COORDINATE_SYSTEM, AmbientLight, DirectionalLight, LightingEffect, FlyToInterpolator } from '@deck.gl/core'
import { GeoJsonLayer, PathLayer, ScatterplotLayer, ColumnLayer, TextLayer, PolygonLayer } from '@deck.gl/layers'
import { TripsLayer } from '@deck.gl/geo-layers'
import { Plus, Minus, LocateFixed, Expand, Layers3, RotateCcw, Compass } from 'lucide-vue-next'
import { formatNumber as num } from '../lib/analysis'
import { replayTracks, positionAt } from '../lib/playback'
import { createFullTrackStore, fullReplayWindow, fullReplayHeads } from '../lib/full-tracks'

const props = defineProps({ data:Object, stats:Object, layer:String, filters:Object, focus:Object, clock:Number, playing:Boolean })
const emit = defineEmits(['select','layer','full'])
const canvas=ref(),root=ref(),ready=ref(false),failed=ref(false),flat=ref(false),hover=ref(null)
const LegacyMap=defineAsyncComponent(()=>import('./LegacyCityMap.vue'))
const layerTabs=[{id:'all-tracks',label:'全量轨迹'},{id:'heat',label:'立体热区'},{id:'flow',label:'OD 流向'},{id:'tracks',label:'轨迹回放'},{id:'demand',label:'区域供需'},{id:'fences',label:'停车围栏'}]
const fullStore=createFullTrackStore(),fullChunks=shallowRef([]),fullManifest=shallowRef(null),fullBusy=ref(false),fullError=ref(''),fullStrength=ref(55)
const fullProgress=ref({loaded:0,target:0})
const fullActive=ref(0),fullscreenMode=ref(false)
const fullCount=computed(()=>fullChunks.value.reduce((sum,c)=>sum+c.count,0))
const fullPaths=computed(()=>fullChunks.value.reduce((sum,c)=>sum+c.starts.length-1,0))
const fullPercent=computed(()=>fullProgress.value.target?Math.round(fullProgress.value.loaded/fullProgress.value.target*100):0)
const fullAllSelected=computed(()=>props.filters.day===-1&&props.filters.region==='all'&&props.filters.start===360&&props.filters.end===600)
let fullAbort,fullRequest=0
const fullDrawData=new WeakMap()
const fullReplayCache=new WeakMap()
let deck,geo,staticLayers=[],tracks=[],flows=[],topCells=[],camera={longitude:118.17,latitude:24.525,zoom:11.3,pitch:42,bearing:-17,minZoom:10,maxZoom:17},disposed=false
const colors=[[61,216,255],[43,238,186],[255,187,100],[98,176,255],[122,244,222]]
const landmarks=[{name:'厦门站',position:[118.116,24.468,150]},{name:'五缘湾',position:[118.175,24.533,150]},{name:'湖里',position:[118.130,24.507,150]},{name:'思明',position:[118.125,24.453,150]},{name:'鼓浪屿',position:[118.066,24.447,120]},{name:'海沧',position:[118.028,24.493,150]},{name:'筼筜湖',position:[118.101,24.481,150]}]
const grid=[]
for(let x=117.92;x<=118.39;x+=.02)grid.push([[x,24.36,0],[x,24.78,0]])
for(let y=24.36;y<=24.78;y+=.02)grid.push([[117.92,y,0],[118.39,y,0]])

function select(info){if(info.object?.cell)emit('select',info.object.cell);else if(info.object?.name&&info.object.lng)emit('select',info.object)}
function pick(info){
  if(!info.object){hover.value=null;return}
  const object=info.object.cell||info.object
  hover.value={x:info.x,y:info.y,title:object.name||object.id||'空间联系',description:object.out!==undefined?`解锁 ${num(object.out)} · 上锁 ${num(object.in)} · 净需求 ${object.net>0?'+':''}${num(object.net)}`:object.count!==undefined?`${num(object.count)} 次骑行联系`:'已提供停车围栏边界'}
}
function arc(a,b,count,index){
  const distance=Math.hypot((b.lng-a.lng)*101000,(b.lat-a.lat)*111000)
  return {count,index,cell:a,name:`${a.name} → ${b.name}`,path:Array.from({length:40},(_,i)=>{const t=i/39;return [a.lng+(b.lng-a.lng)*t,a.lat+(b.lat-a.lat)*t,140+Math.sin(Math.PI*t)*(300+distance*.48)]})}
}
async function loadFull(){
  fullAbort?.abort()
  const request=++fullRequest
  fullAbort=new AbortController()
  fullChunks.value=[];fullActive.value=0;fullBusy.value=true;fullError.value=''
  fullProgress.value={loaded:0,target:0}
  try{
    const result=await fullStore.load({...props.filters},progress=>{if(request===fullRequest){fullManifest.value=progress.manifest;fullProgress.value=progress}},fullAbort.signal)
    if(disposed||request!==fullRequest)return
    fullManifest.value=result.manifest;fullChunks.value=result.chunks;fullBusy.value=false;rebuild()
  }catch(error){if(error.name!=='AbortError'&&request===fullRequest){fullError.value=error.message;fullBusy.value=false}}
}
function rebuild(){
  if(!deck||!geo||disposed)return
  const cells=props.stats.cells.filter(c=>(props.filters.region==='all'||c.region===props.filters.region)&&(c.out||c.in))
  const max=Math.max(1,...cells.map(c=>props.layer==='demand'?Math.abs(c.net):c.out))
  topCells=[...cells].sort((a,b)=>b.out-a.out).slice(0,6)
  tracks=replayTracks(props.data.tracks,props.filters,props.layer==='tracks'?1500:900)
  const byId=new Map(props.stats.cells.map(c=>[c.id,c]))
  flows=props.stats.od.filter(f=>f.origin!==f.destination).slice(0,props.layer==='flow'?65:18).map((f,i)=>arc(byId.get(f.origin),byId.get(f.destination),f.count,i))
  const land=geo.features.filter(f=>f.properties.kind==='land'),parks=geo.features.filter(f=>f.properties.kind==='park'),water=geo.features.filter(f=>f.properties.kind==='water')
  const roads=geo.features.filter(f=>f.properties.kind==='road').map(f=>({path:f.geometry.coordinates.map(p=>[...p,110]),major:['motorway','trunk','primary'].includes(f.properties.class)}))
  const shore=land.flatMap(f=>f.geometry.coordinates.map(path=>path.map(p=>[...p,110])))
  const interactive={pickable:true,onHover:pick,onClick:select}
  staticLayers=[
    new PathLayer({id:'ocean-grid',data:grid,getPath:d=>d,getColor:[38,95,119,35],getWidth:1,widthUnits:'pixels',parameters:{depthWriteEnabled:false}}),
    new GeoJsonLayer({id:'land-platform',data:land,extruded:true,getElevation:100,getFillColor:[9,32,45],getLineColor:[31,101,126],stroked:true,lineWidthMinPixels:1,material:{ambient:.8,diffuse:.45,shininess:40,specularColor:[35,98,116]}}),
    new GeoJsonLayer({id:'park-space',data:parks,getFillColor:[13,51,51,110],getLineColor:[15,67,66,50],lineWidthMinPixels:.2,getElevation:105}),
    new GeoJsonLayer({id:'inner-water',data:water,getFillColor:[4,19,29],getLineColor:[24,99,125,130],lineWidthMinPixels:.8,getElevation:105}),
    new PathLayer({id:'coastline-glow',data:shore,getPath:d=>d,getColor:[31,204,245,30],getWidth:8,widthUnits:'pixels',parameters:{depthWriteEnabled:false}}),
    new PathLayer({id:'coastline',data:shore,getPath:d=>d,getColor:[67,184,211,170],getWidth:1.2,widthUnits:'pixels'}),
    new PathLayer({id:'road-network',data:roads,getPath:d=>d.path,getColor:d=>d.major?[72,136,157,props.layer==='flow'?95:155]:[27,71,92,props.layer==='flow'?80:135],getWidth:d=>d.major?1.25:.65,widthUnits:'pixels',parameters:{depthWriteEnabled:false}})
  ]
  if(props.layer==='heat'||props.layer==='demand'){
    const demand=props.layer==='demand'
    const activity=cells.filter(c=>demand?c.net!==0:c.out>0)
    staticLayers.push(new ScatterplotLayer({id:'activity-halo',data:activity,getPosition:c=>[c.lng,c.lat,120],getRadius:c=>140+Math.sqrt((demand?Math.abs(c.net):c.out)/max)*170,getFillColor:c=>demand&&c.net>0?[255,165,87,25]:[28,191,231,24],radiusMinPixels:3,parameters:{depthWriteEnabled:false}}))
    staticLayers.push(new ColumnLayer({id:'activity-columns',data:activity,getPosition:c=>[c.lng,c.lat,120],diskResolution:6,radius:115,extruded:true,elevationScale:1,getElevation:c=>35+Math.pow((demand?Math.abs(c.net):c.out)/max,.72)*1600,
      getFillColor:c=>{const v=(demand?Math.abs(c.net):c.out)/max;return demand?(c.net>0?[255,159,74,215]:[36,224,197,215]):v>.68?[255,184,91,245]:[24,125+v*110,196+v*50,190+v*50]},
      getLineColor:demand?[92,224,226,120]:[61,221,255,120],stroked:false,material:{ambient:.6,diffuse:.6,shininess:60,specularColor:[100,192,230]},transitions:{getElevation:700,getFillColor:500},...interactive}))
  }
  if(props.layer==='flow'||props.layer==='heat'){
    staticLayers.push(new PathLayer({id:'od-halo',data:flows,getPath:d=>d.path,getColor:[40,189,252,props.layer==='flow'?48:20],getWidth:d=>props.layer==='flow'?11:5,widthUnits:'pixels',parameters:{depthWriteEnabled:false}}))
    staticLayers.push(new PathLayer({id:'od-lines',data:flows,getPath:d=>d.path,getColor:props.layer==='flow'?[74,214,255,210]:[44,163,220,75],getWidth:d=>1.5+d.count/(flows[0]?.count||1)*(props.layer==='flow'?3.5:1.5),widthUnits:'pixels',jointRounded:true,...interactive}))
    if(props.layer==='flow')staticLayers.push(new ScatterplotLayer({id:'od-endpoints',data:flows,getPosition:d=>d.path.at(-1),getRadius:50,radiusMinPixels:3,getFillColor:[136,235,224,210]}))
  }
  if(props.layer==='tracks'){
    staticLayers.push(new PathLayer({id:'gps-context',data:tracks,getPath:t=>t.points.map(p=>[...p,130]),getColor:[31,108,147,95],getWidth:.8,widthUnits:'pixels',parameters:{depthWriteEnabled:false}}))
  }
  if(props.layer==='all-tracks'&&!fullBusy.value&&!fullError.value&&fullManifest.value){
    const strength=fullStrength.value/55
    for(const chunk of fullChunks.value){
      const color=colors[chunk.day]
      const coordinates={coordinateSystem:COORDINATE_SYSTEM.LNGLAT_OFFSETS,coordinateOrigin:fullManifest.value.origin}
      if(!fullDrawData.has(chunk))fullDrawData.set(chunk,{paths:{length:chunk.starts.length-1,startIndices:chunk.starts,attributes:{getPath:{value:chunk.positions,size:3}}},points:{length:chunk.count,attributes:{getPosition:{value:chunk.positions,size:3}}}})
      const binary=fullDrawData.get(chunk)
      // Binary PathLayer preserves every continuous source edge. Singletons remain in the point layer.
      staticLayers.push(new PathLayer({id:`full-gps-paths-${chunk.day}`,data:binary.paths,
        _pathType:'open',...coordinates,getColor:[...color,Math.min(25,Math.round(5*strength))],getWidth:.7,widthUnits:'pixels',widthMinPixels:.55,
        parameters:{depthWriteEnabled:false,depthCompare:'always'}}))
      staticLayers.push(new ScatterplotLayer({id:`full-gps-points-${chunk.day}`,data:binary.points,
        ...coordinates,getRadius:1.5,radiusMinPixels:.5,radiusMaxPixels:2,getFillColor:[...color,Math.min(20,Math.round(3*strength))],
        parameters:{depthWriteEnabled:false,depthCompare:'always'}}))
    }
  }
  if(props.layer==='fences'){
    const counts=new Map(props.stats.fenceCounts.map(f=>[f.index,f.count]))
    const fences=props.data.fences.map((f,index)=>({...f,count:counts.get(index)||0,cell:{name:`围栏 ${f.id}`,fence:true,in:counts.get(index)||0,lat:f.points[0][1],lng:f.points[0][0]}})).filter(f=>props.filters.region==='all'||f.region===props.filters.region)
    staticLayers.push(new PolygonLayer({id:'parking-fences',data:fences,getPolygon:f=>f.points.map(p=>[...p,125]),getFillColor:f=>f.count?[37,217,182,145]:[43,113,146,55],getLineColor:f=>f.count?[63,245,205,240]:[73,153,189,160],getLineWidth:1.4,lineWidthUnits:'pixels',...interactive}))
    const parking=props.data.parkingSamples.filter(p=>(props.filters.day===-1||p.day===props.filters.day)&&p.minute>=props.filters.start&&p.minute<props.filters.end&&(props.filters.region==='all'||p.region===props.filters.region))
    staticLayers.push(new ScatterplotLayer({id:'actual-parking',data:parking,getPosition:p=>[p.lng,p.lat,145],getRadius:8,radiusMinPixels:2.5,getFillColor:p=>p.inside?[69,245,201,235]:[255,173,93,225]}))
  }
  staticLayers.push(new TextLayer({id:'place-labels',data:landmarks,getPosition:d=>d.position,getText:d=>d.name,getSize:14,sizeUnits:'pixels',getColor:[139,180,196,230],fontFamily:'Microsoft YaHei, sans-serif',fontWeight:500,characterSet:'auto',getTextAnchor:'middle',getAlignmentBaseline:'center',background:true,getBackgroundColor:[3,14,25,130],backgroundPadding:[6,3],parameters:{depthCompare:'always'}}))
  updateAnimation()
}
function updateAnimation(){
  if(!deck||disposed||!staticLayers.length)return
  const time=props.clock||28800,animated=[]
  if(props.layer==='all-tracks'&&!fullBusy.value&&!fullError.value&&fullManifest.value){
    const localTime=time-21600,bucket=Math.floor(localTime/60)
    let active=0
    for(const chunk of fullChunks.value){
      let replay=fullReplayCache.get(chunk)
      if(!replay||replay.bucket!==bucket){
        const window=fullReplayWindow(chunk.replaySource||chunk,Math.max(bucket*60-180,props.filters.start*60-21600),(bucket+1)*60)
        replay={bucket,window,data:{length:window.starts.length-1,startIndices:window.starts,attributes:{getPath:{value:window.positions,size:3},getTimestamps:{value:window.times,size:1}}}}
        fullReplayCache.set(chunk,replay)
      }
      const coordinates={coordinateSystem:COORDINATE_SYSTEM.LNGLAT_OFFSETS,coordinateOrigin:fullManifest.value.origin}
      const color=colors[chunk.day]
      if(replay.window.count){
        animated.push(new TripsLayer({id:`full-gps-trails-${chunk.day}`,data:replay.data,_pathType:'open',...coordinates,
          currentTime:localTime,trailLength:Math.max(.001,Math.min(180,time-props.filters.start*60)),fadeTrail:true,getColor:[...color,Math.min(245,Math.round(175*fullStrength.value/55))],
          widthMinPixels:1.7,getWidth:1.7,widthUnits:'pixels',capRounded:true,jointRounded:true,parameters:{depthWriteEnabled:false,depthCompare:'always'}}))
        const heads=fullReplayHeads(replay.window,localTime)
        active+=heads.count
        if(heads.count){
          const binary={length:heads.count,attributes:{getPosition:{value:heads.positions,size:3}}}
          animated.push(new ScatterplotLayer({id:`full-gps-head-halo-${chunk.day}`,data:binary,...coordinates,getRadius:22,radiusMinPixels:4,radiusMaxPixels:10,getFillColor:[...color,42],parameters:{depthWriteEnabled:false,depthCompare:'always'}}))
          animated.push(new ScatterplotLayer({id:`full-gps-head-${chunk.day}`,data:binary,...coordinates,getRadius:6,radiusMinPixels:1.5,radiusMaxPixels:4,getFillColor:[...color,250],parameters:{depthWriteEnabled:false,depthCompare:'always'}}))
        }
      }
    }
    fullActive.value=active
  }
  if(['heat','tracks'].includes(props.layer)){
    animated.push(new TripsLayer({id:'gps-time-trails',data:tracks,getPath:t=>t.points.map(p=>[...p,145]),getTimestamps:t=>t.times.map(v=>v-21600),currentTime:time-21600,trailLength:180,fadeTrail:true,getColor:t=>colors[t.day],widthMinPixels:props.layer==='tracks'?2.5:1.7,capRounded:true,jointRounded:true,opacity:.95,parameters:{depthWriteEnabled:false}}))
    const heads=tracks.flatMap(t=>{const p=positionAt(t,time);return p?[{position:[...p,150],day:t.day}]:[]})
    animated.push(new ScatterplotLayer({id:'moving-gps-heads-halo',data:heads,getPosition:d=>d.position,getRadius:55,radiusMinPixels:5,getFillColor:[59,217,255,35],parameters:{depthWriteEnabled:false}}))
    animated.push(new ScatterplotLayer({id:'moving-gps-heads',data:heads,getPosition:d=>d.position,getRadius:13,radiusMinPixels:2,getFillColor:d=>colors[d.day],parameters:{depthWriteEnabled:false}}))
  }
  if(['flow','heat'].includes(props.layer)){
    const particles=flows.map(f=>{const progress=((time/30+f.index*.173)%1)*39;const i=Math.floor(progress),t=progress-i,a=f.path[i],b=f.path[Math.min(39,i+1)];return {position:a.map((v,j)=>v+(b[j]-v)*t)}})
    animated.push(new ScatterplotLayer({id:'od-motion-halo',data:particles,getPosition:d=>d.position,getRadius:75,radiusMinPixels:4,getFillColor:[72,190,255,30],parameters:{depthWriteEnabled:false}}))
    animated.push(new ScatterplotLayer({id:'od-motion',data:particles,getPosition:d=>d.position,getRadius:17,radiusMinPixels:1.8,getFillColor:[167,236,255,240],parameters:{depthWriteEnabled:false}}))
  }
  if(props.focus&&!props.focus.fence){
    const phase=(time%90)/90
    animated.push(new ScatterplotLayer({id:'selection-beacon',data:[props.focus],getPosition:d=>[d.lng,d.lat,135],getRadius:300+phase*1000,filled:false,stroked:true,getLineColor:[93,238,255,Math.round(200*(1-phase))],getLineWidth:2,lineWidthUnits:'pixels',parameters:{depthWriteEnabled:false}}))
  }
  deck.setProps({layers:[...staticLayers,...animated]})
}
function move(target){if(deck)deck.setProps({initialViewState:{...camera,...target,transitionDuration:window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:1000,transitionInterpolator:new FlyToInterpolator()}})}
function reset(){const full=props.layer==='all-tracks';move({longitude:full?118.17:118.125,latitude:full?24.525:24.495,zoom:root.value?.clientWidth<800?(full?10.8:11.65):(full?11.3:12.4),pitch:flat.value?0:full?42:49,bearing:flat.value?0:full?-17:-22})}
function toggleView(){flat.value=!flat.value;move({pitch:flat.value?0:49,bearing:flat.value?0:-22})}
async function fullscreen(){if(document.fullscreenElement)await document.exitFullscreen();else await root.value.requestFullscreen?.()}
function onFullscreen(){fullscreenMode.value=document.fullscreenElement===root.value}
onMounted(async()=>{
  document.addEventListener('fullscreenchange',onFullscreen)
  try{
    const response=await fetch('/data/basemap.geojson');if(!response.ok)throw Error('无法加载本地底图');geo=await response.json();if(disposed)return
    const width=root.value.clientWidth
    if(props.layer!=='all-tracks')camera={...camera,longitude:118.125,latitude:24.495,zoom:12.4,pitch:49,bearing:-22}
    if(width<800)camera={...camera,zoom:props.layer==='all-tracks'?10.8:11.65,pitch:35}
    deck=new Deck({canvas:canvas.value,parent:root.value,initialViewState:camera,controller:{minZoom:10,maxZoom:16,maxPitch:65,dragRotate:true,doubleClickZoom:false},useDevicePixels:false,
      parameters:{clearColor:[0,0,0,0]},effects:[new LightingEffect({ambient:new AmbientLight({color:[154,217,255],intensity:1.5}),directional:new DirectionalLight({color:[193,234,255],intensity:2,direction:[-3,-9,-3]})})],
      onViewStateChange:({viewState})=>{camera=viewState;hover.value=null},getCursor:({isHovering,isDragging})=>isDragging?'grabbing':isHovering?'pointer':'grab',
      onLoad:()=>{ready.value=true;rebuild()},onError:error=>{console.error('City scene:',error);if(!ready.value)failed.value=true;else if(props.layer==='all-tracks')fullError.value='全量图层渲染失败，请重新加载或更换支持 WebGL2 的浏览器'}})
    rebuild()
  }catch(error){console.error(error);failed.value=true}
})
watch(()=>[props.stats,props.layer],()=>{hover.value=null;if(props.layer==='all-tracks')loadFull();else{fullAbort?.abort();fullRequest++;fullBusy.value=false;fullChunks.value=[]}rebuild()},{immediate:true})
watch(fullStrength,rebuild)
watch(()=>props.clock,updateAnimation)
watch(()=>props.focus,c=>{if(c)move({longitude:c.lng,latitude:c.lat,zoom:c.fence?15:13.5,pitch:flat.value?0:50})})
watch(()=>props.filters.region,r=>{if(r==='all')reset();else{const c=props.data.regions.find(c=>c.id===r);if(c)move({longitude:c.lng,latitude:c.lat,zoom:12.8})}})
onBeforeUnmount(()=>{disposed=true;document.removeEventListener('fullscreenchange',onFullscreen);fullAbort?.abort();fullStore.clear();deck?.finalize();deck=null})
</script>

<template>
  <div ref="root" class="city-map" :class="{'map-flat':flat,'map-full-tracks':layer==='all-tracks'}">
    <canvas v-if="!failed" ref="canvas" class="deck-canvas" aria-label="厦门三维共享单车交互地图"></canvas>
    <LegacyMap v-else :data="data" :stats="stats" :layer="layer" :filters="filters" :focus="focus" @select="emit('select',$event)" @layer="emit('layer',$event)"/>
    <div class="scene-vignette"></div>
    <div class="map-top-label"><span>XIAMEN</span><i></i><span>118°07′ E / 24°29′ N</span></div>
    <div v-if="!ready&&!failed" class="scene-loading"><span></span> 正在构建城市空间</div>
    <div class="map-mode-label"><span class="map-mode-square"></span>{{failed?'兼容地图':flat?'俯视分析':'3D 城市视图'}}<span>{{filters.day===-1?'五日叠加':'单日回放'}}</span></div>
    <div class="scene-controls"><button @click="move({zoom:Math.min(16,camera.zoom+.6)})" aria-label="放大地图"><Plus :size="18"/></button><button @click="move({zoom:Math.max(10,camera.zoom-.6)})" aria-label="缩小地图"><Minus :size="18"/></button><span></span><button @click="toggleView" aria-label="切换俯视与三维视图" :class="{active:!flat}"><Layers3 :size="18"/></button><button @click="reset" aria-label="重置地图视野"><LocateFixed :size="18"/></button><button @click="fullscreen" aria-label="全屏地图"><Expand :size="17"/></button></div>
    <div class="map-compass"><Compass :size="36" :stroke-width="1"/><span>N</span></div>
    <div class="scene-layer-selector" aria-label="地图图层"><button v-for="item in layerTabs" :key="item.id" :class="{active:layer===item.id}" @click="emit('layer',item.id)">{{item.label}}</button></div>
    <div v-if="layer==='tracks'" class="track-date-key"><span v-for="(color,day) in colors" :key="day" v-show="filters.day===-1||filters.day===day"><i :style="{background:`rgb(${color.join(',')})`}"></i>12.{{21+day}}</span></div>
    <Teleport defer to="#full-track-dock" :disabled="fullscreenMode">
    <section v-if="layer==='all-tracks'" class="full-track-panel" aria-label="全量 GPS 轨迹覆盖情况" :aria-busy="fullBusy">
      <div class="full-track-heading"><span>COMPLETE GPS NETWORK</span><b>{{failed||fullError?'加载异常':fullBusy?'正在加载':'不抽样'}}</b><button v-if="!fullAllSelected" class="full-track-show-all" aria-label="显示全部日期与时段的 GPS" @click="emit('full')">显示全部</button></div>
      <template v-if="failed||fullError"><p>{{failed?'当前设备无法启用全量 GPU 图层，请使用支持 WebGL2 的浏览器。':fullError}}</p><button v-if="!failed" @click="loadFull">重新加载全量数据</button></template>
      <template v-else-if="fullBusy"><div class="full-track-count">{{num(fullProgress.loaded)}}<small> / {{fullProgress.target?num(fullProgress.target):'读取清单'}}</small></div><p>正在读取选中日期的原始 GPS · {{fullPercent}}%</p><div class="full-track-progress"><i :style="{width:fullPercent+'%'}"></i></div></template>
      <template v-else><div class="full-track-count">{{num(fullCount)}}<small> 个 GPS 记录</small></div><p>{{fullAllSelected?'全部原始记录均已纳入':'当前筛选内全部记录'}} · {{num(fullPaths)}} 段</p><div class="full-track-motion"><i :class="{playing}"></i>{{playing?'全量动态回放':'全量回放已暂停'}}<strong>{{num(fullActive)}} 段在场</strong></div><details class="full-track-details"><summary>覆盖统计与光迹设置</summary><div class="full-track-quality">源文件 {{num(fullManifest?.totals.sourceRows||0)}} 条 · 无效 {{num(fullManifest?.totals.invalidRows||0)}} 条</div><label class="full-track-brightness">光迹强度<input v-model.number="fullStrength" type="range" min="10" max="100" step="5" aria-label="全量轨迹光迹强度"/><span>{{fullStrength}}%</span></label><div class="full-track-colors"><span v-for="(color,day) in colors" :key="day" v-show="filters.day===-1||filters.day===day"><i :style="{background:`rgb(${color.join(',')})`}"></i>12.{{21+day}}</span></div></details></template>
    </section>
    </Teleport>
    <div v-if="hover" class="scene-tooltip" :style="{left:`clamp(12px, ${hover.x+14}px, calc(100% - 300px))`,top:hover.y+18+'px'}"><strong>{{hover.title}}</strong><span>{{hover.description}}</span></div>
    <div v-if="layer!=='all-tracks'" class="map-scale"><i></i><span>500 m 网格聚合</span></div>
    <div class="scene-legend"><span v-if="layer==='all-tracks'"><i class="legend-blue"></i>全量动态 GPS · 真实时间 · 180 秒拖尾 · 淡线为全时段底图</span><span v-else-if="layer==='heat'"><i class="legend-gradient"></i>低<span class="legend-line"></span>高 · 柱高为解锁活动相对强度</span><span v-else-if="layer==='flow'"><i class="legend-blue"></i>Top 65 OD 联系 · 动画不代表实际路线</span><span v-else-if="layer==='tracks'"><i class="legend-blue"></i>抽样片段 · 逐点时间回放 · 点间线性插值</span><span v-else-if="layer==='demand'"><i class="legend-orange"></i>净流出 <i class="legend-mint"></i>净流入 · 非库存</span><span v-else><i class="legend-mint"></i>围栏内 <i class="legend-orange"></i>未匹配 · 非违规判定</span></div>
    <div class="scene-attribution"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a><span>·</span><a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth</a><span>·</span>WGS84</div>
  </div>
</template>
