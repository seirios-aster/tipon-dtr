import React from "react";

const presets = [
  ["RD", "Rest day (RD)"],
  ["SH", "Special holiday (SH)"],
  ["RH", "Regular holiday (RH)"],
  ["LEAVE", "Leave"],
];

export function remarkPreset(value) {
  const code = value.trim().toUpperCase();
  if (!code) return "";
  return presets.some(([key]) => key === code) ? code : "custom";
}

export function RemarkField({
  preset,
  selectProps,
  customProps,
  allowClear = false,
  error,
}) {
  const errorId = React.useId();
  const label = React.useRef(null);
  React.useEffect(() => {
    // Radix listens on document capture. Let the browser dismiss its open
    // option list before Escape can dismiss the enclosing dialog.
    function dismissPicker(event) {
      if (
        event.key === "Escape" &&
        event.target instanceof HTMLOptionElement &&
        label.current?.contains(event.target)
      ) {
        event.stopPropagation();
      }
    }
    window.addEventListener("keydown", dismissPicker, true);
    return () => window.removeEventListener("keydown", dismissPicker, true);
  }, []);
  return (
    <>
      <label ref={label} className="grid min-w-0 gap-1">
        Remark
        <select className="w-full min-w-0" {...selectProps}>
          {allowClear && <option value="">No remark</option>}
          {presets.map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
          <option value="custom">Custom remark</option>
        </select>
      </label>
      {preset === "custom" && (
        <div className="grid min-w-0 gap-1">
          <label className="grid min-w-0 gap-1">
            Custom remark
            <input
              type="text"
              className="w-full min-w-0"
              placeholder="Enter a remark"
              required
              aria-invalid={!!error}
              aria-describedby={error ? errorId : undefined}
              {...customProps}
            />
          </label>
          {error && (
            <small id={errorId} role="alert">
              {error}
            </small>
          )}
        </div>
      )}
    </>
  );
}
