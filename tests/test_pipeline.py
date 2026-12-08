import sys, unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from prepare_data import covers, haversine, seconds, date_string, coordinate

class PipelineTests(unittest.TestCase):
    def test_polygon_boundary_counts_inside(self):
        polygon=[(0,0),(1,0),(1,1),(0,1),(0,0)]
        self.assertTrue(covers((.5,.5),polygon));self.assertTrue(covers((0,.5),polygon));self.assertTrue(covers((1,1),polygon));self.assertFalse(covers((1.1,.5),polygon))
    def test_excel_date_and_time(self):
        self.assertEqual(date_string('44186'),'2020-12-21');self.assertEqual(seconds('06:32:48'),23568)
        self.assertEqual(seconds('.25'),21600);self.assertIsNone(seconds('missing'))
    def test_coordinate_and_distance(self):
        self.assertIsNone(coordinate('nan',24.4));self.assertIsNone(coordinate(200,24.4))
        self.assertAlmostEqual(haversine((118.1,24.5),(118.1,24.5)),0)
        self.assertTrue(100< haversine((118.1,24.5),(118.101,24.5))<103)
if __name__=='__main__':unittest.main()
