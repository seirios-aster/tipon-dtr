import { DateField } from "./DateField.jsx";
import React, { useState } from "react";
import {
  useReactTable,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
} from "@tanstack/react-table";
import * as Popover from "@radix-ui/react-popover";
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Funnel,
  Search,
  X,
} from "lucide-react";

const collate = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const blank = (v) => v == null || v === "";
const label = (v) => (blank(v) ? "(Blank)" : String(v));
const compare = (a, b) =>
  blank(a) || blank(b)
    ? Number(blank(a)) - Number(blank(b))
    : typeof a === "number" && typeof b === "number"
      ? a - b
      : collate.compare(String(a), String(b));
const clock = (value) =>
  typeof value === "string" && /^\d{2}:\d{2}$/.test(value)
    ? value + ":00"
    : value;
function matches(value, filter) {
  if (filter instanceof Set) return filter.has(value);
  const [lo, hi] = filter.map(clock);
  value = clock(value);
  return !blank(value) && (!lo || value >= lo) && (!hi || value <= hi);
}

// The projection retains the original objects. Writes and exports always use source IDs.
export function useGrid(
  data,
  definitions,
  { resetPage, scope = "", currentDate } = {},
) {
  const [view, set] = useState({});
  const key = JSON.stringify([scope, definitions.map((d) => d[0])]);
  const { sorting = [], columnFilters = [] } = view.key === key ? view : {};
  React.useEffect(() => {
    set((v) => (v.key && v.key !== key ? {} : v));
  }, [key]);
  const columns = definitions.map(
    ([title, get, type, heading, sortValue], i) => ({
      id: String(i),
      header: title,
      accessorFn: get,
      meta: { type, heading },
      sortingFn: (a, b, id) =>
        sortValue
          ? compare(sortValue(a.original), sortValue(b.original))
          : compare(a.getValue(id), b.getValue(id)),
      filterFn: (row, id, value) => matches(row.getValue(id), value),
      sortUndefined: false,
    }),
  );
  const table = useReactTable({
    data,
    columns,
    state: { sorting, columnFilters },
    autoResetAll: false,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });
  const rows = table.getRowModel().rows.map((r) => r.original);
  function change(patch) {
    set({ key, sorting, columnFilters, ...patch });
    resetPage?.(0);
  }
  function setFilter(id, value) {
    const rest = columnFilters.filter((f) => f.id !== id);
    change({ columnFilters: value ? [...rest, { id, value }] : rest });
  }
  const controls = table.getAllLeafColumns().map((c) => {
    const id = c.id,
      title = c.columnDef.header;
    const sort = c.getIsSorted(),
      Icon =
        sort === "asc" ? ArrowUp : sort === "desc" ? ArrowDown : ArrowUpDown;
    const buttons = !c.accessorFn ? (
      title
    ) : (
      <div className="column-buttons">
        <button
          type="button"
          className="column-sort"
          data-active={!!sort}
          aria-label={
            "Sort " + title + (currentDate === title ? ", today" : "")
          }
          title={
            sort === "asc"
              ? "Sort descending"
              : sort
                ? "Reset order"
                : "Sort ascending"
          }
          onClick={() =>
            change({
              sorting: sort === "desc" ? [] : [{ id, desc: sort === "asc" }],
            })
          }
        >
          <span>{c.columnDef.meta.heading || title}</span>
          <Icon />
        </button>
        <ColumnMenu column={c} table={table} setFilter={setFilter} />
      </div>
    );
    return { id, title, sort, buttons };
  });
  const header = (
    <thead>
      <tr>
        {controls.map((c) => (
          <th
            scope="col"
            aria-current={currentDate === c.title ? "date" : undefined}
            key={JSON.stringify([c.title, c.id])}
            aria-sort={
              c.sort === "asc" ? "ascending" : c.sort ? "descending" : undefined
            }
          >
            {c.buttons}
          </th>
        ))}
      </tr>
    </thead>
  );
  const toolbar = (
    <div className="column-toolbar">
      {controls.map((c) => (
        <React.Fragment key={JSON.stringify([c.title, c.id])}>
          {c.buttons}
        </React.Fragment>
      ))}
    </div>
  );
  const chips = !!columnFilters.length && (
    <div className="column-chips">
      {columnFilters.map(({ id, value }) => {
        const name = controls[id].title;
        const summary =
          value instanceof Set
            ? value.size === 1
              ? label([...value][0])
              : value.size + " selected"
            : [value[0] || "Any", value[1] || "Any"].join(" – ");
        return (
          <button
            type="button"
            key={id}
            onClick={() => setFilter(id, null)}
            aria-label={"Remove " + name + " filter"}
            title={name + " · " + summary}
          >
            <Funnel />
            <span>
              {name} · {summary}
            </span>
            <X />
          </button>
        );
      })}
      <button
        type="button"
        className="plain link"
        onClick={() => change({ columnFilters: [] })}
      >
        Clear filters
      </button>
      <span aria-live="polite">
        {rows.length
          ? rows.length + " of " + data.length + " shown"
          : "No matching rows"}
      </span>
    </div>
  );
  return {
    rows,
    header,
    toolbar,
    chips,
    active: !!columnFilters.length,
    clear: () => change({ columnFilters: [] }),
  };
}

