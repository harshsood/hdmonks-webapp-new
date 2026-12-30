"""Import a monthly attendance workbook into HRMS.

Dry-run by default. Pass --apply to write records after the workbook and HRMS
employee mappings have been validated.

Use --sync-existing-only to update existing records for employees in the
workbook without inserting or deleting attendance records. Optionally combine
it with --mark-sundays-weekly-off to create or update Sunday weekly-off rows.
"""

import argparse
import asyncio
import calendar
import re
import sys
import uuid
from dataclasses import dataclass
from datetime import date, datetime, time, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from openpyxl import load_workbook

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

from dotenv import load_dotenv

load_dotenv(BACKEND_DIR / ".env")

from database import Database
from hrms_attendance import status_for_working_hours

SYNC_FIELDS = (
    "check_in",
    "check_out",
    "break_duration_minutes",
    "total_working_hours",
    "status",
    "source",
)


@dataclass(frozen=True)
class AttendanceEntry:
    employee_code: str
    employee_name: str
    attendance_date: date
    check_in: time
    check_out: time


def _employee_code(value) -> str:
    if isinstance(value, bool) or value is None:
        raise ValueError("Employee code is missing or invalid")
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    code = str(value).strip()
    if not code:
        raise ValueError("Employee code is missing or invalid")
    return code


def _parse_time_range(value, employee_code: str, day: int) -> tuple[time, time]:
    if not isinstance(value, str):
        raise ValueError(f"Expected a check-in/check-out time for employee {employee_code}, day {day}")
    match = re.fullmatch(r"\s*(\d{1,2}:\d{2})\s+to\s+(\d{1,2}:\d{2})\s*", value, re.IGNORECASE)
    if not match:
        raise ValueError(f"Invalid time range for employee {employee_code}, day {day}")
    try:
        check_in = datetime.strptime(match.group(1), "%H:%M").time()
        check_out = datetime.strptime(match.group(2), "%H:%M").time()
    except ValueError as error:
        raise ValueError(f"Invalid time range for employee {employee_code}, day {day}") from error
    if check_out <= check_in:
        raise ValueError(f"Check-out must be later than check-in for employee {employee_code}, day {day}")
    return check_in, check_out


def read_workbook(workbook_path: Path, year: int, month: int) -> tuple[list[AttendanceEntry], int]:
    if not 1 <= month <= 12:
        raise ValueError("Month must be between 1 and 12")
    month_days = calendar.monthrange(year, month)[1]
    workbook = load_workbook(workbook_path, read_only=True, data_only=True)
    try:
        worksheet = next(
            (
                sheet
                for sheet in workbook.worksheets
                if sheet.title.strip().rstrip(".").casefold() == "nov"
            ),
            None,
        )
        if worksheet is None:
            raise ValueError("Workbook does not contain a November worksheet")

        day_columns = {}
        for column in range(1, worksheet.max_column + 1):
            value = worksheet.cell(row=6, column=column).value
            if isinstance(value, (int, float)) and int(value) == value:
                day = int(value)
            elif isinstance(value, str) and value.strip().isdigit():
                day = int(value.strip())
            else:
                continue
            if day in day_columns:
                raise ValueError(f"Duplicate day {day} in worksheet header")
            day_columns[day] = column
        if any(day not in day_columns for day in range(1, month_days + 1)):
            raise ValueError("Worksheet is missing one or more date columns for the selected month")

        entries = []
        seen_codes = set()
        ignored_day_31 = 0
        for row in range(7, worksheet.max_row + 1):
            code_value = worksheet.cell(row=row, column=2).value
            name_value = worksheet.cell(row=row, column=3).value
            has_attendance = any(
                worksheet.cell(row=row, column=column).value not in (None, "")
                for column in day_columns.values()
            )
            if code_value in (None, "") and name_value in (None, "") and not has_attendance:
                continue
            if code_value in (None, "") or name_value in (None, ""):
                raise ValueError(f"Employee code or name is missing on worksheet row {row}")

            code = _employee_code(code_value)
            name = str(name_value).strip()
            if code in seen_codes:
                raise ValueError(f"Duplicate employee code {code} in workbook")
            seen_codes.add(code)

            if 31 in day_columns and worksheet.cell(row=row, column=day_columns[31]).value not in (None, ""):
                ignored_day_31 += 1

            for day in range(1, month_days + 1):
                value = worksheet.cell(row=row, column=day_columns[day]).value
                if value is None or (isinstance(value, str) and not value.strip()):
                    continue
                check_in, check_out = _parse_time_range(value, code, day)
                entries.append(
                    AttendanceEntry(
                        employee_code=code,
                        employee_name=name,
                        attendance_date=date(year, month, day),
                        check_in=check_in,
                        check_out=check_out,
                    )
                )

        if not seen_codes:
            raise ValueError("No employee rows were found in the workbook")
        return entries, ignored_day_31
    finally:
        workbook.close()


