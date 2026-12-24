import unittest
from unittest.mock import patch

from focus_tracker import FocusTracker


class FocusTrackerTests(unittest.TestCase):
    def test_focus_and_away_time_are_counted(self):
        with patch('focus_tracker.time.time', side_effect=[100, 100, 102, 103, 108, 109, 109]):
            tracker = FocusTracker(away_threshold=5)
            tracker.start_session()
            tracker.update(True)
            tracker.update(True)
            tracker.update(False)
            tracker.update(False)
            tracker.update(True)
            stats = tracker.get_stats()

        self.assertAlmostEqual(stats['focus_time'], 8.0, places=1)
        self.assertAlmostEqual(stats['away_time'], 1.0, places=1)
        self.assertEqual(stats['interruptions'], 1)
        self.assertTrue(stats['face_detected'])

    def test_pause_does_not_count_paused_time(self):
        with patch('focus_tracker.time.time', side_effect=[100, 101, 102, 200, 201, 201]):
            tracker = FocusTracker()
            tracker.start_session()
            tracker.update(True)
            tracker.pause()
            tracker.resume()
            tracker.update(True)
            stats = tracker.get_stats()

        self.assertAlmostEqual(stats['focus_time'], 1.0, places=1)
        self.assertEqual(stats['away_time'], 0)

    def test_short_absence_is_counted_as_focus_during_grace_period(self):
        with patch('focus_tracker.time.time', side_effect=[100, 101, 103, 104, 105]):
            tracker = FocusTracker(away_threshold=5.0)
            tracker.start_session()
            tracker.update(True)
            tracker.update(False)
            tracker.update(True)
            stats = tracker.get_stats()

        self.assertAlmostEqual(stats['focus_time'], 4.0, places=1)
        self.assertAlmostEqual(stats['away_time'], 0.0, places=1)
        self.assertEqual(stats['interruptions'], 0)


if __name__ == '__main__':
    unittest.main()
