"""Clip Natural Earth public-domain land and OSM ODbL roads into local GeoJSON.
No geospatial dependencies required. Sutherland-Hodgman rectangle clipping.
"""
from pathlib import Path
import json
ROOT=Path(__file__).resolve().parents[1]
BBOX=(117.88,24.35,118.42,24.80)
def clip_ring(ring):
    points=ring[:-1] if ring and ring[0]==ring[-1] else ring[:]
    for axis,limit,greater in [(0,BBOX[0],True),(0,BBOX[2],False),(1,BBOX[1],True),(1,BBOX[3],False)]:
        if not points:return []
        clipped=[];previous=points[-1]
        def inside(p):return p[axis]>=limit if greater else p[axis]<=limit
        for p in points:
            a,b=inside(previous),inside(p)
            if a!=b:
                t=(limit-previous[axis])/(p[axis]-previous[axis]);clipped.append([previous[0]+t*(p[0]-previous[0]),previous[1]+t*(p[1]-previous[1])])
            if b:clipped.append(p)
            previous=p
        points=clipped
    points=[[round(x,6),round(y,6)] for x,y in points]
    return points+[points[0]] if len(points)>=3 else []

def main():
    raw=json.loads((ROOT/'data/raw/natural-earth-land.geojson').read_text(encoding='utf-8'));features=[]
    for feature in raw['features']:
        g=feature['geometry'];polygons=g['coordinates'] if g['type']=='MultiPolygon' else [g['coordinates']]
        for polygon in polygons:
            outer=clip_ring(polygon[0])
            if not outer:continue
            rings=[outer]+[r for ring in polygon[1:] if (r:=clip_ring(ring))]
            features.append({'type':'Feature','properties':{'kind':'land'},'geometry':{'type':'Polygon','coordinates':rings}})
    osm=ROOT/'data/raw/osm-xiamen.json'
    if osm.exists():
        for way in json.loads(osm.read_text(encoding='utf-8'))['elements']:
            points=[[round(p['lon'],6),round(p['lat'],6)] for p in way.get('geometry',[])];tags=way.get('tags',{})
            if len(points)<2:continue
            kind='road' if 'highway' in tags else 'water' if tags.get('natural')=='water' else 'park'
            if kind!='road' and (len(points)<4 or points[0]!=points[-1]):continue
            features.append({'type':'Feature','properties':{'kind':kind,'class':tags.get('highway',''),'name':tags.get('name','')},'geometry':{'type':'LineString' if kind=='road' else 'Polygon','coordinates':points if kind=='road' else [points]}})
    result={'type':'FeatureCollection','source':{'land':'Natural Earth 1:10m public domain','roads':'OpenStreetMap contributors, ODbL, downloaded 2026-12-01' if osm.exists() else None},'features':features}
    out=ROOT/'public/data/basemap.geojson';out.parent.mkdir(parents=True,exist_ok=True);out.write_text(json.dumps(result,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
    print(f'{len(features)} vector features, {out.stat().st_size:,} bytes')
if __name__=='__main__':main()
