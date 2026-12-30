export const formatWorkingHours = (hours) => {
  const numericHours = Number(hours || 0);
  const totalMinutes = Number.isFinite(numericHours) ? Math.max(0, Math.round(numericHours * 60)) : 0;
  return `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`;
};
