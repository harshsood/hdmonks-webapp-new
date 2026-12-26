import unittest

from backend.hrms_attendance import status_for_working_hours


class AttendanceStatusTests(unittest.TestCase):
    def test_hours_determine_automatic_attendance_status(self):
        self.assertEqual(status_for_working_hours(3.99), "ABSENT")
        self.assertEqual(status_for_working_hours(4), "HALF_DAY")
        self.assertEqual(status_for_working_hours(7.99), "HALF_DAY")
        self.assertEqual(status_for_working_hours(8), "PRESENT")

    def test_hours_use_configured_attendance_policy_thresholds(self):
        self.assertEqual(status_for_working_hours(5, half_day_hours=5, workday_hours=9), "HALF_DAY")
        self.assertEqual(status_for_working_hours(9, half_day_hours=5, workday_hours=9), "PRESENT")


if __name__ == "__main__":
    unittest.main()