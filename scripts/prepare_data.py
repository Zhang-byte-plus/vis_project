"""Reproducible, dependency-free processing of Zenodo 17415891.

Run: python scripts/prepare_data.py --raw data/raw/xiamen
Files labelled CSV can contain OOXML workbooks: inspect signatures first.
No interpolation, synthetic orders, weather imputation, or road matching.
"""
from __future__ import annotations
from pathlib import Path
from datetime import datetime, timedelta
from collections import Counter, defaultdict
import argparse, csv, hashlib, json, math, random, sys
from inspect_data import rows

DATES = [f'2020-12-{d}' for d in range(21,26)]
REGIONS = [
    {'id':'zhongshan','name':'中山路周边','lng':118.083,'lat':24.455},
    {'id':'station','name':'厦门站周边','lng':118.117,'lat':24.470},
    {'id':'yundang','name':'筼筜湖周边','lng':118.098,'lat':24.489},
    {'id':'huli','name':'湖里中心周边','lng':118.128,'lat':24.510},
    {'id':'wuyuan','name':'五缘湾周边','lng':118.170,'lat':24.521},
    {'id':'airport','name':'高崎机场周边','lng':118.132,'lat':24.545},
    {'id':'haicang','name':'海沧周边','lng':118.035,'lat':24.494},
    {'id':'jimei','name':'集美周边','lng':118.100,'lat':24.580},
    {'id':'xiangan','name':'翔安周边','lng':118.245,'lat':24.610},
    {'id':'tongan','name':'同安周边','lng':118.145,'lat':24.710},
    {'id':'east','name':'岛东南周边','lng':118.180,'lat':24.465},
]

def region_for(lng,lat):
    return min(REGIONS,key=lambda r:((r['lng']-lng)*.91)**2+(r['lat']-lat)**2)

def finite(value):
    try:
        x=float(value)
        return x if math.isfinite(x) else None
    except (TypeError,ValueError): return None

def coordinate(lng,lat):
    x,y=finite(lng),finite(lat)
    return (x,y) if x is not None and y is not None and 117.8<=x<=118.6 and 24.3<=y<=24.95 else None

def seconds(value):
    if value is None: return None
    text=str(value).strip()
    if ':' in text:
        try:
            p=text.split(' ')[-1].split(':')
            return int(p[0])*3600+int(p[1])*60+float(p[2])
        except (ValueError,IndexError): return None
    number=finite(value)
    return round((number%1)*86400) if number is not None else None

def date_string(value):
    if value is None: return None
    value=str(value).strip()
    try:
        if '-' in value or '/' in value:
            return value[:10].replace('/','-')
        return (datetime(1899,12,30)+timedelta(days=int(float(value)))).strftime('%Y-%m-%d')
    except (ValueError,OverflowError): return None

def haversine(a,b):
    lng1,lat1,lng2,lat2=map(math.radians,(*a,*b))
    h=math.sin((lat2-lat1)/2)**2+math.cos(lat1)*math.cos(lat2)*math.sin((lng2-lng1)/2)**2
    return 6371008.8*2*math.asin(min(1,math.sqrt(h)))