def _normalized_name(value: str) -> str:
    return "".join(character.casefold() for character in value if character.isalnum())


def _employee_names_match(workbook_names: set[str], first_name: str, last_name: str) -> bool:
    if len(workbook_names) != 1:
        return False
    return next(iter(workbook_names)) in {
        _normalized_name(first_name),
        _normalized_name(f"{first_name} {last_name}"),
    }


def _expected_record(
    entry: AttendanceEntry,
    employee_id: str,
    timezone_name: str,
    half_day_hours: float,
    workday_hours: float,
    timestamp: str,
) -> dict:
    local_timezone = ZoneInfo(timezone_name)
    check_in = datetime.combine(entry.attendance_date, entry.check_in, tzinfo=local_timezone)
    check_out = datetime.combine(entry.attendance_date, entry.check_out, tzinfo=local_timezone)
    working_hours = round((check_out - check_in).total_seconds() / 3600, 2)
    return {
        "id": str(uuid.uuid4()),
        "employee_id": employee_id,
        "attendance_date": entry.attendance_date.isoformat(),
        "check_in": check_in.isoformat(),
        "check_out": check_out.isoformat(),
        "break_duration_minutes": 0,
        "total_working_hours": working_hours,
        "status": status_for_working_hours(
            working_hours,
            half_day_hours=half_day_hours,
            workday_hours=workday_hours,
        ),
        "source": "excel_import",
        "created_at": timestamp,
        "updated_at": timestamp,
    }


def _sync_fields(
    existing: dict,
    expected: dict | None,
    updated_at: str,
    status_override: str | None = None,
) -> dict | None:
    if status_override:
        fields = {
            "check_in": None,
            "check_out": None,
            "break_duration_minutes": 0,
            "total_working_hours": 0,
            "status": status_override,
            "source": "excel_import",
        }
    elif expected is None:
        fields = {
            "check_in": None,
            "check_out": None,
            "break_duration_minutes": 0,
            "total_working_hours": 0,
            "status": "ABSENT",
            "source": "excel_import",
        }
    else:
        fields = {field: expected[field] for field in SYNC_FIELDS}
    if all(existing.get(field) == value for field, value in fields.items()):
        return None
    return {**fields, "updated_at": updated_at}


def _weekly_off_record(employee_id: str, attendance_date: date, timestamp: str) -> dict:
    return {
        "id": str(uuid.uuid4()),
        "employee_id": employee_id,
        "attendance_date": attendance_date.isoformat(),
        "check_in": None,
        "check_out": None,
        "break_duration_minutes": 0,
        "total_working_hours": 0,
        "status": "WEEKLY_OFF",
        "source": "excel_import",
        "created_at": timestamp,
        "updated_at": timestamp,
    }


