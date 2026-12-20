/**
 * Page functions for the accessibility matrix. Each is self-contained because
 * Playwright serialises it: no imports, no closure variables.
 */

export interface ControlInfo {
  index: number;
  tag: string;
  label: string;
  name: string;
  isText: boolean;
}

/**
 * Tags every visible, focusable control inside `root` with
 * data-bench-ctl and returns what it found, with a computed accessible name
 * (aria-labelledby, aria-label, label[for], wrapping label, text, title, alt).
 */
export const tagControls = (root: string): ControlInfo[] => {
  const scope = document.querySelector(root);
  if (!scope) throw new Error(`No element matches ${root}`);
  const candidates = scope.querySelectorAll<HTMLElement>(
    'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable="true"], [role="button"], [role="link"]',
  );
  const out: ControlInfo[] = [];
  const nameOf = (el: HTMLElement): string => {
    const labelledby = el.getAttribute("aria-labelledby");
    if (labelledby) {
      const text = labelledby
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" ")
        .trim();
      if (text) return text;
    }
    const aria = el.getAttribute("aria-label")?.trim();
    if (aria) return aria;
    if (el.id) {
      const forLabel = document.querySelector(`label[for="${el.id}"]`);
      if (forLabel?.textContent?.trim()) return forLabel.textContent.trim();
    }
    const wrapping = el.closest("label");
    if (wrapping?.textContent?.trim()) return wrapping.textContent.trim();
    const isField =
      el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
    if (!isField && el.textContent?.trim()) return el.textContent.trim();
    const title = el.getAttribute("title")?.trim();
    if (title) return title;
    const alt = el.querySelector("img[alt]")?.getAttribute("alt")?.trim();
    return alt ?? "";
  };
  candidates.forEach((el) => {
    const disabled =
      (el as HTMLButtonElement).disabled === true ||
      el.getAttribute("aria-disabled") === "true";
    const hidden =
      el.closest('[aria-hidden="true"], [inert]') !== null ||
      el.getClientRects().length === 0 ||
      getComputedStyle(el).visibility === "hidden";
    if (disabled || hidden || el.tabIndex < 0) return;
    const index = out.length;
    el.setAttribute("data-bench-ctl", String(index));
    const isText =
      el instanceof HTMLTextAreaElement ||
      (el instanceof HTMLInputElement &&
        ["text", "search", "email", "url", ""].includes(el.type)) ||
      el.isContentEditable;
    out.push({
      index,
      tag: el.tagName.toLowerCase(),
      label: (el.getAttribute("aria-label") ?? el.textContent ?? "")
        .trim()
        .slice(0, 40),
      name: nameOf(el),
      isText,
    });
  });
  return out;
};

export interface FocusStyle {
  outline: string;
  boxShadow: string;
  borderColor: string;
  background: string;
  textDecoration: string;
  caretColor: string;
  focusVisible: boolean;
}

/** The look of control `index`, for comparing focused with unfocused. */
export const focusStyleOf = (index: number): FocusStyle | null => {
  const el = document.querySelector<HTMLElement>(`[data-bench-ctl="${index}"]`);
  if (!el) return null;
  const s = getComputedStyle(el);
  return {
    outline:
      s.outlineStyle === "none" || parseFloat(s.outlineWidth) === 0
        ? "none"
        : `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`,
    boxShadow: s.boxShadow,
    borderColor: `${s.borderTopColor} ${s.borderBottomColor} ${s.borderLeftColor} ${s.borderRightColor}`,
    background: s.backgroundColor,
    textDecoration: s.textDecorationLine,
    caretColor: s.caretColor,
    focusVisible: el.matches(":focus-visible"),
  };
};

/** Which tagged control holds focus, or -1. */
export const focusedControl = (): number => {
  const active = document.activeElement;
  const tag = active?.getAttribute("data-bench-ctl");
  return tag === null || tag === undefined ? -1 : Number(tag);
};

export interface ContrastFailure {
  text: string;
  ratio: number;
  required: number;
  color: string;
  background: string;
}

export interface ContrastResult {
  checked: number;
  skipped: number;
  failures: ContrastFailure[];
}

/**
 * WCAG 2.1 contrast of every visible text run inside `root`: own text nodes,
 * and the value of text fields. Colours are resolved through a canvas, so any
 * CSS colour syntax works; backgrounds are composited up the ancestor chain.
 * Text over a background image cannot be judged and is counted as skipped.
 */