def covers(point, polygon):
    """Ray casting with explicit boundary inclusion (WGS84 degree tolerance)."""
    x,y=point; inside=False
    for i,a in enumerate(polygon):
        b=polygon[(i+1)%len(polygon)]; ax,ay=a; bx,by=b
        cross=(x-ax)*(by-ay)-(y-ay)*(bx-ax)
        if abs(cross)<1e-13 and min(ax,bx)-1e-10<=x<=max(ax,bx)+1e-10 and min(ay,by)-1e-10<=y<=max(ay,by)+1e-10: return True
        if (ay>y)!=(by>y) and x<(bx-ax)*(y-ay)/(by-ay)+ax: inside=not inside
    return inside

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--raw',type=Path,default=Path('data/raw/xiamen'))
    parser.add_argument('--output',type=Path,default=Path('public/data/city-pulse.json'))
    args=parser.parse_args()
    audit=Counter();fences=[];fence_bins=defaultdict(list);bin_size=.002
    raw_fences=iter(rows(args.raw/'Electronic fence data/STATION.csv'));header=next(raw_fences)
    seen_fences=defaultdict(set)
    for row in raw_fences:
        audit['fence_source_rows']+=1
        if not row or len(row)<2 or not row[0] or not row[1]: audit['fence_invalid']+=1;continue
        try:
            points=json.loads('['+row[1]+']')
            if len(points)<3 or any(not coordinate(*p) for p in points): raise ValueError()
        except (ValueError,TypeError): audit['fence_invalid']+=1;continue
        geometry_key=json.dumps(points,separators=(',',':'))
        if row[0] in seen_fences:
            audit['fence_duplicate_id']+=1
            if geometry_key in seen_fences[row[0]]:audit['fence_exact_duplicate']+=1;continue
            audit['fence_extra_geometry']+=1
        variant=len(seen_fences[row[0]])+1
        seen_fences[row[0]].add(geometry_key)
        display_id=row[0] if variant==1 else f'{row[0]}#{variant}'
        # Retain distinct polygons sharing an ID; never discard geometry on ID alone.
        # Retain full source precision for spatial matching; round display coordinates later.
        xs,ys=zip(*points);region=region_for(sum(xs)/len(xs),sum(ys)/len(ys))['id']
        index=len(fences);fences.append({'id':display_id,'sourceId':row[0],'points':points,'region':region})
        for gx in range(math.floor(min(xs)/bin_size),math.floor(max(xs)/bin_size)+1):
            for gy in range(math.floor(min(ys)/bin_size),math.floor(max(ys)/bin_size)+1): fence_bins[gx,gy].append(index)

    def match_fence(point):
        for i in fence_bins[math.floor(point[0]/bin_size),math.floor(point[1]/bin_size)]:
            if covers(point,fences[i]['points']):return i
        return -1

    cells=[];cell_ids={};centers=defaultdict(lambda:[0.,0.,0]);bikes={};trips=[];parking=[];seen=set()
    def cell_for(point):
        x,y=point;key=(math.floor(x/.005),math.floor(y/.0045))
        if key not in cell_ids:
            index=len(cells);cell_ids[key]=index;r=region_for(x,y)
            cells.append({'id':index,'name':f"{r['name'].replace('周边','')}·{index+1:03d}",'region':r['id'],'lng':round((key[0]+.5)*.005,6),'lat':round((key[1]+.5)*.0045,6)})
        index=cell_ids[key];c=centers[index];c[0]+=x;c[1]+=y;c[2]+=1
        return index

    stream=iter(rows(args.raw/'Order data/order data.csv'));head=next(stream)
    pending=None;last_bike=None;last_date=None
    print('Pairing source lock/unlock events…',flush=True)
    for row in stream:
        audit['order_event_rows']+=1
        row=list(row)+[None]*max(0,7-len(row))
        if row[0]:
            if row[0]!=last_bike and pending is not None: audit['unmatched_unlock']+=1;pending=None
            last_bike=row[0]
        else: audit['forward_filled_bike_rows']+=1
        if row[4]:last_date=date_string(row[4])
        point=coordinate(row[2],row[1]);sec=seconds(row[5]);status=finite(row[3])
        if last_bike is None or last_date not in DATES or point is None or sec is None or status not in (0,1):
            audit['invalid_event_rows']+=1;pending=None;continue
        if status==0:
            if pending is not None:audit['repeated_unlock']+=1
            pending=(last_bike,last_date,sec,point);continue
        if pending is None:audit['unmatched_lock']+=1;continue
        bike,date,start,origin=pending;pending=None
        if bike!=last_bike or date!=last_date:audit['cross_key_pair_rejected']+=1;continue
        duration=sec-start
        if not 60<=duration<=3600:audit['duration_rejected']+=1;continue
        if not 21600<=start<36000:audit['outside_departure_window']+=1;continue
        signature=(bike,date,start,sec,origin,point)
        if signature in seen:audit['duplicate_trip']+=1;continue
        seen.add(signature)
        reported=finite(row[6])
        if reported is not None and abs(reported-duration)>1:audit['reported_duration_mismatch']+=1
        if bike not in bikes:bikes[bike]=len(bikes)
        o,d=cell_for(origin),cell_for(point);fence=match_fence(point);day=DATES.index(date)
        trips.append([day,round(start/60,4),round(sec/60,4),o,d,bikes[bike],int(duration),round(haversine(origin,point)),fence])
        audit['retained_trips']+=1
        if fence>=0:audit['matched_parking_trips']+=1
        # Deterministic sample, stratified by date and departure slot; no invented parking points.
        digest=int(hashlib.sha256(repr(signature).encode()).hexdigest()[:8],16)
        if digest%35==0:
            parking.append({'day':day,'minute':round(start/60,4),'arrivalMinute':round(sec/60,4),'lng':round(point[0],7),'lat':round(point[1],7),'inside':fence>=0,'region':cells[d]['region']})
    if pending:audit['unmatched_unlock']+=1
    print(f"Retained {len(trips):,} trips, {len(bikes):,} bicycles, {len(cells):,} grids, {len(fences):,} fences",flush=True)
    # Position each activity grid at the mean of its actual origin/destination points.
    for c in cells:
        x,y,n=centers[c['id']];c['lng']=round(x/n,6);c['lat']=round(y/n,6)

    tracks=[];rng=random.Random(20201221)
    for day,date in enumerate(DATES):
        sample=[];candidates=0;points=[];point_times=[];last_id=None;last_time=None;first_time=None
        def flush_track():
            nonlocal candidates
            if len(points)<3 or first_time is None or not 21600<=first_time<36000:return
            if haversine(points[0],points[-1])<20:return
            candidates+=1
            # Keep each observed sample sequence; thin only by a fixed index stride if very long.
            stride=max(1,math.ceil(len(points)/100));indices=list(range(0,len(points),stride))
            if indices[-1]!=len(points)-1:indices.append(len(points)-1)
            chosen=[points[i] for i in indices]
            r=region_for(*points[0])['id']
            track={'day':day,'minute':round(first_time/60,4),'region':r,'points':[[round(x,6),round(y,6)] for x,y in chosen],'times':[int(point_times[i]) for i in indices]}
            if len(sample)<360:sample.append(track)
            else:
                j=rng.randrange(candidates)
                if j<360:sample[j]=track
        source=iter(rows(args.raw/f'Trajectory data/Trajectory data_{date.replace("-","")}.csv'));next(source)
        for row in source:
            audit['trajectory_source_points']+=1
            row=list(row)+[None]*max(0,4-len(row))
            bike=row[0] or last_id;time=seconds(row[1]);point=coordinate(row[3],row[2])
            if point is None or time is None or not 21600<=time<=36000:
                audit['trajectory_invalid_or_outside']+=1;flush_track();points=[];point_times=[];last_time=None;last_id=bike;continue
            discontinuity=bike!=last_id or (last_time is not None and (time<=last_time or time-last_time>120))
            if points and last_time is not None and not discontinuity:
                speed=haversine(points[-1],point)/(time-last_time)*3.6
                if speed>50:discontinuity=True;audit['trajectory_speed_breaks']+=1
            if discontinuity:
                flush_track();points=[];point_times=[];first_time=None
            if not points:first_time=time
            points.append(point);point_times.append(time);last_id=bike;last_time=time
        flush_track();tracks.extend(sample);audit['trajectory_valid_segments']+=candidates
        print(f'{date}: {candidates:,} valid trajectory segments, {len(sample)} sampled',flush=True)

    weather=[];hourly=defaultdict(list)
    with (args.raw/'Weather data/Weather data.csv').open(encoding='utf-8-sig',newline='') as f:
        for row in csv.DictReader(f):
            time=datetime.fromisoformat(row['TIME'])
            if time.strftime('%Y-%m-%d') in DATES and 6<=time.hour<10:hourly[time.strftime('%Y-%m-%d')].append(row)
    conditions={1:'晴',2:'少云',3:'多云',4:'阴',5:'雾',6:'冻雾',7:'小雨',8:'雨',9:'大雨',10:'冻雨',11:'冻雨',12:'雨夹雪',13:'雨夹雪',14:'小雪',15:'雪',16:'大雪',17:'阵雨',18:'阵雨',19:'雷暴',20:'雷暴',21:'冰雹',22:'冰雹',23:'冰雹',24:'冰雹',25:'冰雹',26:'冰雹',27:'冰雹'}
    for day,date in enumerate(DATES):
        wr=hourly[date];temps=[finite(w['TEMP']) for w in wr if finite(w['TEMP']) is not None];rain=[finite(w['PRCP']) for w in wr if finite(w['PRCP']) is not None]
        codes=[int(float(w['COCO'])) for w in wr if finite(w['COCO']) is not None]
        code=Counter(codes).most_common(1)[0][0] if codes else None
        weather.append({'day':day,'temperature':round(sum(temps)/len(temps),2) if temps else None,'rain':round(sum(rain),2) if len(rain)==4 else None,'condition':conditions.get(code,'未提供'),'hours':len(wr),'rainHours':len(rain)})

    for f in fences:f['points']=[[round(x,8),round(y,8)] for x,y in f['points']]
    audit['fences_retained']=len(fences);audit['fence_distinct_ids']=len(seen_fences);audit['unique_bicycles']=len(bikes);audit['grids']=len(cells);audit['trajectory_sample_segments']=len(tracks)
    source_hash=hashlib.sha256((args.raw/'Order data/order data.csv').read_bytes()).hexdigest()
    result={'meta':{'schemaVersion':1,'isDemo':False,'source':'https://doi.org/10.5281/zenodo.17415891','paper':'https://www.nature.com/articles/s41597-025-06534-z','coordinateSystem':'WGS84','timezone':'Asia/Shanghai','observationWindow':['06:00','10:00'],'sourceOrderSha256':source_hash,'gridDegrees':[.005,.0045],'trackSamplingSeed':20201221,'cleaningNote':'按原文件匿名车辆 ID 前向填充后，配对连续的解锁与上锁事件；保留时长 60–3600 秒、出发在 06:00–10:00 内且坐标有效的订单，去除完全重复订单。','weatherNote':'原始天气文件按 UTC+8 读取；温度取 06:00–10:00 的小时均值，降水仅在四个小时均有观测时求和，缺失不等于零。天气条件取小时 COCO 众数。','audit':dict(audit)},'dates':DATES,'regions':REGIONS,'cells':cells,'trips':trips,'fences':fences,'tracks':tracks,'parkingSamples':parking,'weather':weather}
    result['meta'].update({'schemaVersion':2,'gpsTimeUnit':'seconds since local midnight UTC+8'})
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(json.dumps(result,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
    Path('data/audit.json').write_text(json.dumps({'audit':dict(audit),'weather':weather,'sourceOrderSha256':source_hash},ensure_ascii=False,indent=2),encoding='utf-8')
    print(f'Written {args.output}: {args.output.stat().st_size/1e6:.2f} MB',flush=True)
    print(json.dumps(dict(audit),ensure_ascii=False,indent=2),flush=True)

if __name__=='__main__':main()
