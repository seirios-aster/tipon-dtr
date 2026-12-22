import { readRegister, registerSheet, readBook } from "./excel.mjs";
import { localDay, stamp } from "./hours.mjs";

const key = (id, date) => id + "@" + date;
const requireMatch = (ok, message) => {
  if (!ok) throw Error(message);
};
const clock = (minutes) =>
  Math.floor((minutes % 1440) / 60) +
  ":" +
  String(minutes % 60).padStart(2, "0");
const serial = (date) => Date.parse(date + "T00:00:00Z") / 86400000 + 25569;
const fraction = (t) => (t - stamp(localDay(t))) / 86400000;

export function indexTemplate(sheet) {
  requireMatch(sheet, "Select the Excel register with the ALL sheet.");
  const { entries, days, ids, sections } = readRegister(sheet);
  const slots = new Map(),
    context = new Map(),
    blocks = new Map();
  for (const r of entries) {
    const k = key(r.id, r.date);
    requireMatch(
      r.id && !r.identityIssue && !slots.has(k),
      "Missing, duplicate or inconsistent employee ID on ALL row " +
        r.line +
        ".",
    );
    slots.set(k, r);
    if (!blocks.has(r.section)) {
      const h = sheet.rows[r.section - 1],
        sub = sheet.rows[r.section];
      const norm = (v) =>
        String(v ?? "")
          .toUpperCase()
          .replace(/[^A-Z]/g, "");
      requireMatch(
        norm(h[6]) === "RAWLOGS" &&
          norm(sub?.[8]) === "SCHEDULE" &&
          norm(sub?.[10]) === "REGHR" &&
          norm(sub?.[11]) === "OT" &&
          norm(sub?.[21]) === "DATEOFOUT",
        "Unexpected ALL layout near row " +
          r.section +
          ". Check the template headers.",
      );
      blocks.set(r.section, []);
    }
    blocks.get(r.section).push(r);
  }
  requireMatch(
    blocks.size === sections && ids === sections,
    "Each employee must have a single populated block.",
  );
  for (const block of blocks.values()) {
    const first = block[0],
      last = block.at(-1);
    requireMatch(
      block.length === days.length &&
        block.every(
          (r, i) =>
            r.date === days[i] &&
            r.line === first.line + i &&
            r.id === first.id,
        ),
      "Check the dates in each employee block.",
    );
    for (let i = first.section + 2; i <= last.line + 1; i++) {
      const date = sheet.rows[i - 1]?.[1];
      if (date instanceof Date)
        context.set(key(first.id, date.toISOString().slice(0, 10)), i);
    }
  }
  return { sheet, slots, context, blocks, ids, from: days[0], to: days.at(-1) };
}
export async function loadTemplate(file) {
  requireMatch(/\.xlsx$/i.test(file.name), "Select an .xlsx workbook.");
  const sheets = await readBook(file);
  return { ...indexTemplate(registerSheet(sheets)), file };
}
export function templateSchedules(template, unpaid) {
  const byId = new Map();
  for (const r of template.slots.values()) {
    if (!byId.has(r.id)) byId.set(r.id, new Map());
    if (r.scheduled) {
      requireMatch(
        unpaid < r.span,
        "The break must be shorter than the shift on ALL row " + r.line + ".",
      );
      byId.get(r.id).set(r.date, { start: r.a, end: r.a + r.span, unpaid });
    } else if (/^RD$/i.test(r.remark)) byId.get(r.id).set(r.date, null);
  }
  return { byId };
}

export function matchRows(template, rows) {
  const matched = new Map(),
    scans = new Map();
  for (const r of rows) {
    const slot = template.slots.get(key(r.code, r.date));
    requireMatch(
      slot,
      "No template row for ID " +
        r.code +
        " on " +
        r.date +
        ". Check the client, cutoff and employee IDs.",
    );
    requireMatch(
      !matched.has(slot.line),
      "Duplicate work date for ID " + r.code + ".",
    );
    requireMatch(
      !r.mismatch,
      "Check the shift for ID " +
        r.code +
        " on " +
        r.date +
        " before exporting.",
    );
    matched.set(slot.line, r);
    for (const scan of r.record.scans) {
      const line = template.context.get(key(r.code, localDay(scan.at)));
      requireMatch(
        line,
        "The template needs a date row for the overnight exit on " +
          localDay(scan.at) +
          ".",
      );
      if (!scans.has(line)) scans.set(line, []);
      scans
        .get(line)
        .push(new Date(scan.at + 28800000).toISOString().slice(11, 19));
    }
  }
  return { matched, scans };
}

