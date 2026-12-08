<script setup>
import { computed, ref, shallowRef, watch, onMounted, onBeforeUnmount } from 'vue'
import { Activity, Radio, Route, Clock3, ParkingCircle, CloudSun, Download, RotateCcw, Info, X, Play, Pause, Bike, CalendarDays, MapPin, Database, Check, ChevronDown, Focus, Timer, Navigation, Wind, Droplets, Layers3, ScanLine } from 'lucide-vue-next'
import Chart from './components/Chart.vue'
import CityMap from './components/CityMap.vue'
import { analyze, DATES, SLOTS, formatNumber as num, timeLabel, timestampLabel, downloadFile } from './lib/analysis'
import { advanceReplay } from './lib/playback'
import { dailyChart, trendChart, heatChart, matrixChart, demandChart, weatherChart } from './lib/charts'

const tabs=[
  {id:'overview',label:'城市总览',en:'CITY OVERVIEW',icon:Radio,title:'看见，一座城市的脉动。',description:'从每一次出发，感知厦门早高峰的流动与连接。'},
  {id:'flow',label:'空间流动',en:'SPATIAL FLOW',icon:Route,title:'每一条流线，都连接着日常。',description:'追踪网格间的出行联系，探索城市空间的隐形网络。'},
  {id:'temporal',label:'时间脉搏',en:'TEMPORAL PULSE',icon:Clock3,title:'城市苏醒，自有它的节奏。',description:'沿着真实时间，让清晨的每一次骑行重新发生。'},
  {id:'demand',label:'供需与停车',en:'DEMAND & PARKING',icon:ParkingCircle,title:'在流动之间，寻找平衡。',description:'从区域活动差额到停车空间，观察车辆的汇入与离开。'},
  {id:'environment',label:'天气与骑行',en:'WEATHER & MOBILITY',icon:CloudSun,title:'读懂出行，也看见环境。',description:'将天气放回城市背景，保留每个结论的观测边界。'}
]
const active=ref('overview'),data=shallowRef(null),loading=ref(true),error=ref(''),showInfo=ref(false),notice=ref(''),layer=ref('all-tracks'),selected=ref(null),focus=ref(null)
const filters=ref({day:-1,start:360,end:600,region:'all'}),clock=ref(8*3600+5*60),playing=ref(false),rate=ref(120)
const current=computed(()=>tabs.find(t=>t.id===active.value)),stats=computed(()=>data.value?analyze(data.value,filters.value):null)
const regionName=computed(()=>filters.value.region==='all'?'全部研究区域':data.value.regions.find(r=>r.id===filters.value.region)?.name)
const dateName=computed(()=>filters.value.day===-1?'五个工作日叠加':`${DATES[filters.value.day]} · 周${['一','二','三','四','五'][filters.value.day]}`)
const timeRange=computed(()=>`${timeLabel(filters.value.start)}—${timeLabel(filters.value.end)}`)
const ranked=computed(()=>stats.value?[...stats.value.cells].sort((a,b)=>b.out-a.out).filter(c=>c.out>0).slice(0,5):[])
const topFlows=computed(()=>stats.value?.od.filter(f=>f.origin!==f.destination).slice(0,6)||[])
const peakIndex=computed(()=>stats.value?stats.value.slots.indexOf(Math.max(...stats.value.slots)):0)
const peakLabel=computed(()=>stats.value?.total?`${SLOTS[peakIndex.value]}–${peakIndex.value===7?'10:00':SLOTS[peakIndex.value+1]}`:'—')
const dailyOption=computed(()=>dailyChart(stats.value,filters.value)),trendOption=computed(()=>trendChart(stats.value,filters.value,active.value==='temporal'))
const heatOption=computed(()=>heatChart(stats.value)),matrixOption=computed(()=>matrixChart(stats.value,ranked.value)),demandOption=computed(()=>demandChart(stats.value)),weatherOption=computed(()=>weatherChart(data.value,stats.value))
const windowBins=computed(()=>{
  if(!stats.value)return []
  const values=stats.value.slotContext.reduce((acc,row,day)=>acc.map((v,i)=>v+(filters.value.day===-1||day===filters.value.day?row[i]:0)),Array(8).fill(0))
  const max=Math.max(1,...values)
  return values.map((value,i)=>({value,height:8+value/max*35,label:SLOTS[i],selected:filters.value.start===360+i*30&&filters.value.end===390+i*30}))
})
const selectedWeather=computed(()=>filters.value.day===-1?null:data.value?.weather.find(w=>w.day===filters.value.day))
const dayDrop=computed(()=>stats.value?Math.round((1-stats.value.dailyContext[2]/Math.max(1,(stats.value.dailyContext.reduce((a,b)=>a+b,0)-stats.value.dailyContext[2])/4))*100):0)
const regionActivity=computed(()=>{if(!stats.value?.total)return 0;return stats.value.cells.filter(c=>c.out>0&&(filters.value.region==='all'||c.region===filters.value.region)).length})
const lookup=id=>stats.value.cells.find(c=>c.id===id)

