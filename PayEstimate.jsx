import React, { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { Calculator } from "lucide-react";
import { exampleRules, paySchema, estimatePay } from "./pay.mjs";

const currency = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
});
const money = (amount) => (amount == null ? "—" : currency.format(amount));

export function usePayEstimate(data, approved, initialRules) {
  const [enabled, setEnabled] = useState(!!initialRules);
  const { register, watch } = useForm({
    defaultValues: initialRules || exampleRules,
  });
  const schema = useMemo(() => paySchema(data.rows), [data.rows]);
  const values = watch();
  const parsed = enabled && schema.safeParse(values);
  const pay = parsed?.success
    ? { rules: parsed.data, items: estimatePay(data, approved, parsed.data) }
    : null;
  return {
    enabled,
    setEnabled,
    register,
    pay,
    issues: parsed?.error?.issues || [],
  };
}

export function PayEstimate({ state, busy, duration }) {
  const { enabled, setEnabled, register, pay, issues } = state;
  const included = pay?.items.filter((r) => r.gross != null) || [];
  const flagged = pay?.items.filter((r) => r.status !== "Estimated").length;
  return (
    <section
      aria-label="Pay options"
      className="my-5 rounded-2xl bg-blue-50/60 p-4 sm:p-5 ring-1 ring-blue-100"
    >
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <label className="flat-check cursor-pointer">
          <input
            type="checkbox"
            disabled={busy}
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          <strong className="text-base">Include gross pay estimate</strong>
        </label>
        <span className="inline-flex items-center gap-2 text-sm text-slate-600">
          <Calculator size={16} aria-hidden />
          Separate Excel sheet
        </span>
      </div>
      {enabled && (
        <>
          <p>
            These are example rules. In Admin, enter a positive daily rate with
            up to two decimals and clear the Rate check note after verification.
            Only paired shifts and approved OT count.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              ["hours", "Paid hours per day", "0.01"],
              ["multiplier", "OT multiplier", "0.01"],
              ["shortBreak", "Break for shifts ≤ 8h (min)", "1"],
              ["longBreak", "Break for shifts > 8h (min)", "1"],
            ].map(([key, label, step]) => {
              const problem = issues.find((i) => i.path[0] === key);
              return (
                <label key={key} className="self-start">
                  {label}
                  <input
                    type="number"
                    step={step}
                    disabled={busy}
                    className="w-full min-w-0"
                    aria-label={label}
                    aria-invalid={!!problem}
                    aria-describedby={problem ? "error-" + key : undefined}
                    {...register(key, { valueAsNumber: true })}
                  />
                  {problem && (
                    <small id={"error-" + key} role="alert">
                      {problem.message}
                    </small>
                  )}
                </label>
              );
            })}
          </div>
          <p>
            Daily rate ÷ paid hours gives the hourly rate. Breaks are centered
            in each shift and deducted only where they overlap attendance. No
            allowances, holiday, rest-day or night premiums, or payroll
            deductions.
          </p>
          {pay && (
            <>
              <div
                role="status"
                className="flex flex-wrap justify-between items-center gap-2"
              >
                <strong className="tabular-nums text-lg">
                  Estimated subtotal{" "}
                  {included.length
                    ? money(
                        included.reduce(
                          (n, r) => n + Math.round(r.gross * 100),
                          0,
                        ) / 100,
                      )
                    : "—"}
                </strong>
                <span className="font-medium">
                  {included.length} of {pay.items.length}{" "}
                  {pay.items.length === 1 ? "employee" : "employees"} included ·{" "}
                  {flagged} to review
                </span>
              </div>
              {flagged > 0 && (
                <p className="text-amber-900">
                  Review flagged rows before using this subtotal. Held shifts
                  and missing dates are excluded. Blank amounts are omitted.
                </p>
              )}
              <div
                className="scroll bg-white"
                tabIndex={0}
                role="region"
                aria-label="Gross pay preview"
              >
                <table className="tabular-nums">
                  <thead>
                    <tr>
                      {[
                        "Employee",
                        "Daily rate",
                        "Breaks",
                        "Regular after breaks",
                        "Approved OT",
                        "Est. gross",
                        "Review status",
                      ].map((k) => (
                        <th key={k}>{k}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {pay.items.map((r) => (
                      <tr key={r.id}>
                        <td>
                          {r.name}
                          <em>{r.id}</em>
                        </td>
                        <td>{money(r.rate)}</td>
                        <td>{duration(r.breaks)}</td>
                        <td>{duration(r.regular)}</td>
                        <td>{duration(r.ot)}</td>
                        <td>
                          <strong>{money(r.gross)}</strong>
                        </td>
                        <td className={r.status === "Estimated" ? "" : "warn"}>
                          {r.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="text-sm text-slate-600">
                The export will include daily rates and estimated pay for the
                full cutoff. Keep it private.
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
