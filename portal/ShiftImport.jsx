import React, { useState, useRef } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Download,
  Upload,
  CloudUpload,
  FileSpreadsheet,
  X,
  Check,
  ArrowLeft,
} from "lucide-react";
import { revealDialogError, DialogHeading } from "../Confirmation.jsx";
import { downloadBook, readBook } from "../excel.mjs";
import { headers, reviewShifts, shiftWorkbook } from "./shiftImport.mjs";
import { shiftName } from "../shiftLabel.mjs";
import { saveError } from "./saveError.mjs";

export function ShiftImport({ workspace, busy, lock, done }) {
  const [open, show] = useState(false),
    [batch, setBatch] = useState(null),
    [error, fail] = useState("");
  const input = useRef(null);
  function toggle(value) {
    if (busy) return;
    fail("");
    setBatch(null);
    show(value);
  }
  async function download() {
    lock(true);
    fail("");
    try {
      await downloadBook("Tipon-Shifts", await shiftWorkbook());
    } catch {
      fail("Could not download the template. Try again.");
    } finally {
      lock(false);
    }
  }
  async function read(file) {
    if (!file || busy) return;
    lock(true);
    fail("");
    try {
      if (!/\.xlsx$/i.test(file.name))
        throw Error("Choose an Excel (.xlsx) workbook.");
      const review = reviewShifts(
        await readBook(file),
        workspace.roster.templates,
      );
      setBatch({ ...review, file: file.name });
    } catch (e) {
      fail(e.message);
    } finally {
      lock(false);
    }
  }
  async function apply() {
    if (busy || batch.issues || !batch.added.length) return;
    lock(true);
    fail("");
    try {
      await workspace.importShifts(batch.added);
      done(batch.added.length);
      show(false);
      setBatch(null);
    } catch (e) {
      fail(
        e.code === "23505"
          ? "A shift already exists. Reload the client and review this file again."
          : saveError(e),
      );
    } finally {
      lock(false);
    }
  }
  const template = (
    <button disabled={busy} onClick={download}>
      <Download />
      Download template
    </button>
  );
  return (
    <Dialog.Root open={open} onOpenChange={toggle}>
      <div className="flex flex-wrap gap-2">
        {template}
        <Dialog.Trigger asChild>
          <button disabled={busy} className="quiet">
            <Upload />
            Import shifts
          </button>
        </Dialog.Trigger>
      </div>
      {!open && error && <p role="alert">{error}</p>}
      <Dialog.Portal>
        <Dialog.Overlay className="shade" />
        <Dialog.Content
          className="modal w-[min(600px,94vw)]!"
          onInteractOutside={(e) => e.preventDefault()}
        >
          <div className="line">
            <DialogHeading icon={batch ? FileSpreadsheet : Upload}>
              {batch ? "Review shifts" : "Import shifts"}
            </DialogHeading>
            <Dialog.Close asChild>
              <button disabled={busy} className="plain" aria-label="Close">
                <X />
              </button>
            </Dialog.Close>
          </div>
          <div className="modal-body">
            <Dialog.Description className="wrap-anywhere">
              <strong>{workspace.client.name}</strong> ·{" "}
              {batch
                ? batch.file
                : "Review reusable shifts before adding them to this client."}
            </Dialog.Description>
            {!batch ? (
              <>
                <div
                  className="grid justify-items-center gap-2 rounded-xl border border-dashed border-blue-300 bg-blue-50/60 px-3 py-6 text-center"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (!busy) read(e.dataTransfer.files[0]);
                  }}
                >
                  <CloudUpload className="size-8! text-blue-600" />
                  <strong>Drop your Excel file here</strong>
                  <span className="text-sm">.xlsx · Up to 10 MB</span>
                  <input
                    hidden
                    type="file"
                    accept=".xlsx"
                    aria-label="Shift workbook"
                    ref={input}
                    onChange={(e) => {
                      read(e.target.files[0]);
                      e.target.value = "";
                    }}
                  />
                  <button
                    className="primary mt-2"
                    disabled={busy}
                    onClick={() => input.current.click()}
                  >
                    <Upload />
                    Choose file
                  </button>
                </div>
                <div className="my-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3">
                  <strong>Excel template</strong>
                  {template}
                </div>
                <p className="text-sm">
                  Fill in the <strong>Shifts</strong> sheet. Use 0600 or 06:00
                  for 6 AM. The Examples sheet is for reference only.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {headers.map((h) => (
                    <span
                      key={h}
                      className="rounded-md bg-slate-100 px-2 py-1 text-sm"
                    >
                      {h}
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <>
                <div className="mb-3 text-sm">
                  <strong>{batch.added.length} new</strong> · {batch.skipped}{" "}
                  unchanged · {batch.issues} to fix
                </div>
                <div
                  className="max-h-[38dvh] overflow-auto rounded-xl border border-slate-200"
                  tabIndex={0}
                  role="region"
                  aria-label="Shift preview"
                >
                  <table className="w-full">
                    <thead>
                      <tr>
                        {["Row", "Shift", "Start", "End", "Status"].map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {batch.rows.map((r) => (
                        <React.Fragment key={r.number}>
                          <tr>
                            <td>{r.number}</td>
                            <td className="whitespace-normal! wrap-anywhere">
                              {shiftName(r)}
                            </td>
                            <td>{r.starts || "—"}</td>
                            <td>
                              {r.ends || "—"}
                              {r.ends < r.starts && <sup>+1</sup>}
                            </td>
                            <td
                              className={
                                r.error
                                  ? "text-red-700!"
                                  : r.status === "New"
                                    ? "text-emerald-700!"
                                    : ""
                              }
                            >
                              {r.status}
                            </td>
                          </tr>
                          {r.error && (
                            <tr>
                              <td
                                colSpan={5}
                                className="whitespace-normal! wrap-anywhere text-red-700!"
                              >
                                Row {r.number} · {r.error}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="my-3 text-sm">
                  +1 means the shift ends the next day.
                </p>
                <div className="rounded-xl bg-blue-50 p-3 text-sm text-blue-950">
                  {batch.issues
                    ? "Fix the flagged rows in Excel and upload again."
                    : "Existing shifts will be skipped. Employee assignments will stay the same."}
                </div>
              </>
            )}
            {error && (
              <p role="alert" ref={revealDialogError}>
                {error}
              </p>
            )}
          </div>
          <div className="dialog-actions">
            {batch ? (
              <>
                <button disabled={busy} onClick={() => toggle(true)}>
                  <ArrowLeft />
                  Change file
                </button>
                <button
                  className="primary"
                  disabled={busy || !!batch.issues || !batch.added.length}
                  onClick={apply}
                >
                  <Check />
                  Import {batch.added.length}{" "}
                  {batch.added.length === 1 ? "shift" : "shifts"}
                </button>
              </>
            ) : (
              <Dialog.Close asChild>
                <button disabled={busy}>Cancel</button>
              </Dialog.Close>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
