export function shiftName(shift) {
  return shift.name + " (" + (shift.schedule_id || "No code") + ")";
}

export function shiftHours(start, end) {
  return start + "–" + end + (end < start ? " (+1 day)" : "");
}

export function shiftLabel(shift) {
  return shiftName(shift) + " · " + shiftHours(shift.starts, shift.ends);
}
