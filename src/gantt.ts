// Gantt previsto contro reale: per ogni attività la barra del piano (sottile, grigia)
// e sotto quella reale o prevista: verde se completata, blu fin dove è stata eseguita,
// tratteggiata per la parte che resta da fare secondo la previsione.
import { workday, type Analysis, type ActivityProgress } from "./analysis";

const ROW = 30, LABEL = 250, HEAD = 30, RIGHT = 70;
const C = { plan: "#c3ccd5", done: "#1d8a4e", doing: "#0063a3", future: "#0063a3", late: "#c25b00", today: "#f08c00", grid: "#e6ebef" };

export function renderGantt(an: Analysis, onRow: (p: ActivityProgress) => void): SVGSVGElement {
  const rows = [...an.acts].sort((a, b) => a.a.es - b.a.es || a.a.storeyIdx - b.a.storeyIdx);
  const days = Math.max(...rows.map((p) => Math.max(p.ff, p.a.ef)), an.todayIdx + 1);
  const px = Math.max(5, Math.min(22, 860 / days));
  const w = LABEL + days * px + RIGHT, h = HEAD + rows.length * ROW + 8;
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", String(w));
  svg.setAttribute("height", String(h));
  svg.setAttribute("class", "gantt");
  const el = (tag: string, a: Record<string, string | number>, text?: string, parent: Element = svg) => {
    const e = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v));
    if (text !== undefined) e.textContent = text;
    parent.appendChild(e);
    return e;
  };
  const X = (d: number) => LABEL + d * px;

  for (let d = 0; d <= days; d += 5) {
    el("line", { x1: X(d), x2: X(d), y1: HEAD - 6, y2: h, stroke: C.grid });
    if (d < days && (px * 5 >= 42 || d % 10 === 0))
      el("text", { x: X(d) + 3, y: HEAD - 12, class: "tick" }, workday(an.start, d).toLocaleDateString("it-IT", { day: "2-digit", month: "short" }));
  }

  rows.forEach((p, i) => {
    const y = HEAD + i * ROW;
    const g = el("g", { class: "row" });
    el("rect", { x: 0, y, width: w, height: ROW, class: "row-bg" }, undefined, g);
    const mark = p.state === "completata" ? "✓ " : p.state === "in corso" ? "● " : "";
    const label = p.a.label.length > 34 ? `${p.a.label.slice(0, 33)}…` : p.a.label;
    el("text", { x: 6, y: y + 19, class: `label ${p.state.replace(" ", "-")}` }, mark + label, g);
    // piano
    el("rect", { x: X(p.a.es), y: y + 5, width: Math.max(2, (p.a.ef - p.a.es) * px - 1), height: 6, rx: 2, fill: C.plan }, undefined, g);
    // reale / previsione
    const by = y + 14, bh = 11;
    if (p.state === "completata") {
      el("rect", { x: X(p.fs), y: by, width: Math.max(2, (p.ff - p.fs) * px - 1), height: bh, rx: 2, fill: C.done }, undefined, g);
    } else if (p.state === "in corso") {
      const doneTo = Math.min(p.ff, Math.max(p.fs + 1, an.todayIdx + 1));
      el("rect", { x: X(p.fs), y: by, width: Math.max(2, (doneTo - p.fs) * px - 1), height: bh, rx: 2, fill: C.doing }, undefined, g);
      if (p.ff > doneTo) el("rect", { x: X(doneTo), y: by + 0.5, width: Math.max(2, (p.ff - doneTo) * px - 1), height: bh - 1, rx: 2, fill: "none", stroke: C.future, "stroke-dasharray": "3 2" }, undefined, g);
      el("text", { x: X(p.fs) + 3, y: by + 9, class: "pct" }, `${Math.round(p.pct * 100)}%`, g);
    } else {
      el("rect", { x: X(p.fs), y: by + 0.5, width: Math.max(2, (p.ff - p.fs) * px - 1), height: bh - 1, rx: 2, fill: "none", stroke: p.late ? C.late : "#9aa5b1", "stroke-dasharray": "3 2" }, undefined, g);
    }
    if (p.delay !== 0 && p.state !== "completata" || (p.state === "completata" && p.delay !== 0)) {
      const txt = p.delay > 0 ? `+${p.delay} gg` : `${p.delay} gg`;
      el("text", { x: X(Math.max(p.ff, p.a.ef)) + 5, y: y + 20, class: p.delay > 0 ? "delay bad" : "delay good" }, txt, g);
    }
    const tip = el("title", {}, undefined, g);
    tip.textContent = `${p.a.label}\nPrevisto: ${p.a.qty.toLocaleString("it-IT", { maximumFractionDigits: 1 })} ${p.a.unit} · ${new Date(p.a.start).toLocaleDateString("it-IT")} → ${new Date(p.a.end).toLocaleDateString("it-IT")}\n` +
      `Eseguito: ${p.done.toLocaleString("it-IT", { maximumFractionDigits: 1 })} ${p.a.unit} (${Math.round(p.pct * 100)}%) · ${p.state}` +
      (p.rate ? `\nRitmo reale: ${p.rate.toLocaleString("it-IT", { maximumFractionDigits: 1 })} ${p.a.unit}/giorno` : "") +
      `\nFine ${p.state === "completata" ? "effettiva" : "prevista"}: ${workday(an.start, p.ff - 1).toLocaleDateString("it-IT")}${p.delay ? ` (${p.delay > 0 ? "+" : ""}${p.delay} gg lav.)` : ""}`;
    g.addEventListener("click", () => onRow(p));
  });

  const tx = X(an.todayIdx);
  el("line", { x1: tx, x2: tx, y1: HEAD - 8, y2: h, stroke: C.today, "stroke-width": 2 });
  el("text", { x: tx + 3, y: HEAD - 1, class: "today-label" }, "oggi");
  return svg;
}
