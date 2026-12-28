import unittest

from backend.hrms_payroll import calculate_payroll


class PayrollCalculationTests(unittest.TestCase):
    def test_pay_is_prorated_for_attendance_and_approved_unpaid_leave_once(self):
        result = calculate_payroll(
            {
                "earnings": [{"code": "BASIC", "amount": 3100}],
                "deductions": [{"code": "PF", "amount": 310}],
            },
            "2026-01",
            [
                {"attendance_date": "2026-01-05", "status": "ABSENT"},
                {"attendance_date": "2026-01-06", "status": "HALF_DAY"},
                {"attendance_date": "2026-01-07", "status": "ON_LEAVE"},
            ],
            [{
                "leave_type": "UNPAID", "status": "approved", "start_date": "2026-01-07",
                "end_date": "2026-01-07", "duration": "full_day", "days": 1,
            }],
        )

        self.assertEqual(result["unpaid_days"], 2.5)
        self.assertEqual(result["payable_days"], 28.5)
        self.assertEqual(result["gross_pay"], 2850)
        self.assertEqual(result["total_deductions"], 285)
        self.assertEqual(result["net_pay"], 2565)

    def test_unapproved_or_paid_leave_and_missing_attendance_do_not_reduce_pay(self):
        result = calculate_payroll(
            {"earnings": [{"code": "BASIC", "amount": 3100}], "deductions": []},
            "2026-01",
            [{"attendance_date": "2026-01-06", "status": "ABSENT"}],
            [
                {"leave_type": "UNPAID", "status": "pending_hr", "start_date": "2026-01-05", "end_date": "2026-01-05"},
                {"leave_type": "CASUAL", "status": "approved", "start_date": "2026-01-06", "end_date": "2026-01-06"},
            ],
        )

        self.assertEqual(result["unpaid_days"], 0)
        self.assertEqual(result["gross_pay"], 3100)
        self.assertEqual(result["net_pay"], 3100)

    def test_leave_summary_separates_paid_leave_from_unpaid_leave_deduction(self):
        result = calculate_payroll(
            {"earnings": [{"code": "BASIC", "amount": 3100}], "deductions": []},
            "2026-01",
            [],
            [
                {"leave_type": "CASUAL", "status": "approved", "start_date": "2026-01-05", "end_date": "2026-01-05", "duration": "full_day"},
                {"leave_type": "UNPAID", "status": "approved", "start_date": "2026-01-06", "end_date": "2026-01-06", "duration": "half_day"},
            ],
        )

        self.assertEqual(result["leave_days_taken"], 1.5)
        self.assertEqual(result["unpaid_leave_days"], 0.5)
        self.assertEqual(result["leave_deduction"], 50)

    def test_percentage_components_use_configured_earning_base(self):
        result = calculate_payroll(
            {
                "earnings": [{"code": "BASIC", "amount": 2000}, {"code": "HRA", "percentage": 50, "calculation_base": "BASIC"}],
                "deductions": [{"code": "PF", "percentage": 10, "calculation_base": "BASIC"}],
            },
            "2026-02",
            [],
            [],
        )

        self.assertEqual(result["gross_pay"], 3000)
        self.assertEqual(result["total_deductions"], 200)
        self.assertEqual(result["net_pay"], 2800)

    def test_lwf_is_point_two_percent_of_gross_salary(self):
        result = calculate_payroll(
            {
                "earnings": [{"code": "BASIC", "amount": 1000}, {"code": "HRA", "amount": 9000}],
                "deductions": [{"code": "LWF", "percentage": 0.2, "calculation_base": "GROSS"}],
            },
            "2026-02",
            [],
            [],
        )

        self.assertEqual(result["gross_pay"], 10000)
        self.assertEqual(result["total_deductions"], 20)
        self.assertEqual(result["net_pay"], 9980)

    def test_lwf_remains_capped_at_thirty_five_per_month(self):
        result = calculate_payroll(
            {
                "earnings": [{"code": "BASIC", "amount": 5000}, {"code": "HRA", "amount": 15000}],
                "deductions": [{"code": "LWF", "percentage": 0.2, "calculation_base": "GROSS"}],
            },
            "2026-02",
            [],
            [],
        )
        self.assertEqual(result["total_deductions"], 35)

    def test_esi_is_only_deducted_below_twenty_one_thousand_basic(self):
        eligible = calculate_payroll(
            {"earnings": [{"code": "BASIC", "amount": 20999}], "deductions": [{"code": "ESI", "percentage": 0.75, "calculation_base": "GROSS"}]},
            "2026-02", [], [],
        )
        ineligible = calculate_payroll(
            {"earnings": [{"code": "BASIC", "amount": 21000}], "deductions": [{"code": "ESI", "percentage": 0.75, "calculation_base": "GROSS"}]},
            "2026-02", [], [],
        )
        self.assertEqual(eligible["total_deductions"], 157.49)
        self.assertEqual(ineligible["total_deductions"], 0)

    def test_pf_is_capped_at_twenty_five_thousand_basic_salary(self):
        at_limit = calculate_payroll(
            {"earnings": [{"code": "BASIC", "amount": 25000}], "deductions": [{"code": "PF", "percentage": 12, "calculation_base": "BASIC"}]},
            "2026-02", [], [],
        )
        above_limit = calculate_payroll(
            {"earnings": [{"code": "BASIC", "amount": 40000}], "deductions": [{"code": "PF", "percentage": 12, "calculation_base": "BASIC"}]},
            "2026-02", [], [],
        )
        self.assertEqual(at_limit["total_deductions"], 3000)
        self.assertEqual(above_limit["total_deductions"], 3000)

    def test_mid_month_revision_is_prorated_from_its_effective_date(self):
        result = calculate_payroll(
            [
                {"id": "first", "effective_date": "2026-01-01", "earnings": [{"code": "BASIC", "amount": 3100}], "deductions": []},
                {"id": "revision", "effective_date": "2026-01-16", "earnings": [{"code": "BASIC", "amount": 6200}], "deductions": []},
            ],
            "2026-01",
            [{"attendance_date": "2026-01-20", "status": "ABSENT"}],
            [],
        )

        self.assertEqual(result["gross_pay"], 4500)
        self.assertEqual(result["unpaid_days"], 1)
        self.assertEqual(result["payable_days"], 30)
        self.assertEqual(result["period_days"], 31)
        self.assertEqual(result["eligible_days"], 31)


if __name__ == "__main__":
    unittest.main()