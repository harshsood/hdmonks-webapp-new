"""Restricted HRMS salary templates, assignments, revisions, and salary history."""

import uuid
import calendar
import re
from datetime import date, datetime
from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException
from pymongo.errors import DuplicateKeyError

from database import database
from hrms_rbac import has_permission, require_hrms_permission
from hrms_payroll import calculate_payroll, salary_structure_totals
from models import SalaryAssignmentCreate, SalaryRevisionCreate, SalaryTemplateCreate

salary_router = APIRouter(prefix="/api/hrms/salary", tags=["HRMS Salary"])

EARNING_CODES = {"BASIC", "HRA", "CONVEYANCE", "SPECIAL_ALLOWANCE", "MEDICAL_ALLOWANCE", "OTHER_ALLOWANCE", "BONUS", "INCENTIVE", "OVERTIME"}
DEDUCTION_CODES = {"PF", "ESI", "PROFESSIONAL_TAX", "TDS", "LOAN", "ADVANCE", "OTHER_DEDUCTION", "LWF"}


def now_iso() -> str:
    return datetime.utcnow().isoformat()


def project_salary(record: dict) -> dict:
    result = dict(record)
    result.pop("_id", None)
    result.pop("employee_id", None)
    return result


def validate_components(earnings: list, deductions: list) -> None:
    for expected_type, components, allowed in (
        ("earning", earnings, EARNING_CODES),
        ("deduction", deductions, DEDUCTION_CODES),
    ):
        codes = set()
        for component in components:
            code = component["code"]
            if component["component_type"] != expected_type or code not in allowed:
                raise HTTPException(status_code=400, detail=f"Unsupported salary component: {code}")
            if code in codes:
                raise HTTPException(status_code=400, detail=f"Duplicate salary component: {code}")
            codes.add(code)
            if code == "LWF" and (
                component.get("percentage") != 0.02
                or component.get("calculation_base") != "BASIC"
                or component.get("amount", 0)
            ):
                raise HTTPException(status_code=400, detail="LWF must be calculated as 0.02% of BASIC")
            if component.get("percentage") is not None:
                base = component.get("calculation_base")
                if not base or base != "GROSS" and base not in EARNING_CODES:
                    raise HTTPException(status_code=400, detail=f"A valid calculation base is required for {code}")
                if component.get("amount", 0):
                    raise HTTPException(status_code=400, detail=f"Choose either a fixed amount or percentage for {code}")


async def employee_for_user(session: dict) -> dict:
    employee = await database.db.hrms_employees.find_one({"user_id": session["user_id"]}, {"_id": 0})
    if not employee:
        raise HTTPException(status_code=404, detail="No HRMS employee profile is linked to this account")
    return employee


async def authorized_employee(employee_id: str, session: dict, allow_own: bool = True) -> dict:
    employee = await database.get_hrms_employee(employee_id)
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    if allow_own and employee.get("user_id") == session["user_id"] and "employee" in session.get("roles", []):
        return employee
    if not has_permission(session, "salary.view"):
        raise HTTPException(status_code=403, detail="Salary access is restricted")
    return employee


async def audit(session: dict, action: str, employee_id: str, details: Dict[str, Any]) -> None:
    await database.create_hrms_audit_log({
        "id": str(uuid.uuid4()), "actor_user_id": session["user_id"], "action": action,
        "entity_type": "salary", "entity_id": employee_id, "details": details, "created_at": now_iso(),
    })


@salary_router.get("/templates")
async def list_salary_templates(session: dict = Depends(require_hrms_permission("salary.view"))):
    return {"success": True, "data": await database.list_hrms_salary_templates(active_only=True)}


@salary_router.post("/templates")
async def create_salary_template(payload: SalaryTemplateCreate, session: dict = Depends(require_hrms_permission("salary.create"))):
    earnings = [component.model_dump() for component in payload.earnings]
    deductions = [component.model_dump() for component in payload.deductions]
    validate_components(earnings, deductions)
    data = payload.model_dump(exclude={"earnings", "deductions"})
    data.update({"id": str(uuid.uuid4()), "earnings": earnings, "deductions": deductions, "created_by": session["user_id"], "created_at": now_iso(), "updated_at": now_iso()})
    try:
        created = await database.create_hrms_salary_template(data)
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="Salary template name already exists")
    await audit(session, "salary_template_created", data["id"], {"name": data["name"]})
    return {"success": True, "data": created}


@salary_router.get("/employees/{employee_id}")
async def get_employee_salary(employee_id: str, session: dict = Depends(require_hrms_permission("hrms.access"))):
    await authorized_employee(employee_id, session)
    assignment = await database.get_hrms_salary_assignment(employee_id)
    return {"success": True, "data": project_salary(assignment) if assignment else None}


@salary_router.get("/employees/{employee_id}/history")
async def get_salary_history(employee_id: str, session: dict = Depends(require_hrms_permission("hrms.access"))):
    await authorized_employee(employee_id, session)
    history = await database.list_hrms_salary_history(employee_id)
    return {"success": True, "data": [project_salary(item) for item in history]}


@salary_router.get("/employees/{employee_id}/payslips")
async def list_employee_payslips(employee_id: str, session: dict = Depends(require_hrms_permission("hrms.access"))):
    await authorized_employee(employee_id, session)
    payslips = await database.list_hrms_payslips(employee_id)
    return {"success": True, "data": [project_salary(item) for item in payslips]}


