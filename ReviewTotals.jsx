import React from "react";

export function ReviewTotals({ items }) {
  return (
    <dl className="grid grid-cols-2 min-[651px]:grid-cols-4 gap-y-3 rounded-xl bg-linear-to-br from-[#0c2e63] to-[#0b51a9] py-5 my-5 text-white">
      {items.map(([label, value]) => (
        <div
          key={label}
          className="px-3 min-[651px]:px-6 border-0 border-l border-solid border-white/20 first:border-0 last:text-amber-200"
        >
          <dt className="text-[12px] font-medium tracking-wide text-blue-100">
            {label}
          </dt>
          <dd className="m-0 text-[20px] min-[651px]:text-[24px] font-bold tracking-tight">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
