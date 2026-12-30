import { formatWorkingHours } from './attendanceUtils';

describe('formatWorkingHours', () => {
  it('displays decimal hours as carried hours and minutes', () => {
    expect(formatWorkingHours(8.75)).toBe('8h 45m');
    expect(formatWorkingHours(8.65)).toBe('8h 39m');
  });

  it('carries rounded minutes into the next hour', () => {
    expect(formatWorkingHours(8.999)).toBe('9h 0m');
  });
});
