// =====================================================================
// The V4 (bKash) retint's rule for pink, as the designer shipped it.
//
// Pink is now the brand (#E2136E): filled buttons, the logo, badges. Every
// other pink the app already used — the "Exceptional" chip, pink tones in
// the campaign and report tables, pink text and borders — would read as a
// second, competing brand colour, so the design turns them neutral:
//   pink text            -> #27272A (dark) / #3F3F46
//   a light pink fill    -> #EEF4FB (the light-blue tertiary)
//   a pink border        -> #C9DAEE, unless the element is a pink button
// It works on what is rendered (inline styles), because many of these
// colours are computed or come from tone tables rather than literals.
//
// TODO: fold this into the tone tables and remove it; it is the design's
// own mechanism, kept so the app matches AML V4 exactly.
// =====================================================================

function hsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, s, l];
}

function pinkish(str: string | null | undefined): [number, number, number] | null {
  const m = str?.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!m) return null;
  const h = hsl(+m[1], +m[2], +m[3]);
  return h[0] >= 315 && h[0] <= 350 && h[1] > 0.3 ? h : null;
}

function fix(el: HTMLElement) {
  const st = el.style;
  if (!st) return;
  if ((pinkish(st.borderColor) || pinkish(st.border)) && !(el.tagName === "BUTTON" && pinkish(st.backgroundColor))) {
    st.setProperty("border-color", "#C9DAEE");
  }
  const bg = pinkish(st.backgroundColor);
  if (bg && bg[2] > 0.85) st.setProperty("background-color", "#EEF4FB");
  const c = st.color;
  if (!c) return;
  const m = c.match(/\d+(\.\d+)?/g);
  if (!m) return;
  const h = hsl(+m[0], +m[1], +m[2]);
  if (h[0] >= 315 && h[0] <= 350 && h[1] > 0.35 && h[2] < 0.85) st.setProperty("color", h[2] < 0.38 ? "#27272A" : "#3F3F46");
}

let installed = false;

/** Watch the page and retint pink inline styles as they appear. Browser only, once. */
export function installPinkRetint() {
  if (installed || typeof window === "undefined" || typeof MutationObserver === "undefined") return;
  installed = true;
  let queued = false;
  const scan = () => {
    queued = false;
    const els = document.body?.querySelectorAll<HTMLElement>("[style]");
    if (els) for (const el of els) fix(el);
  };
  const schedule = () => {
    if (!queued) { queued = true; requestAnimationFrame(scan); }
  };
  new MutationObserver(schedule).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["style"] });
  schedule();
}
