import csv
import json
from pathlib import Path
import struct
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from prepare_full_tracks import prepare, DATES, ORIGIN


class FullPipelineTests(unittest.TestCase):
    def test_all_points_survive_breaks_stationary_sequences_and_singletons(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            raw = root / 'raw'
            (raw / 'Trajectory data').mkdir(parents=True)
            source_rows = [
                ['A', '06:00:00', '24.5', '118.1'],
                ['', '06:00:10', '24.5', '118.1'],  # stationary, retained
                ['', '06:00:20', '24.6', '118.2'],  # speed jump, keep both sides
                ['', '06:00:20', '24.6', '118.2'],  # repeated time, new path
                ['', '06:05:00', '24.6', '118.2'],  # long gap, new path
                ['B', '06:05:10', '24.6', '118.2'],  # bike change, new path
                ['', 'bad', '24.6', '118.2'],       # invalid, excluded and audited
                ['', '06:05:20', '24.6', '118.2'],  # cannot connect over invalid row
                ['', '10:00:00', '24.6', '118.2'],  # final endpoint retained
            ]
            for date in DATES:
                source = raw / f'Trajectory data/Trajectory data_{date.replace("-", "")}.csv'
                with source.open('w', newline='', encoding='utf-8') as file:
                    writer = csv.writer(file)
                    writer.writerow(['BICYCLE_ID', 'LOCATING_TIME', 'LATITUDE', 'LONGITUDE'])
                    writer.writerows(source_rows)
            output = root / 'output'
            prepare(raw, output)
            manifest = json.loads((output / 'manifest.json').read_text(encoding='utf-8'))
            self.assertEqual(manifest['totals']['sourceRows'], 45)
            self.assertEqual(manifest['totals']['points'], 40)
            self.assertEqual(manifest['totals']['invalidRows'], 5)
            self.assertEqual(manifest['totals']['stationaryEdges'], 5)
            self.assertEqual(manifest['totals']['speedBreaks'], 5)
            self.assertEqual(manifest['totals']['singletonPaths'], 30)
            data = (output / manifest['chunks'][0]['file']).read_bytes()
            magic, version, count, paths, time_offset, region_offset, starts_offset, day = struct.unpack_from('<8I', data)
            self.assertEqual((count, paths), (8, 7))
            self.assertEqual(struct.unpack_from('<8I', data, starts_offset), (0, 2, 3, 4, 5, 6, 7, 8))
            self.assertEqual(struct.unpack_from('<8f', data, time_offset)[-1], 14400)
            self.assertAlmostEqual(struct.unpack_from('<f', data, 32)[0] + ORIGIN[0], 118.1, places=7)


if __name__ == '__main__':
    unittest.main()
