"""Pure attendance status calculations shared by attendance routes and tests."""


def status_for_working_hours(working_hours: float, half_day_hours: float = 4, workday_hours: float = 8) -> str:
    if working_hours < half_day_hours:
        return "ABSENT"
    if working_hours < workday_hours:
        return "HALF_DAY"
    return "PRESENT"