// Edit only the register XML. Preserve workbook-specific print settings, styles,
// drawings, lookup tables and other worksheets from the supplied Excel package.
export async function fillTemplate(template, rows) {
  const { matched, scans } = matchRows(template, rows);
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(await template.file.arrayBuffer());
  async function xml(path) {
    const raw = await zip.file(path)?.async("string");
    requireMatch(
      raw && !raw.includes("<!DOCTYPE"),
      "Unsupported Excel workbook.",
    );
    const doc = new DOMParser().parseFromString(raw, "application/xml");
    requireMatch(!doc.querySelector("parsererror"), "Invalid Excel XML.");
    return doc;
  }
  const store = (path, doc) =>
    zip.file(path, new XMLSerializer().serializeToString(doc));
  const book = await xml("xl/workbook.xml"),
    rels = await xml("xl/_rels/workbook.xml.rels");
  const tab = [...book.querySelectorAll("sheet")].find(
    (s) => s.getAttribute("name").trim().toUpperCase() === "ALL",
  );
  const rid = tab.getAttribute("r:id");
  const target = [...rels.querySelectorAll("Relationship")]
    .find((r) => r.getAttribute("Id") === rid)
    ?.getAttribute("Target");
  requireMatch(
    /^((\/)?xl\/)?worksheets\/sheet\d+\.xml$/.test(target) &&
      !["1", "true"].includes(
        book.querySelector("workbookPr")?.getAttribute("date1904"),
      ),
    "Use a standard Excel register with 1900 dates.",
  );
  const path = "xl/" + target.slice(target.indexOf("worksheets/"));
  const doc = await xml(path),
    ns = doc.documentElement.namespaceURI;
  const rowMap = new Map(
    [...doc.querySelectorAll("sheetData > row")].map((r) => [
      +r.getAttribute("r"),
      r,
    ]),
  );
  function write(line, col, value) {
    const row = rowMap.get(line),
      ref = col + line;
    let c = row.querySelector('c[r="' + ref + '"]');
    if (!c) {
      if (value == null) return;
      c = doc.createElementNS(ns, "c");
      c.setAttribute("r", ref);
      row.insertBefore(
        c,
        [...row.children].find(
          (el) => el.getAttribute("r")?.replace(/\d/g, "") > col,
        ) ?? null,
      );
    }
    c.replaceChildren();
    c.removeAttribute("t");
    if (value == null) return;
    if (typeof value === "string") {
      c.setAttribute("t", "inlineStr");
      c
        .appendChild(doc.createElementNS(ns, "is"))
        .appendChild(doc.createElementNS(ns, "t")).textContent = value;
    } else
      c.appendChild(doc.createElementNS(ns, "v")).textContent = String(value);
  }
  for (const line of template.context.values())
    write(line, "G", scans.get(line)?.join(" ") || null);
  for (const block of template.blocks.values()) {
    let count = 0,
      ot = 0;
    for (const slot of block) {
      const i = slot.line,
        r = matched.get(i);
      write(i, "D", r ? fraction(r.record.start) : null);
      write(i, "E", r ? fraction(r.record.end) : null);
      write(i, "V", r ? serial(localDay(r.record.end)) : null);
      write(i, "K", r ? r.regular / 60 : null);
      write(i, "L", r ? r.approved / 60 : null);
      write(i, "W", r ? 1 : null);
      if (r) {
        count++;
        ot += r.approved;
        write(i, "I", r.plan ? clock(r.plan.start) : null);
        write(i, "J", r.plan ? clock(r.plan.end) : null);
      }
      for (const col of ["M", "S", "U"]) {
        const c = rowMap.get(i).querySelector('c[r="' + col + i + '"]');
        if (c?.querySelector("f")) c.querySelector("v")?.remove();
      }
    }
    const end = block.at(-1).line + 2;
    for (const [col, value] of [
      ["I", count],
      ["L", ot / 60],
    ]) {
      const c = rowMap.get(end)?.querySelector('c[r="' + col + end + '"]');
      if (c?.querySelector("f") && c.querySelector("v"))
        c.querySelector("v").textContent = String(value);
    }
  }
  store(path, doc);
  const calc = book.querySelector("calcPr");
  if (calc) {
    calc.setAttribute("fullCalcOnLoad", "1");
    calc.setAttribute("calcMode", "auto");
  }
  store("xl/workbook.xml", book);
  if (zip.file("xl/calcChain.xml")) {
    zip.remove("xl/calcChain.xml");
    rels.querySelector('Relationship[Type$="/calcChain"]')?.remove();
    store("xl/_rels/workbook.xml.rels", rels);
    const types = await xml("[Content_Types].xml");
    types.querySelector('Override[PartName="/xl/calcChain.xml"]')?.remove();
    store("[Content_Types].xml", types);
  }
  return zip.generateAsync({
    type: "blob",
    compression: "DEFLATE",
    mimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
