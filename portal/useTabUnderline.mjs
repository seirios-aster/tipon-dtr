import { useLayoutEffect, useRef } from "react";

// Measure the actual labels so the underline also fits narrow layouts and font changes.
export function useTabUnderline(value) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const list = ref.current;
    const active = list.querySelector(
      '[aria-selected="true"], [aria-pressed="true"]',
    );
    if (!active) return;
    const place = () => {
      list.style.setProperty("--tab-left", active.offsetLeft + "px");
      list.style.setProperty("--tab-width", active.offsetWidth + "px");
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(list);
    for (const tab of list.children) observer.observe(tab);
    return () => observer.disconnect();
  }, [value]);
  return ref;
}