let frame,previousFrame=0,noticeTimer
function animate(now){
  if(!previousFrame)previousFrame=now
  const elapsed=(now-previousFrame)/1000
  if(elapsed>=1/30){
    if(playing.value&&!document.hidden)clock.value=advanceReplay(clock.value,Math.min(elapsed,.25),rate.value,filters.value.start,filters.value.end)
    previousFrame=now
  }
  frame=requestAnimationFrame(animate)
}
function navigate(id){active.value=id;selected.value=null;if(id==='flow')layer.value='flow';else if(id==='demand')layer.value='demand';else if(id==='temporal')layer.value='tracks';else layer.value=id==='overview'?'all-tracks':'heat';if(id==='overview')playing.value=!window.matchMedia('(prefers-reduced-motion: reduce)').matches;if(id==='environment')playing.value=false}
function chooseLayer(value){layer.value=value;if(value==='all-tracks')playing.value=!window.matchMedia('(prefers-reduced-motion: reduce)').matches}
function showAllTracks(){reset();layer.value='all-tracks'}
function togglePlayback(){playing.value=!playing.value}
function selectCell(cell){selected.value=cell;focus.value={...cell}}
function selectDay(p){filters.value.day=filters.value.day===p.dataIndex?-1:p.dataIndex}
function chooseSlot(index){filters.value.start=360+index*30;filters.value.end=390+index*30;clock.value=filters.value.start*60;playing.value=false}
function selectTime(p){if(p.componentType==='series')chooseSlot(p.dataIndex)}
function selectHeat(p){filters.value.day=p.value[1];chooseSlot(p.value[0])}
function fullWindow(){filters.value.start=360;filters.value.end=600}
function reset(){playing.value=false;filters.value={day:-1,start:360,end:600,region:'all'};clock.value=29100;focus.value=null;selected.value=null}
function scrub(value){playing.value=false;clock.value=Math.min(filters.value.end*60-.01,Math.max(filters.value.start*60,Number(value)))}
function toast(text){notice.value=text;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>notice.value='',4000)}
function exportCsv(){const header='date,start_time,end_time,origin_grid,destination_grid,anonymous_bike_index,duration_seconds,straight_distance_m,matched_fence_index';const rows=stats.value.selected.map(t=>[DATES[t[0]],timestampLabel(t[1]),timestampLabel(t[2]),...t.slice(3)].join(','));downloadFile(`city-pulse-${filters.value.day===-1?'all':DATES[filters.value.day]}.csv`,[header,...rows].join('\n'),'text/csv');toast(`已导出 ${num(rows.length)} 条筛选订单`)}
async function load(){loading.value=true;error.value='';try{const response=await fetch('/data/city-pulse.json');if(!response.ok)throw Error(`HTTP ${response.status}`);const body=await response.json();if(!body.trips||!body.tracks[0]?.times)throw Error('请运行数据预处理，生成带逐点时间戳的数据');data.value=body;playing.value=!window.matchMedia('(prefers-reduced-motion: reduce)').matches}catch(e){error.value=e.message}finally{loading.value=false}}
function onKey(event){if(event.key==='Escape'){showInfo.value=false;selected.value=null}}
watch(()=>[filters.value.day,filters.value.start,filters.value.end,filters.value.region],()=>{selected.value=null;if(clock.value<filters.value.start*60||clock.value>=filters.value.end*60)clock.value=filters.value.start*60})
onMounted(()=>{load();frame=requestAnimationFrame(animate);window.addEventListener('keydown',onKey)})
onBeforeUnmount(()=>{cancelAnimationFrame(frame);clearTimeout(noticeTimer);window.removeEventListener('keydown',onKey)})
</script>