async def import_workbook(
    workbook_path: Path,
    year: int,
    month: int,
    timezone_name: str,
    apply_changes: bool,
    sync_existing_only: bool = False,
    mark_sundays_weekly_off: bool = False,
) -> None:
    entries, ignored_day_31 = read_workbook(workbook_path, year, month)
    month_days = calendar.monthrange(year, month)[1]
    codes = sorted({entry.employee_code for entry in entries})
    database = Database()
    await database.connect()
    try:
        employees = await database.db.hrms_employees.find(
            {"employee_code": {"$in": codes}},
            {"_id": 0, "id": 1, "employee_code": 1, "first_name": 1, "last_name": 1, "user_id": 1},
        ).to_list(length=len(codes) + 1)
        employees_by_code = {}
        for employee in employees:
            code = _employee_code(employee.get("employee_code"))
            if code in employees_by_code:
                raise RuntimeError(f"Employee code {code} matches multiple HRMS employees")
            employees_by_code[code] = employee

        missing_codes = sorted(set(codes) - set(employees_by_code))
        if missing_codes:
            raise RuntimeError(f"Employee codes not found in HRMS: {', '.join(missing_codes)}")

        employees_without_accounts = []
        for code, employee in employees_by_code.items():
            workbook_names = {
                _normalized_name(entry.employee_name)
                for entry in entries
                if entry.employee_code == code
            }
            if not _employee_names_match(
                workbook_names,
                employee.get("first_name", ""),
                employee.get("last_name", ""),
            ):
                raise RuntimeError(f"Employee name does not match HRMS for employee code {code}")
            if not employee.get("user_id"):
                employees_without_accounts.append(code)

        policies = await database.list_hrms_policies()
        active_policy = next((policy for policy in policies if policy.get("is_active")), {})
        half_day_hours = float(active_policy.get("half_day_hours", 4))
        workday_hours = float(active_policy.get("workday_hours", 8))
        timestamp = datetime.now(timezone.utc).isoformat()
        expected_records = [
            _expected_record(
                entry,
                employees_by_code[entry.employee_code]["id"],
                timezone_name,
                half_day_hours,
                workday_hours,
                timestamp,
            )
            for entry in entries
        ]

        employee_ids = [employee["id"] for employee in employees_by_code.values()]
        existing_records = await database.db.hrms_attendance.find(
            {
                "employee_id": {"$in": employee_ids},
                "attendance_date": {
                    "$gte": date(year, month, 1).isoformat(),
                    "$lte": date(year, month, month_days).isoformat(),
                },
            },
            {"_id": 0},
        ).to_list(length=max(1000, len(employee_ids) * 31))
        existing_by_key = {
            (record["employee_id"], record["attendance_date"]): record
            for record in existing_records
        }
        code_by_employee_id = {
            employee["id"]: code for code, employee in employees_by_code.items()
        }

        if sync_existing_only:
            expected_by_key = {
                (record["employee_id"], record["attendance_date"]): record
                for record in expected_records
            }
            weekly_off_dates = [
                date(year, month, day)
                for day in range(1, month_days + 1)
                if date(year, month, day).weekday() == 6
            ] if mark_sundays_weekly_off else []
            weekly_off_keys = {
                (employee_id, day.isoformat())
                for employee_id in employee_ids
                for day in weekly_off_dates
            }
            updates = []
            unchanged = 0
            absent_updates = 0
            weekly_off_updates = 0
            for existing in existing_records:
                if existing.get("source") != "excel_import":
                    raise RuntimeError(
                        "Refusing to replace non-imported attendance for employee code "
                        f"{code_by_employee_id[existing['employee_id']]} "
                        f"on {existing['attendance_date']}; no records were written"
                    )
                if existing.get("approved_by"):
                    raise RuntimeError(
                        "Refusing to replace approved attendance for employee code "
                        f"{code_by_employee_id[existing['employee_id']]} "
                        f"on {existing['attendance_date']}; no records were written"
                    )
                key = (existing["employee_id"], existing["attendance_date"])
                is_weekly_off = key in weekly_off_keys
                expected = None if is_weekly_off else expected_by_key.get(key)
                fields = _sync_fields(
                    existing,
                    expected,
                    timestamp,
                    status_override="WEEKLY_OFF" if is_weekly_off else None,
                )
                if fields is None:
                    unchanged += 1
                    continue
                if is_weekly_off:
                    weekly_off_updates += 1
                elif expected is None:
                    absent_updates += 1
                updates.append((existing, fields))

            existing_keys = set(existing_by_key)
            skipped_new = sum(
                (record["employee_id"], record["attendance_date"]) not in existing_keys
                for record in expected_records
            )
            weekly_off_to_insert = [
                _weekly_off_record(employee_id, date.fromisoformat(day), timestamp)
                for employee_id, day in sorted(weekly_off_keys - existing_keys)
            ]
            changes = len(updates)
            print(
                f"Validated {len(employees_by_code)} employees and {len(expected_records)} workbook entries; "
                f"{changes} existing records to update ({absent_updates} to ABSENT, "
                f"{weekly_off_updates} to WEEKLY_OFF), "
                f"{len(weekly_off_to_insert)} Sunday WEEKLY_OFF records to add, "
                f"{unchanged} already matching, {skipped_new} workbook entries without existing records skipped, "
                f"{ignored_day_31} day-31 cells ignored."
            )
            if not apply_changes:
                print("Dry run only; no attendance records were changed. Re-run with --apply to synchronize.")
                return

            for existing, fields in updates:
                result = await database.db.hrms_attendance.update_one(
                    {
                        "id": existing["id"],
                        "employee_id": existing["employee_id"],
                        "attendance_date": existing["attendance_date"],
                    },
                    {"$set": fields},
                )
                if result.matched_count != 1:
                    raise RuntimeError(
                        "Attendance changed during synchronization for "
                        f"employee code {code_by_employee_id[existing['employee_id']]} "
                        f"on {existing['attendance_date']}"
                    )
                await database.create_hrms_audit_log(
                    {
                        "id": str(uuid.uuid4()),
                        "actor_user_id": "system:attendance_import",
                        "action": "attendance_import_updated",
                        "entity_type": "attendance",
                        "entity_id": existing["id"],
                        "details": {
                            "attendance_date": existing["attendance_date"],
                            "source": workbook_path.name,
                            "previous_status": existing.get("status"),
                            "updated_status": fields["status"],
                        },
                        "created_at": timestamp,
                    }
                )
            for record in weekly_off_to_insert:
                await database.db.hrms_attendance.insert_one(record)
                await database.create_hrms_audit_log(
                    {
                        "id": str(uuid.uuid4()),
                        "actor_user_id": "system:attendance_import",
                        "action": "attendance_import_weekly_off",
                        "entity_type": "attendance",
                        "entity_id": record["id"],
                        "details": {
                            "attendance_date": record["attendance_date"],
                            "source": workbook_path.name,
                            "updated_status": "WEEKLY_OFF",
                        },
                        "created_at": timestamp,
                    }
                )
            print(
                f"Updated {changes} existing attendance records and added "
                f"{len(weekly_off_to_insert)} Sunday WEEKLY_OFF records."
            )
            return

        to_insert = []
        for record in expected_records:
            existing = existing_by_key.get((record["employee_id"], record["attendance_date"]))
            if existing is None:
                to_insert.append(record)
                continue
            if all(existing.get(field) == record.get(field) for field in SYNC_FIELDS[:-1]):
                continue
            raise RuntimeError(
                "Conflicting attendance already exists for employee code "
                f"{code_by_employee_id[record['employee_id']]} "
                f"on {record['attendance_date']}; no records were written"
            )

        print(
            f"Validated {len(employees_by_code)} employees and {len(expected_records)} attendance entries; "
            f"{len(to_insert)} new, {len(expected_records) - len(to_insert)} already matching, "
            f"{ignored_day_31} day-31 cells ignored."
        )
        if employees_without_accounts:
            print(
                f"Warning: {len(employees_without_accounts)} employees have no linked HRMS account; "
                "their records will appear in admin views but not in those employees' self-service views."
            )
        if not apply_changes:
            print("Dry run only; no attendance records were changed. Re-run with --apply to import.")
            return

        for record in to_insert:
            await database.db.hrms_attendance.insert_one(record)
            await database.create_hrms_audit_log(
                {
                    "id": str(uuid.uuid4()),
                    "actor_user_id": "system:attendance_import",
                    "action": "attendance_import",
                    "entity_type": "attendance",
                    "entity_id": record["id"],
                    "details": {
                        "attendance_date": record["attendance_date"],
                        "source": workbook_path.name,
                    },
                    "created_at": timestamp,
                }
            )
        print(f"Imported {len(to_insert)} attendance records.")
    finally:
        await database.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Import attendance from an Excel workbook.")
    parser.add_argument("--workbook", required=True, type=Path)
    parser.add_argument("--year", required=True, type=int)
    parser.add_argument("--month", required=True, type=int)
    parser.add_argument("--timezone", default="Asia/Kolkata")
    parser.add_argument("--apply", action="store_true", help="Write validated records; default is dry-run.")
    parser.add_argument(
        "--sync-existing-only",
        action="store_true",
        help="Update existing records for workbook employees, mark formerly recorded blank days absent, and never insert or delete.",
    )
    parser.add_argument(
        "--mark-sundays-weekly-off",
        action="store_true",
        help="Create or update Sunday WEEKLY_OFF records (requires --sync-existing-only).",
    )
    args = parser.parse_args()
    if args.mark_sundays_weekly_off and not args.sync_existing_only:
        parser.error("--mark-sundays-weekly-off requires --sync-existing-only")
    asyncio.run(
        import_workbook(
            args.workbook,
            args.year,
            args.month,
            args.timezone,
            args.apply,
            args.sync_existing_only,
            args.mark_sundays_weekly_off,
        )
    )


if __name__ == "__main__":
    main()
