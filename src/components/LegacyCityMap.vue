<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { Plus, Minus, LocateFixed, Expand, Layers, Navigation } from 'lucide-vue-next'
import { formatNumber, inWindow } from '../lib/analysis'
const props = defineProps({ data: Object, stats: Object, layer: String, filters: Object, focus: Object })
const emit = defineEmits(['select', 'layer'])
const el = ref(), root = ref(), tileFailed = ref(false)
let map, overlay, resizeObserver, baseLayer, heatLayer
const layers = [{ id: 'heat', label: '骑行热点' }, { id: 'flow', label: 'OD 流向' }, { id: 'tracks', label: 'GPS 轨迹' }, { id: 'demand', label: '区域供需' }, { id: 'fences', label: '电子围栏' }]
function label(text) { const node = document.createElement('div'); node.textContent = text; return node }
function draw() {
  if (!map || !props.stats) return
  overlay.clearLayers()
  if(heatLayer){map.removeLayer(heatLayer);heatLayer=null}
  const cells = props.stats.cells, byId = new Map(cells.map(c => [c.id,c]))
  const maximum = Math.max(1, ...cells.map(c=>c.out)), maxNet = Math.max(1,...cells.map(c=>Math.abs(c.net)))
  const region = props.filters.region
  if (props.layer === 'heat' || props.layer === 'demand') {
    if(props.layer==='heat'){
      const HeatLayer=L.Layer.extend({
        onAdd(m){this._map=m;this._canvas=L.DomUtil.create('canvas','heat-canvas');this._canvas.style.pointerEvents='none';this._canvas.style.position='absolute';m.getPane('heat').appendChild(this._canvas);m.on('moveend resize',this._draw,this);this._draw()},
        onRemove(m){m.off('moveend resize',this._draw,this);this._canvas.remove()},
        _draw(){const m=this._map,size=m.getSize(),canvas=this._canvas;canvas.width=size.x;canvas.height=size.y;L.DomUtil.setPosition(canvas,m.containerPointToLayerPoint([0,0]));const context=canvas.getContext('2d');const radius=Math.max(14,Math.min(45,20*Math.pow(1.3,m.getZoom()-12)));for(const c of cells){if(!c.out||(region!=='all'&&c.region!==region))continue;const p=m.latLngToContainerPoint([c.lat,c.lng]);const alpha=.18+Math.sqrt(c.out/maximum)*.45;const gradient=context.createRadialGradient(p.x,p.y,0,p.x,p.y,radius);gradient.addColorStop(0,`rgba(24,151,120,${alpha})`);gradient.addColorStop(.45,`rgba(65,173,137,${alpha*.5})`);gradient.addColorStop(1,'rgba(98,185,149,0)');context.fillStyle=gradient;context.fillRect(p.x-radius,p.y-radius,radius*2,radius*2)}}
      });heatLayer=new HeatLayer().addTo(map)
    }
    for (const c of cells.filter(c => region === 'all' || c.region === region)) {
      const value = props.layer === 'heat' ? c.out : Math.abs(c.net)
      if (!value) continue
      const strength = value / (props.layer === 'heat' ? maximum : maxNet)
      const color = props.layer === 'demand' ? (c.net > 0 ? '#e58847' : '#168d88') : (strength > .6 ? '#d2a640' : '#1a9c8c')
      L.circleMarker([c.lat,c.lng], { radius: props.layer==='heat'?2.1+strength*2:3+Math.sqrt(strength)*9, weight:props.layer==='heat'?0:1, color:props.layer === 'demand' ? '#ffffff' : color, fillColor:color, fillOpacity:props.layer==='heat'?.25+strength*.55:.25+strength*.55 })
        .bindTooltip(label(`${c.name} · ${props.layer === 'heat' ? '解锁 '+formatNumber(c.out) : '净需求 '+(c.net>0?'+':'')+formatNumber(c.net)} 次`))
        .on('click', ()=>emit('select', c)).addTo(overlay)
    }
  }
  if (props.layer === 'flow') {
    const flows = props.stats.od.filter(f=>f.origin!==f.destination).slice(0,65), max = flows[0]?.count || 1
    for (const flow of flows) {
      const a = byId.get(flow.origin), b = byId.get(flow.destination); if (!a || !b) continue
      const dx=b.lng-a.lng, dy=b.lat-a.lat, mid=[(a.lat+b.lat)/2+dx*.2,(a.lng+b.lng)/2-dy*.2]
      const points = Array.from({length:25},(_,i)=>{const t=i/24;return [(1-t)**2*a.lat+2*(1-t)*t*mid[0]+t*t*b.lat,(1-t)**2*a.lng+2*(1-t)*t*mid[1]+t*t*b.lng]})
      L.polyline(points,{color:'#198d83',weight:1+flow.count/max*4,opacity:.22+flow.count/max*.55,className:'flow-line'})
        .bindTooltip(label(`${a.name} → ${b.name} · ${formatNumber(flow.count)} 次`)).on('click',()=>emit('select', a)).addTo(overlay)
      L.circleMarker([b.lat,b.lng],{radius:2.6,stroke:false,fillColor:'#e69852',fillOpacity:.9}).addTo(overlay)
    }
  }
  if (props.layer === 'tracks') {
    const eligible = props.data.tracks.filter(t=>inWindow(t.day,t.minute,props.filters) && (region==='all'||t.region===region))
    const tracks = eligible.filter((_,i)=>i % Math.max(1,Math.ceil(eligible.length/500))===0)
    for (const t of tracks) L.polyline(t.points.map(p=>[p[1],p[0]]),{color:'#0e9c91',opacity:.38,weight:1.8,className:'gps-line'}).bindTooltip(label(`匿名轨迹 · ${t.points.length} 个 GPS 采样点`)).addTo(overlay)
  }
  if (props.layer === 'fences') {
    const active = new Map(props.stats.fenceCounts.map(f=>[f.index,f.count]))
    const bounds=map.getBounds(); let shown=0
    props.data.fences.forEach((f,i)=>{
      if (shown>=1500 || !f.points?.length || (region!=='all'&&f.region!==region)) return
      if (!bounds.contains([f.points[0][1],f.points[0][0]])) return
      shown++
      L.polygon(f.points.map(p=>[p[1],p[0]]),{color:active.has(i)?'#118d7d':'#8ba39b',weight:1.4,fillOpacity:active.has(i)?.5:.12})
        .bindTooltip(label(`围栏 ${f.id} · 选中出发订单最终停车 ${formatNumber(active.get(i)||0)} 次`)).on('click',()=>emit('select',{name:`电子围栏 ${f.id}`,fence:true,out:0,in:active.get(i)||0,net:0,lat:f.points[0][1],lng:f.points[0][0]})).addTo(overlay)
    })
    // Actual arrival points for selected trips, with inside/outside classification from preprocessing.
    for (const p of (props.data.parkingSamples||[]).filter(p=>inWindow(p.day,p.minute,props.filters) && (region==='all'||p.region===region)).slice(0,350)) {
      L.circleMarker([p.lat,p.lng],{radius:3,weight:1,color:'#fff',fillColor:p.inside?'#118d7d':'#e58847',fillOpacity:.9}).bindTooltip(label(p.inside?'停车点 · 围栏内':'停车点 · 未匹配围栏')).addTo(overlay)
    }
  }
}
function reset() { map?.setView([24.493,118.115],12) }
function zoom(delta) { map?.setZoom(map.getZoom()+delta) }
async function fullscreen() { if (document.fullscreenElement) await document.exitFullscreen(); else await root.value.requestFullscreen?.() }
onMounted(()=>{
  map=L.map(el.value,{zoomControl:false,attributionControl:true, minZoom:10,maxZoom:17,preferCanvas:false}).setView([24.493,118.115],12)
  map.createPane('base');map.getPane('base').style.zIndex=200
  map.createPane('heat');map.getPane('heat').style.zIndex=350
  map.attributionControl.addAttribution('&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · <a href="https://www.naturalearthdata.com/about/terms-of-use/">Natural Earth</a>')
  const baseRenderer=L.canvas({pane:'base',padding:.5})
  fetch('/data/basemap.geojson').then(r=>{if(!r.ok)throw Error(r.status);return r.json()}).then(geo=>{if(!map)return;baseLayer=L.geoJSON(geo,{pane:'base',renderer:baseRenderer,interactive:false,style:f=>{const kind=f.properties.kind;return kind==='land'?{color:'#cdd8cd',weight:1,fillColor:'#f3f3e9',fillOpacity:1}:kind==='water'?{color:'#cfdfd8',weight:.5,fillColor:'#dce9e4',fillOpacity:1}:kind==='park'?{color:'#d5dfc7',weight:.5,fillColor:'#e1e9d4',fillOpacity:.8}:{color:['motorway','trunk','primary'].includes(f.properties.class)?'#cbd4bc':'#e1e4d5',weight:['motorway','trunk','primary'].includes(f.properties.class)?2:1.1,opacity:.8}}}).addTo(map)}).catch(()=>tileFailed.value=true)
  overlay=L.layerGroup().addTo(map)
  const landmarks=[['厦门站',24.468,118.116],['五缘湾',24.533,118.175],['湖里区',24.513,118.143],['思明区',24.453,118.123],['鼓浪屿',24.447,118.066],['海沧区',24.493,118.028],['集美区',24.577,118.098],['筼筜湖',24.481,118.101],['厦门高崎机场',24.545,118.133]]
  for (const [name,lat,lng] of landmarks) L.marker([lat,lng],{interactive:false,icon:L.divIcon({className:'map-place',html:`<span>${name}</span>`,iconSize:[100,20],iconAnchor:[50,10]}),zIndexOffset:-100}).addTo(map)
  map.on('moveend',()=>{if(props.layer==='fences')draw()})
  resizeObserver=new ResizeObserver(()=>map?.invalidateSize());resizeObserver.observe(el.value);draw()
})
watch(()=>[props.stats,props.layer],draw)
watch(()=>props.focus,c=>{if(c&&map){map.flyTo([c.lat,c.lng],14,{duration:.8})}})
watch(()=>props.filters.region,region=>{if(!map)return;if(region==='all'){reset();return}const points=props.data.cells.filter(c=>c.region===region).map(c=>[c.lat,c.lng]);if(points.length)map.fitBounds(L.latLngBounds(points),{padding:[45,45],maxZoom:14})})
onBeforeUnmount(()=>{resizeObserver?.disconnect();map?.remove();map=null})
</script>
<template>
  <div class="city-map" ref="root">
    <div class="leaflet-host" ref="el" aria-label="厦门共享单车交互地图"></div>
    <div class="map-layer-tabs"><button v-for="item in layers" :key="item.id" :class="{active:layer===item.id}" @click="emit('layer',item.id)">{{item.label}}</button></div>
    <div class="map-stamp"><span class="live-dot"></span> XIAMEN <span class="stamp-divider">/</span> 厦门 <span class="map-coordinate">24.49° N · 118.12° E</span></div>
    <div class="map-actions"><button @click="zoom(1)" aria-label="放大地图"><Plus :size="17"/></button><button @click="zoom(-1)" aria-label="缩小地图"><Minus :size="17"/></button><button @click="reset" aria-label="重置地图视野"><LocateFixed :size="17"/></button><button @click="fullscreen" aria-label="全屏地图"><Expand :size="16"/></button></div>
    <div class="map-legend"><span v-if="layer==='demand'"><i class="legend-dot orange"></i>净流出 <i class="legend-dot"></i>净流入</span><span v-else-if="layer==='fences'"><i class="legend-dot"></i>围栏内 <i class="legend-dot orange"></i>未匹配围栏 · 视野内最多 1,500 个围栏</span><span v-else-if="layer==='tracks'"><i class="legend-dot"></i>真实 GPS 抽样 · 最多 500 段 · 不代表路段总流量</span><template v-else><span>{{layer==='flow'?'OD 订单量 · Top 65':'解锁活动强度'}}</span><span class="legend-ramp"></span><span>低 → 高</span></template></div>
    <div v-if="tileFailed" class="tile-warning">本地底图未加载 · 可继续查看数据图层</div>
    <div v-if="!stats.total" class="map-empty">当前筛选没有订单，请调整日期或时段。</div>
  </div>
</template>
