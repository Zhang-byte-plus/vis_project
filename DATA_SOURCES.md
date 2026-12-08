# 数据来源与归属

## 共享单车数据

- 仓库：<https://doi.org/10.5281/zenodo.17415891>
- 论文：<https://www.nature.com/articles/s41597-025-06534-z>
- 数据题名：Comprehensive spatiotemporal dataset of shared bicycle operations in Xiamen China
- 下载日期：2026-12-01
- ZIP MD5：`424170f200889440fd3ef473f38537a3`，与 Zenodo 文件清单一致。
- 订单源文件 SHA-256：`438976d9926b71237d845fbd34bc4c31dec135a519e0b660895dde0d7b2a240a`
- 数据许可：[CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)，保留于 `zenodo-record.json` 的 `metadata.license`；限非商业使用，再分发时注明作者、来源和所作修改。
- 原始文件只读保留于 `data/raw/xiamen/`；网站使用从原数据清洗、聚合、完整 GPS 二进制编码及回放抽样的衍生数据。未创建虚构订单、轨迹或气象观测。

## OpenStreetMap

- © OpenStreetMap contributors，数据采用 [ODbL](https://www.openstreetmap.org/copyright) 许可。
- 读取接口：`https://overpass.kumi.systems/api/interpreter`。
- 查询范围与要素见 `data/osm-query.txt`。下载日期 2026-12-01。
- `public/data/basemap.geojson` 中 `kind=road/water/park` 的要素来自 OSM，保留道路类别与原始名称，进行了坐标精度简化。
- 页面保留 OpenStreetMap 归属链接。再分发 OSM 衍生数据库时遵守 ODbL 的署名及相同方式共享义务。
- 当前地图仅为导航背景，不是 2020 年历史路网，不用于推断当年道路施工、道路通行条件或精确骑行路径。

## Natural Earth

- [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) 1:10m Land，公共领域。
- 原始文件：`https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_land.geojson`
- `public/data/basemap.geojson` 中 `kind=land` 来自该数据，经过矩形裁剪。
- 海岸线经过概化，不作为围栏、停车合规性或道路级分析依据。

## 软件

Vue、Vite、ECharts、Leaflet、Lucide 图标各自遵循其上游开源许可；版本锁定于 `package-lock.json`。本地运行不调用收费地图 API，也不要求地图服务账户。
