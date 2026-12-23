import { revealDialogError, DialogHeading } from "../Confirmation.jsx";
import { useGrid } from "../Grid.jsx";
import React, { useState, useRef } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Download, Upload, X } from "lucide-react";
import { saveBook, readBook } from "../excel.mjs";
import { validateLinks } from "./roster.mjs";
import {
  masterlistHeaders,
  masterlistSheet,
  readEmployeeList,
  isMaster,
  readMaster,
} from "../master.mjs";
import { saveError } from "./saveError.mjs";

export function EmployeeImport({ workspace, busy, lock, done }) {
  const [open, show] = useState(false);
  const [batch, setBatch] = useState(null);
  const [error, fail] = useState("");
  const input = useRef(null);
  const { client, roster, isAdmin } = workspace;
  const grid = useGrid(
    batch ? [...batch.list.people] : [],
    [
      ["Biometric No.", (r) => r[0]],
      ["Member ID", (r) => r[1].memberId],
      ["Member Name", (r) => r[1].name],
    ],
    { scope: !!batch },
  );
  function toggle(value) {
    if (busy) return;
    setBatch(null);
    fail("");
    show(value);
  }
  async function template() {
    lock(true);
    fail("");
    try {
      await saveBook("Employee-Masterlist", {
        [masterlistSheet]: [masterlistHeaders],
      });
    } catch {
      fail("Could not download the template. Try again.");
    } finally {
      lock(false);
    }
  }
  async function read(file) {
    if (!file) return;
    lock(true);
    fail("");
    try {
      if (!/\.xlsx$/i.test(file.name))
        throw Error("Choose an Excel (.xlsx) employee list.");
      const sheets = await readBook(file);
      const list = isMaster(sheets)
        ? readMaster(sheets, client.name)
        : readEmployeeList(sheets, client.name);
      if (
        !isAdmin &&
        [...list.people.values()].some((p) => p.rate !== "" || p.check)
      )
        throw Error(
          "Only admins can upload rates. Remove pay data and try again.",
        );
      validateLinks(roster, list);
      const existing = roster.employees.filter(([id]) => list.people.has(id));
      const renamed = existing.filter(
        ([id, name]) => list.people.get(id).name !== name,
      );
      if (roster.employees.length + list.people.size - existing.length > 10049)
        throw Error("This list exceeds the client limit of 10,049 employees.");
      setBatch({ list, matched: existing.length, renamed });
    } catch (e) {
      fail(e.message);
    } finally {
      lock(false);
    }
  }
  async function apply() {
    lock(true);
    fail("");
    try {
      await workspace.updateRoster(batch.list, null, true);
      show(false);
      done(batch.list.days);
      setBatch(null);
    } catch (e) {
      fail(saveError(e));
    } finally {
      lock(false);
    }
  }
  return (
    <Dialog.Root open={open} onOpenChange={toggle}>
      <Dialog.Trigger asChild>
        <button disabled={busy}>
          <Upload />
          Import employees
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="shade" />
        <Dialog.Content className="modal">
          <div className="line">
            <DialogHeading icon={Upload}>
              {batch ? "Review employees" : "Import employees"}
            </DialogHeading>
            <Dialog.Close asChild>
              <button className="plain" aria-label="Close" disabled={busy}>
                <X />
              </button>
            </Dialog.Close>
          </div>
          <div className="modal-body" key={batch ? "review" : "upload"}>
            <Dialog.Description className="wrap-anywhere">
              {batch ? "Review changes for " : "Add a team to "}
              <strong>{client.name}</strong>.
            </Dialog.Description>
            {batch ? (
              <>
                <strong>
                  {batch.list.people.size - batch.matched} new · {batch.matched}{" "}
                  matching IDs
                </strong>
                <p
                  className={
                    batch.list.days.length
                      ? "mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950"
                      : "mt-2 text-sm"
                  }
                >
                  {batch.list.days.length
                    ? "This workbook includes schedules. It will replace shifts on matching dates, including blank shifts."
                    : "Schedules will stay unchanged. Assign shifts in Schedules."}
                </p>
                {grid.chips}
                {grid.active && <p>Import includes all rows in the file.</p>}
                <div
                  className="my-3 max-h-52 overflow-auto"
                  tabIndex={0}
                  role="region"
                  aria-label="Employee preview"
                >
                  <table>
                    {grid.header}
                    <tbody>
                      {grid.rows.map(([id, p]) => (
                        <tr key={id}>
                          <td>{id}</td>
                          <td>{p.memberId || "—"}</td>
                          <td>{p.name}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {batch.matched > 0 && (
                  <p>
                    Matching IDs update existing records. Other employees keep
                    their details.
                  </p>
                )}
                {batch.renamed.length > 0 && (
                  <div className="max-h-36 overflow-auto rounded-lg bg-amber-50 p-3 text-sm">
                    <strong>Check name changes before saving</strong>
                    {batch.renamed.map(([id, name]) => (
                      <div key={id} className="wrap-anywhere">
                        {id} · {name} → {batch.list.people.get(id).name}
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <>
                <p>
                  Choose the Excel masterlist with a{" "}
                  <strong>Pay Group Members</strong> sheet. Each row needs a
                  Biometric No., Member ID and Member Name.{" "}
                  {isAdmin
                    ? "Position and Daily Rate are optional."
                    : "Leave Daily Rate blank. Only admins can import pay data."}
                </p>
                <input
                  hidden
                  ref={input}
                  type="file"
                  accept=".xlsx"
                  aria-label="Employee list file"
                  onChange={(e) => {
                    read(e.target.files[0]);
                    e.target.value = "";
                  }}
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => input.current.click()}
                  >
                    <Upload />
                    Choose Excel file
                  </button>
                  <button className="quiet" disabled={busy} onClick={template}>
                    <Download />
                    Download template
                  </button>
                </div>
              </>
            )}
            {error && (
              <p role="alert" ref={revealDialogError}>
                {error}
              </p>
            )}
          </div>
          {batch && (
            <div className="dialog-actions">
              <button disabled={busy} onClick={() => toggle(true)}>
                Back
              </button>
              <button className="primary" disabled={busy} onClick={apply}>
                {busy ? "Saving…" : "Save employees"}
              </button>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
