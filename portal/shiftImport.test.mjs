import { test } from "node:test";
import assert from "node:assert/strict";
import { headers, shiftWorkbook, reviewShifts } from "./shiftImport.mjs";
import { readBook } from "../excel.mjs";

test("Shift template round trips without importing its examples", async () => {
  const book = await shiftWorkbook();
  const read = async () =>
    readBook(new File([await book.xlsx.writeBuffer()], "test.xlsx"));
  const awaited = await read();
  assert.throws(() => reviewShifts(awaited), /Add your shifts/);
  book.worksheets[0].addRows([
    [1, "0600", "1430", "Day"],
    [2, 700, 1530, "Day"],
    [3, 22 / 24, 6 / 24, "Late"],
  ]);
  const result = reviewShifts(await read());
  assert.equal(result.issues, 0);
  assert.deepEqual(
    result.added.map((t) => [t.starts, t.ends]),
    [
      ["06:00", "14:30"],
      ["07:00", "15:30"],
      ["22:00", "06:00"],
    ],
  );
  assert.equal(reviewShifts(await read(), result.added).skipped, 3);
});
test("Detect conflicting and invalid rows without overwriting shifts", () => {
  const rows = [
    headers,
    [1, "0600", "1430", "Day"],
    [1, "0800", "1600", "Day"],
    [2, "2360", "18:00", "Late"],
    [3, "09:00", "0900", "Bad"],
    [4, "10:00 PM", "12:00 AM", "Night"],
  ];
  const result = reviewShifts(
    [{ name: "Sheet1", rows }],
    [{ name: "Day", schedule_id: "1", starts: "08:00", ends: "17:00" }],
  );
  assert.equal(result.issues, 4);
  assert.equal(result.added[0].ends, "00:00");
  assert.match(result.rows[0].error, /Already saved/);
  assert.match(result.rows[1].error, /Duplicate/);
  assert.throws(
    () => reviewShifts([{ name: "Sheet1", rows: [["Other"]] }]),
    /four columns/,
  );
});
