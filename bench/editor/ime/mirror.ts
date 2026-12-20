/**
 * Page functions that find where a textarea wraps. A textarea exposes no
 * geometry for its characters, so its text is copied into an off-screen
 * element with the same font, width and wrapping rules, and measured there.
 * Each function is self-contained because Playwright serialises it.
 */

/** Top of each character at `indices`, in px, measured in a mirror element. */
export const charTops = (args: {
  selector: string;
  indices: number[];
}): number[] => {
  const field = document.querySelector<HTMLTextAreaElement>(args.selector);
  if (!field) throw new Error(`No field matches ${args.selector}`);
  const style = getComputedStyle(field);
  const mirror = document.createElement("div");
  for (const name of [
    "font-family",
    "font-size",
    "font-weight",
    "font-style",
    "font-feature-settings",
    "font-kerning",
    "font-variant-ligatures",
    "letter-spacing",
    "word-spacing",
    "line-height",
    "text-transform",
    "text-indent",
    "padding-left",
    "padding-right",
    "border-left-width",
    "border-right-width",
    "border-left-style",
    "border-right-style",
    "box-sizing",
    "white-space",
    "overflow-wrap",
    "word-break",
    "tab-size",
  ]) {
    mirror.style.setProperty(name, style.getPropertyValue(name));
  }
  mirror.style.position = "absolute";
  mirror.style.visibility = "hidden";
  mirror.style.left = "-100000px";
  mirror.style.top = "0";
  mirror.style.width = `${field.getBoundingClientRect().width}px`;
  mirror.textContent = field.value;
  document.body.appendChild(mirror);
  try {
    const text = mirror.firstChild;
    if (!text) return args.indices.map(() => 0);
    const range = document.createRange();
    return args.indices.map((i) => {
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      return Math.round(range.getClientRects()[0]?.top ?? 0);
    });
  } finally {
    mirror.remove();
  }
};

/**
 * The first index in [from, to) that sits on a later visual line than `from`,
 * or null when the run never wraps.
 */
export const wrapPoint = (args: {
  selector: string;
  from: number;
  to: number;
}): number | null => {
  const field = document.querySelector<HTMLTextAreaElement>(args.selector);
  if (!field) throw new Error(`No field matches ${args.selector}`);
  const style = getComputedStyle(field);
  const mirror = document.createElement("div");
  for (const name of [
    "font-family",
    "font-size",
    "font-weight",
    "font-style",
    "font-feature-settings",
    "font-kerning",
    "font-variant-ligatures",
    "letter-spacing",
    "word-spacing",
    "line-height",
    "text-transform",
    "text-indent",
    "padding-left",
    "padding-right",
    "border-left-width",
    "border-right-width",
    "border-left-style",
    "border-right-style",
    "box-sizing",
    "white-space",
    "overflow-wrap",
    "word-break",
    "tab-size",
  ]) {
    mirror.style.setProperty(name, style.getPropertyValue(name));
  }
  mirror.style.position = "absolute";
  mirror.style.visibility = "hidden";
  mirror.style.left = "-100000px";
  mirror.style.top = "0";
  mirror.style.width = `${field.getBoundingClientRect().width}px`;
  mirror.textContent = field.value;
  document.body.appendChild(mirror);
  try {
    const text = mirror.firstChild;
    if (!text) return null;
    const range = document.createRange();
    const topAt = (i: number): number => {
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      return range.getClientRects()[0]?.top ?? 0;
    };
    const first = topAt(args.from);
    if (topAt(args.to - 1) <= first) return null;
    let lo = args.from;
    let hi = args.to - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (topAt(mid) > first) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  } finally {
    mirror.remove();
  }
};