export const textContrast = (root: string): ContrastResult => {
  const scope = document.querySelector(root);
  if (!scope) throw new Error(`No element matches ${root}`);
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("No 2D canvas");
  const rgba = (css: string): [number, number, number, number] => {
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "#000";
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, (d[3] ?? 0) / 255];
  };
  const over = (
    top: [number, number, number, number],
    under: [number, number, number],
  ): [number, number, number] => [
    top[0] * top[3] + under[0] * (1 - top[3]),
    top[1] * top[3] + under[1] * (1 - top[3]),
    top[2] * top[3] + under[2] * (1 - top[3]),
  ];
  const luminance = ([r, g, b]: [number, number, number]): number => {
    const ch = (v: number) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
  };
  /** Background behind `el`, or null when an image is in the way. */
  const backgroundOf = (el: Element): [number, number, number] | null => {
    const layers: [number, number, number, number][] = [];
    for (let at: Element | null = el; at; at = at.parentElement) {
      const s = getComputedStyle(at);
      if (s.backgroundImage !== "none") return null;
      const c = rgba(s.backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] >= 1) break;
    }
    let base: [number, number, number] = [255, 255, 255];
    for (const layer of layers.reverse()) base = over(layer, base);
    return base;
  };
  const visible = (el: Element): boolean => {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 1 || rect.height <= 1) return false;
    for (let at: Element | null = el; at; at = at.parentElement) {
      const s = getComputedStyle(at);
      if (s.visibility === "hidden" || s.display === "none") return false;
      if (parseFloat(s.opacity) === 0) return false;
      if (s.clip === "rect(0px, 0px, 0px, 0px)") return false;
    }
    return true;
  };
  const opacityOf = (el: Element): number => {
    let o = 1;
    for (let at: Element | null = el; at; at = at.parentElement) {
      o *= parseFloat(getComputedStyle(at).opacity);
    }
    return o;
  };
  const elements = new Set<Element>();
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.textContent?.trim() && n.parentElement) {
      elements.add(n.parentElement);
    }
  }
  scope
    .querySelectorAll<HTMLTextAreaElement | HTMLInputElement>("textarea, input")
    .forEach((f) => {
      if (f.value.trim()) elements.add(f);
    });
  const result: ContrastResult = { checked: 0, skipped: 0, failures: [] };
  for (const el of elements) {
    if (!visible(el)) continue;
    const bg = backgroundOf(el);
    if (!bg) {
      result.skipped += 1;
      continue;
    }
    const s = getComputedStyle(el);
    const fg = rgba(s.color);
    const fgOnBg = over([fg[0], fg[1], fg[2], fg[3] * opacityOf(el)], bg);
    const l1 = luminance(fgOnBg);
    const l2 = luminance(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const size = parseFloat(s.fontSize);
    const bold = parseInt(s.fontWeight, 10) >= 700;
    const large = size >= 24 || (bold && size >= 18.66);
    const required = large ? 3 : 4.5;
    result.checked += 1;
    if (ratio + 1e-9 < required) {
      const text =
        el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement
          ? el.value
          : (el.textContent ?? "");
      result.failures.push({
        text: text.trim().slice(0, 40),
        ratio: Math.round(ratio * 100) / 100,
        required,
        color: s.color,
        background: `rgb(${bg.map((v) => Math.round(v)).join(", ")})`,
      });
    }
  }
  return result;
};

export interface ReflowResult {
  viewport: number;
  scrollWidth: number;
  offenders: string[];
}

/** Horizontal overflow of the page, and the widest elements causing it. */
export const horizontalOverflow = (): ReflowResult => {
  const viewport = document.documentElement.clientWidth;
  const scrollWidth = Math.max(
    document.documentElement.scrollWidth,
    document.body.scrollWidth,
  );
  const offenders: string[] = [];
  if (scrollWidth > viewport + 1) {
    const all = [...document.body.querySelectorAll<HTMLElement>("*")]
      .map((el) => ({ el, right: el.getBoundingClientRect().right }))
      .filter((x) => x.right > viewport + 1)
      .sort((a, b) => b.right - a.right)
      .slice(0, 3);
    for (const { el, right } of all) {
      const cls =
        el.className && typeof el.className === "string"
          ? `.${el.className.trim().split(/\s+/).join(".")}`
          : "";
      offenders.push(
        `${el.tagName.toLowerCase()}${cls} to ${Math.round(right)} px`,
      );
    }
  }
  return { viewport, scrollWidth, offenders };
};

/**
 * Starts recording every animation and transition that moves something
 * (transform, position, size, margins), so reduced motion can be checked
 * across a whole interaction.
 */
export const recordMotion = (): void => {
  const seen = new Set<string>();
  const motion =
    /^(transform|translate|scale|rotate|left|right|top|bottom|inset|margin.*|width|height|max-height|max-width|offset.*)$/;
  const w = window as unknown as { __benchMotion: string[] };
  w.__benchMotion = [];
  const describe = (a: Animation): string | null => {
    const effect = a.effect;
    if (!(effect instanceof KeyframeEffect)) return null;
    const timing = effect.getComputedTiming();
    if (typeof timing.duration !== "number" || timing.duration <= 1) {
      return null;
    }
    const props = new Set<string>();
    if ("transitionProperty" in a) {
      props.add(String((a as CSSTransition).transitionProperty));
    }
    for (const frame of effect.getKeyframes()) {
      for (const key of Object.keys(frame)) props.add(key);
    }
    const moving = [...props]
      .map((p) => p.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`))
      .filter((p) => motion.test(p));
    if (moving.length === 0) return null;
    const target = effect.target;
    const where =
      target instanceof HTMLElement
        ? `${target.tagName.toLowerCase()}${target.className ? `.${String(target.className).trim().split(/\s+/)[0]}` : ""}`
        : "unknown";
    return `${where} ${moving.join("/")} ${Math.round(timing.duration)} ms`;
  };
  const tick = () => {
    for (const a of document.getAnimations()) {
      const d = describe(a);
      if (d && !seen.has(d)) {
        seen.add(d);
        w.__benchMotion.push(d);
      }
    }
    requestAnimationFrame(tick);
  };
  tick();
};

export const recordedMotion = (): string[] =>
  (window as unknown as { __benchMotion?: string[] }).__benchMotion ?? [];

/** Scroll containers that animate scrolling under reduced motion. */
export const smoothScrollers = (): string[] =>
  [document.documentElement, ...document.querySelectorAll<HTMLElement>("*")]
    .filter((el) => getComputedStyle(el).scrollBehavior === "smooth")
    .map((el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}`)
    .slice(0, 5);
