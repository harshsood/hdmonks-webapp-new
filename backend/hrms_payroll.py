"""Pure payroll calculations shared by HRMS payroll routes and tests."""

import calendar
from datetime import date, timedelta
from typing import Any


def _money(value: float) -> float:
    return round(float(value) + 1e-9, 2)


def _component_amount(component: dict, bases: dict[str, float]) -> float:
    if component.get("code") == "LWF":
        return min(bases.get("GROSS", 0) * 0.2 / 100, 35)
    if component.get("code") == "ESI":
        if float(bases.get("BASIC", 0) or 0) >= 21000:
            return 0
    if component.get("code") == "PF":
        percentage = component.get("percentage")
        if percentage is not None:
            basic_salary = float(bases.get("BASIC", 0) or 0)
            return min(basic_salary, 25000) * float(percentage) / 100
    percentage = component.get("percentage")
    if percentage is None:
        return float(component.get("amount", 0) or 0)
    base_code = component.get("calculation_base")
    return bases.get(base_code, 0) * float(percentage) / 100


def salary_structure_totals(earnings: list[dict], deductions: list[dict]) -> tuple[float, float]:
    fixed_earning_bases = {
        item["code"]: float(item.get("amount", 0) or 0)
        for item in earnings
        if item.get("percentage") is None
    }
    fixed_earning_bases["GROSS"] = sum(fixed_earning_bases.values())
    monthly_earnings = [_component_amount(item, fixed_earning_bases) for item in earnings]
    earning_bases = {item["code"]: amount for item, amount in zip(earnings, monthly_earnings)}
    earning_bases["GROSS"] = sum(monthly_earnings)
    monthly_deductions = [_component_amount(item, earning_bases) for item in deductions]
    gross = _money(sum(monthly_earnings))
    net = _money(gross - sum(monthly_deductions))
    return gross, net


