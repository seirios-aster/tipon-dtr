// Fictional two-week register. The first Monday is also a biweekly boundary.
const dateAt = (day) => new Date(Date.UTC(2026, 9, 5 + day));
const pad = (n) => String(n).padStart(2, "0");
const clock = (minutes) =>
  pad(Math.floor(minutes / 60) % 24) + ":" + pad(minutes % 60);

const roster = [
  { id: "DEMO-01", firstDay: 0, start: 6, end: 14 },
  { id: "DEMO-02", firstDay: 0, start: 8, end: 17 },
  { id: "DEMO-03", firstDay: 2, start: 22, end: 30 },
];
const arrivalOffsets = [-7, -4, 12, 0, -2, -6, 3, -5, 0, -8];
const departureOffsets = [3, 36, 4, -10, 1, 64, 2, 0, 5, 32];

export function sampleSheets() {
  const rows = [];
  roster.forEach(({ id, firstDay, start, end }, person) => {
    rows.push(
      [id, "Sample employee"],
      [],
      [],
      [],
      [],
      [null, "DATE", "DAY", "TIME IN", "TIME OUT", "REGULAR", "RAWLOGS"],
      [
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        "SCHEDULE",
        null,
        "REG HR",
        "OT",
        null,
        "REMARKS",
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        "DATE OF OUT",
      ],
    );

    // The day after cutoff carries the final overnight scan only.
    const days = Array.from({ length: 15 }, (_, day) => [
      day < 14 ? id : null,
      dateAt(day),
      ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][day % 7],
    ]);
    function scan(day, minutes, seconds) {
      const row = days[day + Math.floor(minutes / 1440)];
      const value = clock(minutes) + ":" + pad(seconds);
      row[6] = row[6] ? row[6] + " " + value : value;
    }
    for (let day = 0; day < 14; day++) {
      const row = days[day];
      const weekday = day % 7;
      if (weekday < firstDay || weekday >= firstDay + 5) {
        row[13] = "RD";
        continue;
      }
      const shift = Math.floor(day / 7) * 5 + weekday - firstDay;
      const pattern = (shift + person * 3) % 10;
      const arrival = start * 60 + arrivalOffsets[pattern];
      const departure = end * 60 + departureOffsets[pattern];
      scan(day, arrival, (pattern * 11 + 7) % 60);
      // Two review cases: an adjusted recorded pair and a missing biometric exit.
      if (!(person === 1 && shift === 6))
        scan(day, departure, (pattern * 13 + 19) % 60);
      const adjusted = person === 0 && shift === 2;
      const recordedEnd = adjusted ? departure + 30 : departure;
      row[3] = clock(adjusted ? start * 60 : arrival);
      row[4] = clock(recordedEnd);
      row[8] = clock(start * 60);
      row[9] = clock(end * 60);
      row[10] = end - start;
      row[11] = Math.floor(Math.max(0, recordedEnd - end * 60) / 30) / 2;
      row[21] = dateAt(day + Math.floor(recordedEnd / 1440));
    }
    rows.push(...days);
  });
  return [{ name: "ALL", rows }];
}