<template>
  <div class="app-shell">
    <header class="masthead">
      <a class="brand" href="#" @click.prevent="navigate('overview')"><span class="brand-symbol"><Activity :size="27" :stroke-width="1.8"/></span><span class="brand-wordmark">CITY<span>PULSE</span><small>城市脉搏 · 时空流动观测平台</small></span></a>
      <div class="city-identity"><span>厦门</span><b>XIAMEN</b><i></i><span class="identity-coordinate">24.49° N<br/>118.12° E</span></div>
      <div class="masthead-right"><div class="data-status"><span class="status-square"></span><span>真实数据 / 历史回放<small>2020.12.21 — 12.25 · UTC+8</small></span></div><button class="icon-button info-trigger" @click="showInfo=true" aria-label="数据与研究说明"><Info :size="20"/></button><button v-if="data" class="button export-button" @click="exportCsv"><Download :size="16"/>导出数据</button></div>
    </header>
    <div class="control-bar"><nav class="module-nav" aria-label="分析模块"><button v-for="tab in tabs" :key="tab.id" :class="{active:active===tab.id}" @click="navigate(tab.id)"><component :is="tab.icon" :size="17"/><span>{{tab.label}}</span></button></nav><div v-if="data" class="filter-controls"><label class="select-control"><CalendarDays :size="15"/><select v-model="filters.day" aria-label="筛选日期"><option :value="-1">全部日期 · 12.21–12.25</option><option v-for="(date,i) in DATES" :key="date" :value="i">{{date}} · 周{{['一','二','三','四','五'][i]}}</option></select><ChevronDown :size="14"/></label><label class="select-control region-select"><MapPin :size="15"/><select v-model="filters.region" aria-label="筛选区域"><option value="all">全部研究区域</option><option v-for="region in data.regions" :key="region.id" :value="region.id">{{region.name}}</option></select><ChevronDown :size="14"/></label><button class="icon-button reset-filter" @click="reset" aria-label="重置所有筛选"><RotateCcw :size="16"/></button></div></div>

    <main v-if="loading||error" class="loading-state"><div class="loading-orbit"><Activity :size="38"/></div><p class="eyebrow">CITY DATA / INITIALIZING</p><h1>{{error?'城市数据暂未就绪':'正在唤醒城市的脉搏'}}</h1><p>{{error||'读取真实订单、GPS 时间序列与地理空间数据'}}</p><button v-if="error" class="button" @click="load">重新加载</button></main>
    <main v-else>
      <section class="scene-stage" :class="{'weather-stage':active==='environment','full-tracks-stage':layer==='all-tracks'}">
        <CityMap :data="data" :stats="stats" :layer="layer" :filters="filters" :focus="focus" :clock="clock" :playing="playing" @select="selectCell" @layer="chooseLayer" @full="showAllTracks"/>
        <div class="stage-title"><div class="eyebrow"><span class="title-rule"></span>XIAMEN MOBILITY OBSERVATORY <span>/ {{current.en}}</span></div><h1>{{current.title}}</h1><p>{{current.description}}</p></div>

        <div class="left-stack">
          <section class="glass-panel primary-metric"><div class="panel-eyebrow">MOBILITY AT A GLANCE<Bike :size="17"/></div><p class="metric-label">选中窗口 · 有效骑行</p><div class="hero-number">{{num(stats.total)}}<small>次</small></div><div class="metric-window"><CalendarDays :size="13"/>{{filters.day===-1?'12.21 — 12.25':DATES[filters.day].slice(5)}}<i></i>{{timeRange}}</div><div class="metric-divider"></div><div class="fleet-metric"><span>活跃共享单车<small>按匿名车辆 ID 去重</small></span><strong>{{num(stats.bikes)}}<small>辆</small></strong></div><div class="compact-metrics"><div><span><Timer :size="14"/>平均骑行时长</span><strong>{{stats.duration.toFixed(1)}}<small>min</small></strong></div><div><span><Route :size="14"/>平均起终点距离</span><strong>{{stats.distance.toFixed(2)}}<small>km</small></strong></div></div><div class="metric-bottom">起终点距离为直线距离，非实际路径长度</div></section>

          <section v-if="active!=='environment'" class="glass-panel observation-panel"><div class="panel-heading"><h2>{{active==='demand'?'停车空间匹配':'观察窗口'}}</h2><span class="micro-label">{{active==='demand'?'PARKING':'OBSERVATION'}}</span></div><template v-if="active==='demand'"><div class="parking-value">{{stats.parkingRate===null?'—':(stats.parkingRate*100).toFixed(1)}}<small>%</small></div><div class="parking-progress"><i :style="{width:(stats.parkingRate||0)*100+'%'}"></i></div><p class="observation-copy">{{num(stats.parked)}} / {{num(stats.checked)}} 个终点落在已提供围栏内。未匹配不等于违规。</p></template><template v-else><div class="observation-values"><div><strong>{{regionActivity}}</strong><span>活跃空间网格</span></div><div><strong>{{filters.day===-1?'05':'01'}}</strong><span>观测工作日</span></div></div><div class="observation-range"><Clock3 :size="16"/><span>06:00 — 10:00</span><small>早高峰</small></div><p class="observation-copy">500 m 网格聚合 · {{regionName}}<br/>柱高表达活动强度，非真实建筑高度</p></template></section>
          <section v-else class="glass-panel observation-panel"><div class="panel-heading"><h2>气象观测</h2><CloudSun :size="18"/></div><div class="weather-focus"><CloudSun :size="36" :stroke-width="1.2"/><strong>{{selectedWeather?.temperature??'五日'}}<small>{{selectedWeather?'°C':'对比'}}</small></strong></div><p class="observation-copy">{{selectedWeather?selectedWeather.condition+' · 06:00–10:00 小时均温':'选择日期查看对应早高峰天气'}}<br/>降水原始观测缺失，未填为零。</p></section>
        </div>

        <div class="right-stack"><div id="full-track-dock"></div>
          <section v-if="active!=='environment'" class="glass-panel daily-panel"><div class="panel-heading"><h2>每日骑行分布</h2><span class="panel-unit">次 / DAY</span></div><Chart :option="dailyOption" height="175px" @select="selectDay"/><div class="panel-footnote"><span class="mini-key amber"></span>12.23 小雨代码日<span>点击筛选日期</span></div></section>
          <section v-else class="glass-panel daily-weather"><div class="panel-heading"><h2>天气与出行</h2><span class="panel-unit">5 DAYS</span></div><button v-for="weather in data.weather" :key="weather.day" class="weather-day" :class="{selected:filters.day===weather.day}" @click="filters.day=filters.day===weather.day?-1:weather.day"><span>{{DATES[weather.day].slice(5)}}</span><span>{{weather.condition}}</span><strong>{{weather.temperature}}<small>°C</small></strong></button><div class="panel-footnote">日级气象对比，不作因果推断</div></section>

          <section class="glass-panel rank-panel"><div class="panel-heading"><h2>{{active==='demand'?'围栏使用排行':active==='flow'?'高频空间联系':'热门出发网格'}}</h2><span class="panel-unit">TOP {{active==='flow'?'4':'5'}}</span></div>
            <div v-if="active==='demand'" class="rank-list"><button v-for="fence in stats.fenceCounts.slice(0,5)" :key="fence.index" @click="layer='fences';selectCell({name:'围栏 '+fence.id,fence:true,in:fence.count,lat:fence.points[0][1],lng:fence.points[0][0]})"><span class="rank-info"><span>{{fence.id}}</span><i><b :style="{width:fence.count/(stats.fenceCounts[0]?.count||1)*100+'%'}"></b></i></span><strong>{{num(fence.count)}}</strong><Focus :size="14"/></button></div>
            <div v-else-if="active==='flow'" class="flow-mini-list"><button v-for="flow in topFlows.slice(0,4)" :key="flow.origin+':'+flow.destination" @click="selectCell(lookup(flow.origin))"><span>{{lookup(flow.origin)?.name}}<small>至 {{lookup(flow.destination)?.name}}</small></span><strong>{{num(flow.count)}}</strong></button></div>
            <div v-else class="rank-list"><button v-for="cell in ranked" :key="cell.id" @click="selectCell(cell)"><span class="rank-info"><span>{{cell.name}}</span><i><b :style="{width:cell.out/(ranked[0]?.out||1)*100+'%'}"></b></i></span><strong>{{num(cell.out)}}</strong><Focus :size="14"/></button></div><p v-if="!stats.total" class="empty-copy">当前筛选没有有效订单</p><div class="rank-footer"><ScanLine :size="13"/><span>点击条目，聚焦空间位置</span></div>
          </section>
          <div class="scene-note"><span class="note-accent"></span><span>{{active==='demand'?'活动差额 ≠ 实时车辆库存':active==='flow'?'OD 表达联系，GPS 记录实际采样路径':active==='environment'?'五日样本仅支持探索性天气对比':'历史数据驱动 · 保留观测边界'}}</span></div>
        </div>

        <Transition name="selection"><section v-if="selected" class="selection-card"><div class="selection-icon"><MapPin :size="18"/></div><div><span class="micro-label">{{selected.fence?'PARKING ZONE':'SELECTED GRID'}}</span><h3>{{selected.name}}</h3><p v-if="selected.fence">选中出发订单的最终停车 {{num(selected.in)}} 次</p><p v-else>解锁 {{num(selected.out)}}<i></i>上锁 {{num(selected.in)}}<i></i>净需求 {{selected.net>0?'+':''}}{{num(selected.net)}}</p></div><button class="icon-button" @click="selected=null" aria-label="关闭选中区域详情"><X :size="17"/></button></section></Transition>

        <section class="playback-panel" aria-label="历史时间回放"><div class="playback-main"><button class="play-button" @click="togglePlayback" :aria-label="playing?'暂停时间播放':'播放时间轴'"><Pause v-if="playing" :size="19" fill="currentColor"/><Play v-else :size="18" fill="currentColor"/></button><div class="playback-clock"><span>历史时间 / UTC+8</span><strong>{{timestampLabel(clock/60)}}</strong></div><div class="timeline-area"><div class="timeline-histogram"><button v-for="(bin,i) in windowBins" :key="bin.label" :title="bin.label+' · '+num(bin.value)+' 次'" :aria-label="'筛选 '+bin.label+' 时段'" @click="chooseSlot(i)" :class="{selected:bin.selected,outside:360+i*30<filters.start||360+i*30>=filters.end}"><i :style="{height:bin.height+'px'}"></i></button></div><input type="range" :min="filters.start*60" :max="filters.end*60-1" :value="clock" step="1" @input="scrub($event.target.value)" aria-label="GPS 历史回放时间轴"/><div class="timeline-labels"><span>{{timeLabel(filters.start)}}</span><span>{{timeLabel((filters.start+filters.end)/2)}}</span><span>{{timeLabel(filters.end)}}</span></div></div><label class="speed-control"><select v-model="rate" aria-label="播放速度"><option :value="60">60×</option><option :value="120">120×</option><option :value="240">240×</option></select><ChevronDown :size="13"/></label><button class="window-button" @click="fullWindow" :class="{active:filters.end-filters.start===240}">全时段</button></div><div class="playback-caption"><span><span class="playback-indicator" :class="{playing}"></span>{{playing?'正在回放':'回放已暂停'}}<i></i>{{dateName}}</span><span>{{layer==='all-tracks'?'全量 GPS 时间驱动 · 180 秒拖尾 · 淡线保留整个时段':'逐点 GPS 时间驱动 · 回放为抽样片段'}}</span></div></section>
      </section>

      <section class="analysis-section"><div class="analysis-section-heading"><div><span class="eyebrow">BEYOND THE MAP</span><h2>{{active==='flow'?'空间关系，进一步展开。':active==='demand'?'理解活动差额与停车空间。':active==='environment'?'让环境与出行，在数据中相遇。':'把城市的节奏，放回时间里。'}}</h2></div><span>{{regionName}}<i></i>{{timeRange}}</span></div>
        <div v-if="active==='overview'||active==='temporal'" class="analysis-grid"><article class="analysis-card"><div class="panel-heading"><div><span class="micro-label">MORNING RHYTHM</span><h3>{{active==='temporal'?'五日骑行节奏对比':'早高峰骑行脉搏'}}</h3></div><span class="chart-key"><i></i>出发订单</span></div><Chart :option="trendOption" height="265px" @select="selectTime"/><p class="chart-note">{{active==='temporal'?'保留完整跨日曲线作为比较背景；点击时间点联动地图。':'最高活跃时段 '+peakLabel+'。仅展示 06:00–10:00 观测范围。'}}</p></article><article class="analysis-card"><div class="panel-heading"><div><span class="micro-label">TIME × DATE</span><h3>日期与时段活动矩阵</h3></div><Layers3 :size="18"/></div><Chart :option="heatOption" height="265px" @select="selectHeat"/><p class="chart-note">点击色块同时筛选日期与 30 分钟时段。</p></article></div>
        <div v-else-if="active==='flow'" class="analysis-grid"><article class="analysis-card"><div class="panel-heading"><div><span class="micro-label">ORIGIN × DESTINATION</span><h3>热门网格 OD 关系矩阵</h3></div></div><Chart :option="matrixOption" height="320px"/><p class="chart-note">横轴起点，纵轴终点；取解锁量前五网格，包含网格内骑行。</p></article><article class="analysis-card"><div class="panel-heading"><div><span class="micro-label">SPATIAL CONNECTIONS</span><h3>高频起终点联系</h3></div><span class="panel-unit">订单 / 次</span></div><div class="od-table"><div class="od-row table-header"><span>起点网格</span><span>终点网格</span><span>订单量</span></div><button v-for="flow in topFlows" class="od-row" :key="flow.origin+':'+flow.destination" @click="selectCell(lookup(flow.origin));layer='flow'"><span>{{lookup(flow.origin)?.name}}</span><span>{{lookup(flow.destination)?.name}}</span><strong>{{num(flow.count)}}</strong></button></div><p class="chart-note">OD 弧线编码联系；沿弧移动的光点用于提示方向，不表示真实车辆位置。</p></article></div>
        <div v-else-if="active==='demand'" class="analysis-grid"><article class="analysis-card"><div class="panel-heading"><div><span class="micro-label">ACTIVITY BALANCE</span><h3>高差额网格流入与流出</h3></div></div><Chart :option="demandOption" height="320px"/></article><article class="analysis-card demand-explainer"><div class="panel-heading"><div><span class="micro-label">READ THE SIGNAL</span><h3>如何理解区域供需</h3></div><Info :size="18"/></div><div class="demand-formula">净需求 <span>=</span> 解锁次数 <span>−</span> 上锁次数</div><div class="explain-row"><span class="explain-symbol positive">+</span><div><strong>正值 · 活动净流出</strong><p>同一时段内解锁多于上锁，提示较强的取车活动。</p></div></div><div class="explain-row"><span class="explain-symbol negative">−</span><div><strong>负值 · 活动净流入</strong><p>同一时段内上锁多于解锁，车辆活动呈现汇入。</p></div></div><p class="chart-note">解锁和上锁按各自时间独立计数；缺少期初库存与调度记录，不能直接认定缺车或过量投放。</p></article></div>
        <div v-else class="analysis-grid"><article class="analysis-card"><div class="panel-heading"><div><span class="micro-label">WEATHER CONTEXT</span><h3>温度与骑行量</h3></div><span class="panel-unit">日级配对观测</span></div><Chart :option="weatherOption" height="300px"/><p class="chart-note">温度为 06:00–10:00 小时均值；琥珀色表示天气代码包含雨。</p></article><article class="analysis-card weather-table-card"><div class="panel-heading"><div><span class="micro-label">FIVE-DAY OBSERVATIONS</span><h3>每日天气与骑行记录</h3></div></div><div class="weather-table"><div class="weather-row table-header"><span>日期</span><span>天气</span><span>均温</span><span>订单</span></div><button class="weather-row" v-for="w in data.weather" :key="w.day" @click="filters.day=filters.day===w.day?-1:w.day" :class="{selected:filters.day===w.day}"><span>{{DATES[w.day].slice(5)}}</span><span>{{w.condition}}</span><span>{{w.temperature}} °C</span><strong>{{num(stats.dailyContext[w.day])}}</strong></button></div><p class="chart-note">12.23 订单较其他四日均值{{dayDrop>=0?'低':'高'}}约 {{Math.abs(dayDrop)}}%。这是同期现象，五日样本不能建立天气因果关系。</p></article></div>
      </section>
      <footer class="page-footer"><span><Database :size="14"/>真实研究数据<em>·</em>WGS84<em>·</em>UTC+8<em>·</em>{{num(data.trips.length)}} 条有效订单</span><button @click="showInfo=true">数据来源与观测边界</button><span>CITY PULSE <em>/</em> XIAMEN</span></footer>
    </main>

    <Transition name="toast"><div v-if="notice" class="toast-message"><Check :size="17"/>{{notice}}</div></Transition>
    <div v-if="showInfo" class="modal-backdrop" @click.self="showInfo=false"><section class="info-dialog" role="dialog" aria-modal="true" aria-labelledby="data-title"><div class="modal-heading"><span class="eyebrow">DATA & METHODOLOGY</span><button class="icon-button" @click="showInfo=false" aria-label="关闭数据说明"><X :size="21"/></button></div><h2 id="data-title">每一次洞察，都有数据的边界。</h2><p>厦门，2020 年 12 月 21–25 日，工作日早高峰 06:00–10:00。此处回放历史记录，不是实时车辆服务。</p><div class="method-list"><article><h3>真实数据来源</h3><p>Cai et al., Scientific Data (2026)。原始数据采用 CC BY-NC 4.0，用于非商业课程研究。</p><div class="source-links"><a href="https://www.nature.com/articles/s41597-025-06534-z" target="_blank" rel="noreferrer">数据论文</a><a href="https://doi.org/10.5281/zenodo.17415891" target="_blank" rel="noreferrer">Zenodo 数据仓库</a></div></article><article><h3>统计与空间</h3><p>有效订单时长为 60–3600 秒；车辆按匿名 ID 去重。解锁、上锁分别按实际事件时间计数。网格约 500 m；片区按邻近参考中心分组，非行政边界。立体柱高表示活动强度，非建筑高度。</p></article><article><h3>轨迹与动画</h3><p>全量轨迹层以全部有效 GPS 记录驱动时间回放，淡线保留整个筛选时段；包含静止点、短片段和孤立点；按日期分块加载，无条数上限。异常速度、逆序时间或大于 120 秒的间隔只断开连线，不丢弃有效记录。全时段保留 10:00 结束端点；片区按每个 GPS 点的邻近参考中心筛选。轨迹回放层则使用逐日抽样片段，保留原始点时间戳；车辆头部在相邻点之间线性插值，未做道路匹配。五日叠加模式将不同日期映射到同一天内时刻。OD 光点只提示关系方向，不表示车辆实际位置。</p></article><article><h3>研究限制</h3><p>净需求不是库存，围栏匹配不是违规认定；降水缺失值未补成零，天气仅作探索性对比。底图是当前地理背景，不是 2020 年历史路网。不能由五天早高峰推断全年规律。</p></article></div><button class="button primary" @click="showInfo=false">返回城市观测</button></section></div>
  </div>
</template>
