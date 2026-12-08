"""Build unsampled GPS buffers; every valid source row is rendered, including singletons.

Run after downloading: python scripts/prepare_full_tracks.py
CPT1 little-endian layout: 8 uint32 header words, float32 XYZ offsets,
float32 seconds since 06:00, uint8 region indices, 4-byte padding, uint32 path starts.
Position offsets use a common WGS84 origin to avoid float32 longitude precision loss.
"""
from pathlib import Path
from array import array
from collections import Counter
import argparse
import hashlib
import json
import struct
import sys
from inspect_data import rows
from prepare_data import DATES, REGIONS, coordinate, seconds, haversine, region_for

ORIGIN = [118.1, 24.5, 145]


def prepare(raw, output):
    output.mkdir(parents=True, exist_ok=True)
    chunks = []
    total = Counter()
    region_indices = {r['id']: i for i, r in enumerate(REGIONS)}
    for day, date in enumerate(DATES):
        source = raw / f'Trajectory data/Trajectory data_{date.replace("-", "")}.csv'
        positions, times, starts = array('f'), array('f'), array('I')
        regions = bytearray()
        audit = Counter(sourceRows=0, points=0, invalidRows=0, speedBreaks=0,
                        timeBreaks=0, singletonPaths=0, stationaryEdges=0)
        last_bike = None
        previous = None
        stream = iter(rows(source))
        next(stream)
        for row in stream:
            audit['sourceRows'] += 1
            row = list(row) + [None] * max(0, 4 - len(row))
            bike = row[0] or last_bike
            time = seconds(row[1])
            point = coordinate(row[3], row[2])
            if bike is None or point is None or time is None or not 21600 <= time <= 36000:
                audit['invalidRows'] += 1
                previous = None
                last_bike = bike
                continue
            disconnected = previous is None or bike != last_bike
            if not disconnected:
                elapsed = time - previous[0]
                if elapsed <= 0 or elapsed > 120:
                    disconnected = True
                    audit['timeBreaks'] += 1
                else:
                    distance = haversine(previous[1], point)
                    if distance / elapsed * 3.6 > 50:
                        disconnected = True
                        audit['speedBreaks'] += 1
                    elif distance == 0:
                        audit['stationaryEdges'] += 1
            if disconnected:
                starts.append(audit['points'])
            positions.extend((point[0] - ORIGIN[0], point[1] - ORIGIN[1], 0))
            times.append(time - 21600)
            regions.append(region_indices[region_for(*point)['id']])
            audit['points'] += 1
            previous = (time, point)
            last_bike = bike
        starts.append(audit['points'])
        audit['paths'] = len(starts) - 1
        audit['edges'] = audit['points'] - audit['paths']
        audit['singletonPaths'] = sum(b - a == 1 for a, b in zip(starts, starts[1:]))
        count = audit['points']
        time_offset = 32 + count * 12
        region_offset = time_offset + count * 4
        start_offset = (region_offset + count + 3) // 4 * 4
        filename = f'{date}.bin'
        header = struct.pack('<8I', 0x31545043, 1, count, audit['paths'],
                             time_offset, region_offset, start_offset, day)
        if sys.byteorder != 'little':
            for values in (positions, times, starts):
                values.byteswap()
        with (output / filename).open('wb') as file:
            file.write(header)
            positions.tofile(file)
            times.tofile(file)
            file.write(regions)
            file.write(bytes(start_offset - region_offset - count))
            starts.tofile(file)
        chunk = dict(audit, day=day, date=date, file=filename,
                     bytes=(output / filename).stat().st_size,
                     sourceSha256=hashlib.sha256(source.read_bytes()).hexdigest())
        chunks.append(chunk)
        total.update(audit)
        print(f'{date}: {count:,}/{audit["sourceRows"]:,} points, '
              f'{audit["paths"]:,} paths, {chunk["bytes"] / 1e6:.2f} MB', flush=True)
    manifest = dict(schemaVersion=1, format='CPT1', sampled=False, origin=ORIGIN,
                    coordinateSystem='WGS84 offsets', timezone='Asia/Shanghai',
                    timeOriginSeconds=21600, regions=[r['id'] for r in REGIONS],
                    source='https://doi.org/10.5281/zenodo.17415891',
                    connectionRule='same bicycle; 0 < dt <= 120 s; speed <= 50 km/h',
                    boundaryRule='06:00 <= time <= 10:00; final endpoint retained',
                    totals=dict(total), chunks=chunks)
    (output / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(manifest['totals']), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--raw', type=Path, default=Path('data/raw/xiamen'))
    parser.add_argument('--output', type=Path, default=Path('public/data/full-tracks'))
    args = parser.parse_args()
    prepare(args.raw, args.output)