@salary_router.post("/employees/{employee_id}/payslips/{period}")
async def generate_employee_payslip(employee_id: str, period: str, session: dict = Depends(require_hrms_permission("payroll.calculate"))):
    await authorized_employee(employee_id, session, allow_own=False)
    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", period):
        raise HTTPException(status_code=400, detail="Payroll period must use YYYY-MM format")

    period_start = date.fromisoformat(f"{period}-01")
    if period > datetime.utcnow().strftime("%Y-%m"):
        raise HTTPException(status_code=400, detail="Future payroll periods cannot be generated")
    period_end = date(period_start.year, period_start.month, calendar.monthrange(period_start.year, period_start.month)[1])
    assignments = await database.list_hrms_salary_history(employee_id)
    applicable = sorted(
        [item for item in assignments if item.get("effective_date", "") <= period_end.isoformat()],
        key=lambda item: (item.get("effective_date", ""), item.get("created_at", "")),
    )
    if not applicable:
        raise HTTPException(status_code=400, detail="No salary assignment is effective for this payroll period")
    before_period = [item for item in applicable if item.get("effective_date", "") < period_start.isoformat()]
    during_period = [item for item in applicable if period_start.isoformat() <= item.get("effective_date", "") <= period_end.isoformat()]
    schedules = ([before_period[-1]] if before_period else []) + during_period
    assignment = applicable[-1]
    attendance = await database.list_hrms_attendance({
        "employee_id": employee_id,
        "attendance_date": {"$gte": period_start.isoformat(), "$lte": period_end.isoformat()},
    })
    leave_applications = await database.db.hrms_leave_applications.find({
        "employee_id": employee_id,
        "status": "approved",
        "start_date": {"$lte": period_end.isoformat()},
        "end_date": {"$gte": period_start.isoformat()},
    }, {"_id": 0}).to_list(length=1000)
    calculation = calculate_payroll(schedules, period, attendance, leave_applications)
    employee = await database.get_hrms_employee(employee_id)
    payslip = {
        "id": str(uuid.uuid4()),
        "employee_id": employee_id,
        "employee_name": f'{employee.get("first_name", "")} {employee.get("last_name", "")}'.strip(),
        "employee_code": employee.get("employee_code", ""),
        "salary_assignment_id": assignment["id"],
        "salary_assignment_ids": [item["id"] for item in schedules],
        **calculation,
        "generated_by": session["user_id"],
        "generated_at": now_iso(),
    }
    try:
        created = await database.create_hrms_payslip(payslip)
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="A payslip already exists for this employee and period")
    await audit(session, "payslip_generated", employee_id, {"payslip_id": payslip["id"], "period": period})
    return {"success": True, "data": project_salary(created)}


@salary_router.post("/employees/{employee_id}")
async def assign_employee_salary(employee_id: str, payload: SalaryAssignmentCreate, session: dict = Depends(require_hrms_permission("salary.create"))):
    await authorized_employee(employee_id, session, allow_own=False)
    earnings = [component.model_dump() for component in payload.earnings]
    deductions = [component.model_dump() for component in payload.deductions]
    validate_components(earnings, deductions)
    gross_salary, net_salary = salary_structure_totals(earnings, deductions)
    if net_salary < 0:
        raise HTTPException(status_code=400, detail="Configured deductions cannot exceed monthly earnings")
    data = payload.model_dump(exclude={"earnings", "deductions"})
    data.update({"id": str(uuid.uuid4()), "employee_id": employee_id, "gross_salary": gross_salary, "net_salary": net_salary, "earnings": earnings, "deductions": deductions, "created_by": session["user_id"], "created_at": now_iso()})
    created = await database.create_hrms_salary_assignment(data)
    await audit(session, "salary_assigned", employee_id, {"assignment_id": data["id"], "change_type": data["change_type"], "effective_date": data["effective_date"]})
    return {"success": True, "data": project_salary(created)}


@salary_router.post("/employees/{employee_id}/revision")
async def revise_employee_salary(employee_id: str, payload: SalaryRevisionCreate, session: dict = Depends(require_hrms_permission("salary.update"))):
    await authorized_employee(employee_id, session, allow_own=False)
    earnings = [component.model_dump() for component in payload.earnings]
    deductions = [component.model_dump() for component in payload.deductions]
    validate_components(earnings, deductions)
    gross_salary, net_salary = salary_structure_totals(earnings, deductions)
    if net_salary < 0:
        raise HTTPException(status_code=400, detail="Configured deductions cannot exceed monthly earnings")
    data = payload.model_dump(exclude={"earnings", "deductions"})
    data.update({"id": str(uuid.uuid4()), "employee_id": employee_id, "gross_salary": gross_salary, "net_salary": net_salary, "earnings": earnings, "deductions": deductions, "created_by": session["user_id"], "created_at": now_iso()})
    created = await database.create_hrms_salary_assignment(data)
    await audit(session, "salary_revision_created", employee_id, {"assignment_id": data["id"], "change_type": data["change_type"], "effective_date": data["effective_date"]})
    return {"success": True, "data": project_salary(created)}