def calculate_payroll(
    assignment: dict | list[dict],
    period: str,
    attendance: list[dict],
    leave_applications: list[dict],
) -> dict[str, Any]:
    """Calculate calendar-day-prorated monthly pay from recorded unpaid time."""
    try:
        period_start = date.fromisoformat(f"{period}-01")
    except ValueError as error:
        raise ValueError("Payroll period must use YYYY-MM format") from error
    if len(period) != 7:
        raise ValueError("Payroll period must use YYYY-MM format")

    period_days = calendar.monthrange(period_start.year, period_start.month)[1]
    period_end = date(period_start.year, period_start.month, period_days)
    assignments = assignment if isinstance(assignment, list) else [assignment]
    schedules = []
    for item in assignments:
        try:
            effective_date = date.fromisoformat(item.get("effective_date", period_start.isoformat()))
        except ValueError:
            continue
        if effective_date <= period_end:
            schedules.append((effective_date, item))
    schedules.sort(key=lambda schedule: (schedule[0], schedule[1].get("created_at", "")))

    unpaid_by_date: dict[date, float] = {}
    paid_leave_by_date: dict[date, float] = {}
    leave_taken_by_date: dict[date, float] = {}
    unpaid_leave_by_date: dict[date, float] = {}
    for application in leave_applications:
        if application.get("status") != "approved":
            continue
        try:
            start = date.fromisoformat(application["start_date"])
            end = date.fromisoformat(application["end_date"])
        except (KeyError, ValueError):
            continue
        start = max(start, period_start)
        end = min(end, period_end)
        if application.get("duration") == "hours":
            if period_start <= date.fromisoformat(application["start_date"]) <= period_end:
                target = unpaid_by_date if application.get("leave_type") == "UNPAID" else paid_leave_by_date
                units = float(application.get("days", 0) or 0)
                target[start] = max(target.get(start, 0), units)
                leave_taken_by_date[start] = max(leave_taken_by_date.get(start, 0), units)
                if application.get("leave_type") == "UNPAID":
                    unpaid_leave_by_date[start] = max(unpaid_leave_by_date.get(start, 0), units)
            continue
        while start <= end:
            if start.weekday() < 5:
                units = 0.5 if application.get("duration") == "half_day" else 1.0
                target = unpaid_by_date if application.get("leave_type") == "UNPAID" else paid_leave_by_date
                target[start] = max(target.get(start, 0), units)
                leave_taken_by_date[start] = max(leave_taken_by_date.get(start, 0), units)
                if application.get("leave_type") == "UNPAID":
                    unpaid_leave_by_date[start] = max(unpaid_leave_by_date.get(start, 0), units)
            start += timedelta(days=1)

    attendance_counts: dict[str, int] = {}
    attendance_absences: dict[date, float] = {}
    for record in attendance:
        status = record.get("status", "PRESENT")
        attendance_counts[status] = attendance_counts.get(status, 0) + 1
        try:
            day = date.fromisoformat(record["attendance_date"])
        except (KeyError, ValueError):
            continue
        if not period_start <= day <= period_end:
            continue
        if status == "ABSENT":
            attendance_absences[day] = 1.0
        elif status == "HALF_DAY":
            attendance_absences[day] = 0.5

    for day, units in attendance_absences.items():
        unpaid_by_date[day] = max(unpaid_by_date.get(day, 0), units - paid_leave_by_date.get(day, 0))

    paid_earnings_by_code: dict[str, dict] = {}
    paid_deductions_by_code: dict[str, dict] = {}
    scheduled_days = 0
    unpaid_days = 0.0
    leave_days_taken = 0.0
    unpaid_leave_days = 0.0
    leave_deduction = 0.0
    active_schedule = None
    schedule_index = 0
    current_day = period_start
    while current_day <= period_end:
        while schedule_index < len(schedules) and schedules[schedule_index][0] <= current_day:
            active_schedule = schedules[schedule_index][1]
            schedule_index += 1
        if active_schedule:
            scheduled_days += 1
            unpaid_units = min(1.0, unpaid_by_date.get(current_day, 0.0))
            leave_units = min(1.0, leave_taken_by_date.get(current_day, 0.0))
            unpaid_leave_units = min(1.0, unpaid_leave_by_date.get(current_day, 0.0))
            unpaid_days += unpaid_units
            leave_days_taken += leave_units
            unpaid_leave_days += unpaid_leave_units
            paid_units = 1.0 - unpaid_units
            earnings = active_schedule.get("earnings", [])
            deductions = active_schedule.get("deductions", [])
            monthly_earnings = _monthly_earning_amounts(earnings)
            leave_deduction += sum(monthly_earnings) * unpaid_leave_units / period_days
            earning_bases = {item["code"]: amount for item, amount in zip(earnings, monthly_earnings)}
            earning_bases["GROSS"] = sum(monthly_earnings)
            for item, amount in zip(earnings, monthly_earnings):
                result = paid_earnings_by_code.setdefault(item["code"], {**item, "amount": 0.0})
                result["amount"] += amount * paid_units / period_days
            for item in deductions:
                amount = _component_amount(item, earning_bases)
                result = paid_deductions_by_code.setdefault(item["code"], {**item, "amount": 0.0})
                result["amount"] += amount * paid_units / period_days
        current_day += timedelta(days=1)

    unpaid_days = _money(unpaid_days)
    leave_days_taken = _money(leave_days_taken)
    unpaid_leave_days = _money(unpaid_leave_days)
    leave_deduction = _money(leave_deduction)
    payable_days = max(0, scheduled_days - unpaid_days)
    paid_earnings = [{**item, "amount": _money(item["amount"])} for item in paid_earnings_by_code.values()]
    paid_deductions = [{**item, "amount": _money(item["amount"])} for item in paid_deductions_by_code.values()]
    gross_pay = _money(sum(item["amount"] for item in paid_earnings))
    total_deductions = _money(sum(item["amount"] for item in paid_deductions))

    return {
        "period": period,
        "period_days": period_days,
        "eligible_days": scheduled_days,
        "payable_days": _money(payable_days),
        "unpaid_days": unpaid_days,
        "leave_days_taken": leave_days_taken,
        "unpaid_leave_days": unpaid_leave_days,
        "leave_deduction": leave_deduction,
        "calculation_basis": "calendar_days",
        "attendance_summary": attendance_counts,
        "earnings": paid_earnings,
        "deductions": paid_deductions,
        "gross_pay": gross_pay,
        "total_deductions": total_deductions,
        "net_pay": _money(gross_pay - total_deductions),
    }


def _monthly_earning_amounts(earnings: list[dict]) -> list[float]:
    fixed_earning_bases = {
        item["code"]: float(item.get("amount", 0) or 0)
        for item in earnings
        if item.get("percentage") is None
    }
    fixed_earning_bases["GROSS"] = sum(fixed_earning_bases.values())
    return [_component_amount(item, fixed_earning_bases) for item in earnings]