function ColumnMenu({ column, table, setFilter }) {
  const [open, show] = useState(false);
  const title = column.columnDef.header;
  return (
    <Popover.Root open={open} onOpenChange={show} modal>
      <Popover.Trigger asChild>
        <button
          type="button"
          className="column-filter"
          aria-label={"Filter " + title}
          title={"Filter " + title}
          data-active={column.getIsFiltered()}
        >
          <Funnel />
        </button>
      </Popover.Trigger>
      {open && (
        <Popover.Portal>
          <Popover.Content
            align="end"
            sideOffset={7}
            collisionPadding={10}
            className="column-menu"
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              e.currentTarget
                .querySelector("input")
                ?.focus({ preventScroll: true });
            }}
            aria-label={"Filter " + title}
          >
            <div className="line">
              <strong>{title}</strong>
              <Popover.Close asChild>
                <button type="button" aria-label="Close filter">
                  <X />
                </button>
              </Popover.Close>
            </div>
            <FilterBody
              column={column}
              table={table}
              apply={(value) => {
                setFilter(column.id, value);
                show(false);
              }}
            />
          </Popover.Content>
        </Popover.Portal>
      )}
    </Popover.Root>
  );
}
function FilterBody({ column, table, apply }) {
  const { type } = column.columnDef.meta;
  const old = column.getFilterValue();
  const [range, setRange] = useState(Array.isArray(old) ? old : ["", ""]);
  const [query, search] = useState("");
  const [limit, showMore] = useState(150);
  const [selection, select] = useState(old instanceof Set ? old : null);
  const numeric = type === "number" || type === "minutes";
  const invalid =
    range.every(Boolean) &&
    (numeric ? +range[0] > +range[1] : clock(range[0]) > clock(range[1]));
  const counts = new Map();
  for (const row of table.getCoreRowModel().rows) {
    const value = row.getValue(column.id);
    const allowed = table
      .getState()
      .columnFilters.every(
        (f) => f.id === column.id || matches(row.getValue(f.id), f.value),
      );
    counts.set(value, (counts.get(value) || 0) + Number(allowed));
  }
  const options = [...counts.keys()].sort(compare);
  const visible = options.filter((v) =>
    label(v).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const chosen = selection || new Set(options);
  const checked = visible.filter((v) => chosen.has(v)).length;
  const useRange = range.some(Boolean);
  function toggle(values, yes) {
    const next = new Set(chosen);
    for (const value of values) yes ? next.add(value) : next.delete(value);
    select(next);
    setRange(["", ""]);
  }
  function submit(e) {
    e.preventDefault();
    e.stopPropagation();
    if (invalid) return;
    apply(
      useRange
        ? range
        : selection && options.some((v) => !chosen.has(v))
          ? selection
          : null,
    );
  }
  return (
    <form onSubmit={submit} onChange={(e) => e.stopPropagation()}>
      {type && (
        <>
          <div className="column-range">
            {range.map((v, i) => {
              const update = (value) => {
                const next = range.slice();
                next[i] = value;
                setRange(next);
                select(null);
              };
              const label = numeric
                ? (i ? "Maximum" : "Minimum") +
                  (type === "minutes" ? " (min)" : "")
                : i
                  ? "Through"
                  : "From";
              return type === "date" ? (
                <DateField key={i} label={label} value={v} onChange={update} />
              ) : (
                <label key={i}>
                  {label}
                  <input
                    type={numeric ? "number" : type}
                    step={type === "time" ? 1 : "any"}
                    value={v}
                    onChange={(e) => update(e.target.value)}
                  />
                </label>
              );
            })}
          </div>
          {invalid && <small role="alert">Start with the lower value.</small>}
        </>
      )}
      {!useRange && (
        <>
          <label className="column-search">
            <Search />
            <input
              type="search"
              placeholder="Search values"
              aria-label="Search values"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                showMore(150);
              }}
            />
          </label>
          <label>
            <input
              type="checkbox"
              ref={(el) => {
                if (el)
                  el.indeterminate = checked > 0 && checked < visible.length;
              }}
              checked={!!checked && checked === visible.length}
              disabled={!visible.length}
              onChange={(e) => toggle(visible, e.target.checked)}
            />
            {query ? "Select matches" : "Select all"}
          </label>
          <div className="column-options">
            {visible.slice(0, limit).map((v) => (
              <label key={typeof v + ":" + v}>
                <input
                  type="checkbox"
                  checked={chosen.has(v)}
                  onChange={(e) => toggle([v], e.target.checked)}
                />
                <span>
                  {label(v)}
                  {type === "minutes" && !blank(v) ? " min" : ""}
                </span>
                <small aria-hidden>{counts.get(v)}</small>
              </label>
            ))}
            {visible.length > limit && (
              <button
                type="button"
                className="plain link"
                onClick={() => showMore((n) => n + 150)}
              >
                Show more ({visible.length - limit} remaining)
              </button>
            )}
            {!visible.length && <p>No matching values</p>}
          </div>
        </>
      )}
      <div className="line">
        <button
          type="button"
          className="plain link"
          onClick={() => apply(null)}
        >
          Clear filter
        </button>
        <button
          type="submit"
          className="primary"
          disabled={invalid || (!useRange && !chosen.size)}
        >
          Apply
        </button>
      </div>
    </form>
  );
}
