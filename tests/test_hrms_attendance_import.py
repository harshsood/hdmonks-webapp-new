import tempfile
import unittest
from datetime import date, time
from pathlib import Path

from openpyxl import Workbook

from backend.scripts.import_hrms_attendance import _employee_names_match, _normalized_name, read_workbook


class AttendanceWorkbookImportTests(unittest.TestCase):
    def create_workbook(self, day_2="09:30 to 18:20", day_30="09:30 to 18:00", day_31=None):
        workbook = Workbook()
        worksheet = workbook.active
        worksheet.title = "Nov."
        worksheet.cell(row=6, column=2, value="Employee Code")
        worksheet.cell(row=6, column=3, value="Name")
        for day in range(1, 32):
            worksheet.cell(row=6, column=day + 7, value=day)
        worksheet.cell(row=7, column=2, value=101)
        worksheet.cell(row=7, column=3, value="R P Yadav")
        worksheet.cell(row=7, column=9, value=day_2)
        worksheet.cell(row=7, column=37, value=day_30)
        worksheet.cell(row=7, column=38, value=day_31)
        return workbook

    def test_reads_real_november_days_and_ignores_day_31(self):
        workbook = self.create_workbook(day_31="09:30 to 18:20")
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "attendance.xlsx"
            workbook.save(path)
            entries, ignored_day_31 = read_workbook(path, 2026, 11)

        self.assertEqual(len(entries), 2)
        self.assertEqual(ignored_day_31, 1)
        self.assertEqual(entries[0].attendance_date, date(2026, 11, 2))
        self.assertEqual(entries[0].check_in, time(9, 30))
        self.assertEqual(entries[1].attendance_date, date(2026, 11, 30))

    def test_blank_cells_do_not_create_absence_records(self):
        workbook = self.create_workbook(day_2=None, day_30=None)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "attendance.xlsx"
            workbook.save(path)
            entries, _ = read_workbook(path, 2026, 11)

        self.assertEqual(entries, [])

    def test_invalid_time_range_is_rejected(self):
        workbook = self.create_workbook(day_2="09:30 - 18:20")
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "attendance.xlsx"
            workbook.save(path)
            with self.assertRaisesRegex(ValueError, "Invalid time range"):
                read_workbook(path, 2026, 11)

    def test_employee_name_can_match_hrms_first_name_or_full_name(self):
        self.assertTrue(_employee_names_match({_normalized_name("Shivangi")}, "Shivangi", "Verma"))
        self.assertTrue(_employee_names_match({_normalized_name("R P Yadav")}, "R P", "Yadav"))
        self.assertFalse(_employee_names_match({_normalized_name("Other Person")}, "R P", "Yadav"))


if __name__ == "__main__":
    unittest.main()
