import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { analyze, DATES, SLOTS, formatNumber as n } from '../src/lib/analysis.js'
const data=JSON.parse(await readFile('public/data/city-pulse.json','utf8'))
const full=JSON.parse(await readFile('public/data/full-tracks/manifest.json','utf8'))
const stats=analyze(data,{day:-1,start:360,end:600,region:'all'}),audit=data.meta.audit
const cells=new Map(data.cells.map(c=>[c.id,c])),peak=Math.max(...stats.slots),peakIndex=stats.slots.indexOf(peak)
const daily=data.weather.map(w=>`| ${DATES[w.day]} | ${n(stats.days[w.day])} | ${w.temperature??'缺失'} | ${w.condition} | 缺失 |`).join('\n')
const slotRows=stats.slots.map((v,i)=>`| ${SLOTS[i]}–${i===7?'10:00':SLOTS[i+1]} | ${n(v)} | ${(v/stats.total*100).toFixed(2)}% |`).join('\n')
const top=[...stats.cells].sort((a,b)=>b.out-a.out).slice(0,5)
const od=stats.od.filter(f=>f.origin!==f.destination).slice(0,5)
const otherMean=(stats.total-stats.days[2])/4,decrease=(1-stats.days[2]/otherMean)*100
const net=[...stats.cells].sort((a,b)=>Math.abs(b.net)-Math.abs(a.net)).slice(0,5)
const text=`# CITY PULSE · 城市脉搏：项目分析报告

本报告由命令 node scripts/write_report.mjs 根据本地真实处理结果重新计算生成。观测期为 2020-12-21 至 2020-12-25，每日 06:00–10:00，WGS84 坐标、UTC+8。报告中的描述性结果均针对该数据窗口。

## 1. 项目目标与系统实现

以地图为探索中心，将共享单车的时间节奏、空间联系和停车活动放入统一交互流程。系统包含骑行总览、空间流动、时间脉搏、供需与停车、天气与骑行五个模块，支持日期与片区筛选、30 分钟时段、自动播放、图表与地图联动、地图缩放定位、订单 CSV 导出。

前端采用 Vue 3、ECharts、deck.gl，使用深色三维地理场景、立体活动柱和逐点时间轨迹拖尾；无可用 WebGL2 时使用 Leaflet 兼容视图。Python 标准库完成流式文件读取、事件配对、数据清洗、网格聚合、围栏空间匹配和轨迹抽样。无需数据库或地图密钥即可本地运行。正式展示使用真实数据，没有使用模拟订单补齐界面。

## 2. 数据出处与可复现性

源数据来自 [Zenodo 17415891](https://doi.org/10.5281/zenodo.17415891)，数据论文为 [Cai et al., Scientific Data (2026)](https://www.nature.com/articles/s41597-025-06534-z)。下载 ZIP 的 MD5 为 424170f200889440fd3ef473f38537a3，已与仓库元数据核对。源数据许可为 CC BY-NC 4.0。

必须记录的实际文件差异：订单、轨迹与围栏文件扩展名虽为 CSV，实际为 OOXML 工作簿；订单的日期使用 Excel 序列号，车辆 ID 仅在组首出现、其余行为空白；围栏字段为 FENCE_ID 与 FENCE_LOC。程序按文件签名选择解析器，并在同一文件内前向填充车辆 ID。

### 数据清洗账目

| 项目 | 实际数量 / 处理 |
| --- | ---: |
| 原始锁状态事件 | ${n(audit.order_event_rows)} |
| 原始候选起终点对 | ${n(audit.order_event_rows/2)} |
| 车辆 ID 前向填充行数 | ${n(audit.forward_filled_bike_rows)} |
| 时长不在 60–3600 秒内而排除 | ${n(audit.duration_rejected)} |
| 起终点日期不一致而排除 | ${n(audit.cross_key_pair_rejected)} |
| 保留有效订单 | ${n(stats.total)} |
| 有效订单中的去重车辆 | ${n(stats.bikes)} |
| 活动空间网格 | ${n(data.cells.length)} |
| 围栏几何记录 | ${n(data.fences.length)} |
| 不同原始围栏 ID | ${n(audit.fence_distinct_ids)} |
| 同 ID 下保留的额外几何 | ${n(audit.fence_extra_geometry)} |
| 读取 GPS 采样点 | ${n(audit.trajectory_source_points)} |
| 因超过 50 km/h 而打断的轨迹边 | ${n(audit.trajectory_speed_breaks)} |
| 满足回放候选长度与位移条件的片段 | ${n(audit.trajectory_valid_segments)} |
| 时间回放抽样 | ${n(data.tracks.length)} 段，每日 360 段 |

${n(audit.order_event_rows/2)} − ${n(audit.duration_rejected)} − ${n(audit.cross_key_pair_rejected)} = ${n(stats.total)}，清洗账目闭合。此口径与论文中的清洗结果不完全相同，网页使用实际运行结果。论文摘要的围栏数量也不替代下载包实测数量。五个重复围栏 ID 对应不同多边形，保留全部几何，以显示后缀区分，并保存 sourceId。

## 3. 总体骑行特征

有效订单共 **${n(stats.total)} 次**，涉及 **${n(stats.bikes)} 辆车**。平均骑行时长为 **${stats.duration.toFixed(2)} 分钟**，平均起终点直线距离为 **${stats.distance.toFixed(3)} km**。距离采用 WGS84 坐标的大圆距离，并非 GPS 道路轨迹长度。

### 每日订单与天气背景

| 日期 | 有效订单 | 早高峰均温 / °C | 小时天气众数 | 降水 / mm |
| --- | ---: | ---: | --- | --- |
${daily}

12 月 23 日订单量为 ${n(stats.days[2])} 次，比其他四日的均值 ${n(otherMean)} 次低约 **${decrease.toFixed(1)}%**。该日天气代码主要为小雨。这是同时发生的描述性现象，不能将差额全部归因为降雨；日期差异、观测覆盖及其他未观测因素没有被控制。原 PRCP 字段为空，所以没有给出降水强度结论。

### 早高峰节奏

| 出发时段 | 有效订单 | 占比 |
| --- | ---: | ---: |
${slotRows}

最高活跃时段为 **${SLOTS[peakIndex]}–${peakIndex===7?'10:00':SLOTS[peakIndex+1]}**，包含 ${n(peak)} 条出发订单，占全部有效订单 ${(peak/stats.total*100).toFixed(2)}%。该结果只描述本数据集中的早高峰；没有晚高峰、周末与全天观测，不对全天峰值或季节规律作推断。

## 4. 空间活动与 OD 联系

将起终点归入 0.005° 经度 × 0.0045° 纬度网格，约 500 m。地图展示位置为网格内实际起终点坐标均值；网格名称使用邻近参考点与网格序号，不能解释成车站本身的订单或行政区统计。

### 解锁量前五网格

| 网格 | 解锁 / 次 | 上锁 / 次 | 净需求 / 次 |
| --- | ---: | ---: | ---: |
${top.map(c=>`| ${c.name} | ${n(c.out)} | ${n(c.in)} | ${c.net>0?'+':''}${n(c.net)} |`).join('\n')}

### 不同网格间高频联系

| 起点网格 | 终点网格 | 骑行次数 |
| --- | --- | ---: |
${od.map(f=>`| ${cells.get(f.origin).name} | ${cells.get(f.destination).name} | ${n(f.count)} |`).join('\n')}

OD 连线只编码网格间联系，线宽编码次数、动画及终点色点编码方向。实际路径由 GPS 图层提供，数据为真实采样片段，未做地图匹配。轨迹依据车辆、单调时间、最大 120 秒间隔和不超过 50 km/h 的边进行分段，再以随机种子 20201221 逐日蓄水池抽样。轨迹样本不是路段流量总体估计。默认的全量轨迹层另行保留源文件全部 ${n(full.totals.points)} 条 GPS 记录、${n(full.totals.paths)} 个片段，包含静止点、短片段与 ${n(full.totals.singletonPaths)} 个单点片段；无效 ${n(full.totals.invalidRows)} 条。全量层不抽样、不限制条数；超速与时间间断仅断线保点。

三维热点层以六棱活动柱表达空间网格，每根柱对应已有活动网格，柱高按当前筛选内相对次数的 0.72 次幂映射，不能当作真实建筑或跨筛选直接比较高度。GPS 片段保留每个采样点的真实时间戳，移动头部在相邻点间线性插值，180 秒拖尾表现近期路径；五日叠加按同一天内时间回放。兼容模式的热点层使用屏幕空间核平滑。颜色与高度均为相对活动强度，不是人口标准化出行率，也不表示统计显著性。

## 5. 供需与停车分析

定义网格净需求为时间窗口内的解锁事件数减去上锁事件数。上锁按自身发生时间计入，允许一条在选中时间之前出发的订单在该时段贡献流入。跨越 10:00 的上锁不强行归入 06:00–10:00。

| 绝对差额较大的网格 | 解锁 / 次 | 上锁 / 次 | 净需求 / 次 |
| --- | ---: | ---: | ---: |
${net.map(c=>`| ${c.name} | ${n(c.out)} | ${n(c.in)} | ${c.net>0?'+':''}${n(c.net)} |`).join('\n')}

正净需求表示活动净流出，负值表示活动净流入；没有期初库存与调度记录，不能直接证明缺车或车辆过量。记录集若缺少窗口前出发、窗口内返回的订单，对应流入也不可观测，指标仍受数据覆盖限制。

在本次提供的围栏几何下，${n(stats.parked)} 个订单终点被匹配到多边形内，占 ${n(stats.checked)} 个已检查终点的 **${(stats.parkingRate*100).toFixed(2)}%**。该值较低，需要优先核查围栏覆盖、坐标精度与资料完整性，**不能把剩余比例称为违停率**。严格按原数据 WGS84 声明叠加，没有为了提高匹配率而任意转换或平移坐标。多边形边界算匹配；重叠围栏取源文件中第一个匹配，以避免重复计数。

## 6. 可视化与交互设计

| 研究问题 | 图形编码 | 交互 |
| --- | --- | --- |
| 哪个日期订单多 | 柱高表示有效订单 | 点击筛选日期 |
| 早高峰怎样变化 | 时间曲线、日期×时段热力图 | 点击时间点或色块联动地图 |
| 活动集中在哪里 | 真实网格点与核平滑热点 | 悬停查看、点击定位 |
| 网格之间怎样联系 | OD 弯曲连线、关系矩阵、排行 | 切换 OD 图层、点击排行 |
| 实际路径怎样分布 | 全量 GPS 点与连续连线 | 日期、时段与逐点片区过滤；强度只改变亮度 |
| 历史车辆怎样移动 | 抽样 GPS 时间拖尾 | 真实点时间、线性插值、倍速回放 |
| 活动差额在哪里 | 供需圆点颜色区分正负、大小编码绝对值 | 筛选日期和时段 |
| 停车是否落在提供的围栏内 | 围栏多边形与实际停车点叠加 | 点击围栏及围栏排行定位 |
| 天气和骑行有何共同变化 | 日级表格与温度散点 | 保留跨日背景对比 |

所有模块共用日期、时间、片区状态。每日柱形保留跨日期背景但服从当前时间及片区；日期×时段图与跨日曲线保留完整背景。指标卡和地图服从当前全部筛选。片区筛选含起点或终点位于该片区的订单；抽样回放按起点片区筛选，全量 GPS 按逐点片区筛选，过滤后不跨被排除点连线。全量时段包含 10:00 最终结束端点。CSV 导出与当前指标中的出发订单一致。

## 7. 地图背景、性能与验证

本地底图由 Natural Earth 公共领域陆地边界与 OpenStreetMap ODbL 的道路、水域、公园组成。底图范围 117.88–118.42°E、24.35–24.80°N，海岸线为概化数据。OSM 是下载时的导航背景，不是 2020 年历史路网，也不用于围栏空间匹配。

订单文件约 ${(Buffer.byteLength(JSON.stringify(data))/1e6).toFixed(2)} MB；全量 GPS 按日期读取 ${(full.chunks.reduce((sum,c)=>sum+c.bytes,0)/1e6).toFixed(2)} MB 的二进制块，以 typed arrays 提交全部 ${n(full.totals.points)} 条记录；保留加载进度、覆盖统计和日期缓存。立体热区动画最多显示 900 段轨迹，抽样回放图层最多 1,500 段，保留与统计窗口相交的片段。兼容地图模式最多显示约 500 段 GPS 和视野内 1,500 个围栏。前端通过 shallowRef 避免为订单明细创建深层响应式代理。ECharts 图表由 ResizeObserver 更新大小，并在卸载时释放；GPU 场景卸载时释放 Deck 实例。

自动测试覆盖左闭右开时间边界、车辆去重、上锁独立计时、片区交叉选择、无数据情况、秒级导出时间、真实数据订单及 OD 守恒、所有明细引用有效性、轨迹逐日抽样覆盖、天气缺失值、本地底图要素完整性，全量 GPS 总数与时间/片区分区守恒、逐边连续性、断点与单点保留、全量动态插值、时间块边界跨越、无数量上限、取消恢复和损坏文件处理，以及 Python 日期解析、距离计算和多边形边界判断。生产构建使用 npm run build。浏览器交互验证记录另见 docs/验证记录.md。

## 8. 结论与后续工作

本项目完成了从真实源文件审计到交互式探索的可复现流程。结果显示观测窗口内存在清晰的早高峰时间峰值、网格间不同强度的出行联系与局部活动差额；同时暴露了源数据文件格式、重复围栏 ID 与降水缺失等需要明确处理的问题。

结论严格限于五个工作日的早高峰。若扩展到运营建议，应补充期初库存、调度记录、更完整围栏、历史路网和长期天气与订单观测；在此之前不对全年规律、因果天气效应或停车违规率作确定判断。
`
await mkdir('docs',{recursive:true})
await writeFile('docs/项目分析报告.md',text)
await writeFile('data/summary.json',JSON.stringify({total:stats.total,bikes:stats.bikes,averageDurationMinutes:stats.duration,averageStraightDistanceKm:stats.distance,daily:stats.days,slots:stats.slots,parkingRate:stats.parkingRate,topCells:top},null,2))
process.stdout.write(`Report written for ${n(stats.total)} real trips\n`)
