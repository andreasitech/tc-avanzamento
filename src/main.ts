import "./style.css";
import {
  Chart, BarController, BarElement, LineController, LineElement, PointElement,
  CategoryScale, LinearScale, Tooltip, Legend, Filler,
} from "chart.js";
import { analyse, iso, workday, type Analysis } from "./analysis";
import { connectTrimble, isEmbedded, type Source } from "./data";
import { demoSource } from "./demo";
import { renderGantt } from "./gantt";
import type { Plan, Report } from "./types";

Chart.register(BarController, BarElement, LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip, Legend, Filler);

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const nf = (v: number, d = 1) => v.toLocaleString("it-IT", { maximumFractionDigits: d });
const fmtD = (d: Date) => d.toLocaleDateString("it-IT", { day: "2-digit", month: "short", year: "numeric" });
const pct = (v: number) => `${Math.round(v * 100)}%`;
function setStatus(msg: string, error = false) {
  $("status").textContent = `${msg}  ·  versione ${__BUILD__}`;
  $("status").classList.toggle("error", error);
}

let source: Source | null = null;
let plan: Plan | null = null;
let reports: Report[] = [];
let an: Analysis | null = null;
const charts: Chart[] = [];

// ---------- disegno ----------
function render() {
  if (!plan) return;
  an = analyse(plan, reports, iso(new Date()));
  const a = an;
  const late = a.acts.filter((p) => p.delay > 0 && p.state !== "completata" || p.late);
  const missing = a.calendar.filter((c) => c.status === "mancante").length;
  const hours = a.crews.reduce((s, c) => s + c.hours, 0);
  const lost = a.lost.reduce((s, l) => s + l.hours, 0);
  const gap = a.actualPct - a.plannedPct;

  $("kpis").innerHTML = [
    ["Avanzamento", pct(a.actualPct), `previsto oggi ${pct(a.plannedPct)} · ${gap >= 0 ? "in linea" : `${Math.round(-gap * 100)} punti indietro`}`, gap < -0.02 ? "bad" : "good"],
    ["Fine lavori prevista", fmtD(a.forecastEnd), a.forecastDelay > 0 ? `+${a.forecastDelay} gg lav. sul piano (${fmtD(a.plannedEnd)})` : a.forecastDelay < 0 ? `${a.forecastDelay} gg lav. sul piano` : `come da piano`, a.forecastDelay > 0 ? "bad" : "good"],
    ["Attività in ritardo", String(late.length), `su ${a.acts.length} · ${a.acts.filter((p) => p.state === "completata").length} completate`, late.length ? "bad" : "good"],
    ["Rapportini", String(reports.length), missing ? `${missing} giorni lavorativi senza rapportino` : "nessun giorno mancante", missing ? "warn" : ""],
    ["Ore lavorate", nf(hours, 0), `${nf(lost, 0)} ore perse · ${a.nonWorkable} giorni non lavorabili`, ""],
  ].map(([l, v, s, k]) => `<div class="kpi ${k}"><span class="label">${l}</span><span class="value">${v}</span><span class="sub">${s}</span></div>`).join("");

  // Gantt
  $("gantt").replaceChildren(renderGantt(a, () => {}));

  // grafici
  charts.splice(0).forEach((c) => c.destroy());
  const step = Math.max(1, Math.ceil(a.curve.length / 60));
  const cur = a.curve.filter((_, i) => i % step === 0 || i === a.curve.length - 1);
  charts.push(new Chart($<HTMLCanvasElement>("chart-curve"), {
    type: "line",
    data: {
      labels: cur.map((c) => new Date(`${c.date}T12:00:00`).toLocaleDateString("it-IT", { day: "2-digit", month: "short" })),
      datasets: [
        { label: "Previsto", data: cur.map((c) => Math.round(c.planned * 1000) / 10), borderColor: "#9aa5b1", borderDash: [5, 4], pointRadius: 0, tension: 0.2 },
        { label: "Reale", data: cur.map((c) => (c.actual == null ? null : Math.round(c.actual * 1000) / 10)), borderColor: "#0063a3", backgroundColor: "rgba(0,99,163,.10)", fill: true, pointRadius: 0, tension: 0.2, spanGaps: true },
      ],
    },
    options: {
      maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
      plugins: { tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.raw}%` } } },
      scales: { y: { min: 0, max: 100, ticks: { callback: (v) => `${v}%` } } },
    },
  }));

  const people = a.dailyPeople.slice(-40);
  charts.push(new Chart($<HTMLCanvasElement>("chart-people"), {
    type: "bar",
    data: { labels: people.map((p) => new Date(`${p.date}T12:00:00`).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit" })), datasets: [{ label: "Persone", data: people.map((p) => p.people), backgroundColor: "#0063a3", borderRadius: 2 }] },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } },
  }));

  charts.push(new Chart($<HTMLCanvasElement>("chart-lost"), {
    type: "bar",
    data: { labels: a.lost.map((l) => l.cause), datasets: [{ label: "Ore", data: a.lost.map((l) => l.hours), backgroundColor: "#c25b00", borderRadius: 2 }] },
    options: { indexAxis: "y", maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true } } },
  }));
  $("lost-note").textContent = a.lost.length ? `${nf(lost, 0)} ore perse in totale, circa ${nf(lost / 8, 1)} giornate.` : "Nessun problema registrato.";

  // tabelle
  const lateRows = [...a.acts].filter((p) => p.delay > 0 || p.late).sort((x, y) => y.delay - x.delay);
  $("late").querySelector("tbody")!.innerHTML = lateRows.map((p) =>
    `<tr><td>${p.a.critical ? "<strong>" : ""}${esc(p.a.label)}${p.a.critical ? "</strong>" : ""}</td><td>${p.state}</td>` +
    `<td class="num">${nf(p.done)} / ${nf(p.a.qty)} ${esc(p.a.unit)} (${pct(p.pct)})</td>` +
    `<td>${new Date(p.a.end).toLocaleDateString("it-IT")}</td><td>${workday(a.start, p.ff - 1).toLocaleDateString("it-IT")}</td>` +
    `<td class="num bad">${p.delay > 0 ? `+${p.delay} gg` : "da avviare"}</td></tr>`).join("")
    || `<tr><td colspan="6" class="muted">Nessuna attività in ritardo.</td></tr>`;

  $("prod").querySelector("tbody")!.innerHTML = a.productivity.filter((p) => p.samples > 0).map((p) => {
    const d = p.actual != null && p.planned ? (p.actual - p.planned) / p.planned : null;
    return `<tr><td>${esc(p.label)}</td><td class="num">${nf(p.planned)} ${esc(p.unit)}</td><td class="num">${p.actual != null ? `${nf(p.actual)} ${esc(p.unit)}` : "–"}</td>` +
      `<td class="num ${d != null && d < -0.05 ? "bad" : d != null && d > 0.05 ? "good" : ""}">${d != null ? `${d > 0 ? "+" : ""}${Math.round(d * 100)}%` : ""}</td></tr>`;
  }).join("") || `<tr><td colspan="4" class="muted">Servono rapportini con quantità.</td></tr>`;

  $("crews").querySelector("tbody")!.innerHTML = a.crews.map((c) =>
    `<tr><td>${esc(c.company)}</td><td class="num">${c.days}</td><td class="num">${nf(c.personDays, 0)}</td><td class="num">${nf(c.hours, 0)}</td></tr>`).join("")
    || `<tr><td colspan="4" class="muted">Nessuna presenza registrata.</td></tr>`;

  // calendario a settimane
  const cal = a.calendar.slice(-12 * 7);
  const first = cal[0] ? new Date(`${cal[0].date}T12:00:00`) : new Date();
  const pad = (first.getDay() + 6) % 7;
  $("calendar").innerHTML = ["L", "M", "M", "G", "V", "S", "D"].map((d) => `<b>${d}</b>`).join("") +
    Array.from({ length: pad }, () => "<span></span>").join("") +
    cal.map((c) => `<span class="cal-${c.status}" title="${new Date(`${c.date}T12:00:00`).toLocaleDateString("it-IT")}: ${c.status}">${Number(c.date.slice(8))}</span>`).join("");

  $("outside-card").hidden = !a.outside.length;
  $("outside").querySelector("tbody")!.innerHTML = a.outside.map((o) =>
    `<tr><td>${new Date(`${o.date}T12:00:00`).toLocaleDateString("it-IT")}</td><td>${esc(o.label)}</td><td class="num">${o.qty != null ? `${nf(o.qty)} ${esc(o.unit)}` : ""}</td></tr>`).join("");
}

// ---------- caricamento ----------
async function load() {
  if (!source) return;
  try {
    const r = await source.load(setStatus);
    reports = r.reports;
    plan = r.plan;
    $("plan-select").innerHTML = r.plans.map((n) => `<option>${esc(n)}</option>`).join("") || "<option>nessuno</option>";
    if (!plan) {
      setStatus("Nessun cronoprogramma salvato nel progetto: salvane una versione con l'estensione Cronoprogramma dal modello.", true);
      return;
    }
    render();
    setStatus(`${reports.length} rapportini confrontati con «${plan.name}» · aggiornato alle ${new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}${source.projectName.includes("esempio") ? " · modalità demo" : ""}`);
  } catch (e) {
    console.error(e);
    setStatus(`Errore: ${(e as Error).message}`, true);
  }
}

async function exportXlsx() {
  if (!plan || !an || !source) return;
  setStatus("Preparazione del file Excel…");
  try {
    const { journalXlsx } = await import("./xlsx");
    const blob = await journalXlsx(source.projectName, plan, reports, an);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `Giornale di cantiere ${iso(new Date())}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    setStatus("File Excel pronto: giornale, lavorazioni, maestranze e avanzamento.");
  } catch (e) {
    console.error(e);
    setStatus(`Esportazione non riuscita: ${(e as Error).message}`, true);
  }
}

async function checkForUpdate() {
  try {
    const res = await fetch(`version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return;
    const { build } = (await res.json()) as { build?: string };
    if (!build || build === __BUILD_ID__) return;
    $("update-bar").hidden = false;
    $("update-now").onclick = () => { const u = new URL(location.href); u.searchParams.set("v", build); location.replace(u.toString()); };
  } catch { /* nessun avviso */ }
}

async function start() {
  $("refresh").onclick = () => load();
  $("export").onclick = () => exportXlsx();
  $<HTMLSelectElement>("plan-select").onchange = async (e) => {
    if (!source) return;
    const p = await source.loadPlan((e.target as HTMLSelectElement).value).catch(() => null);
    if (p) { plan = p; render(); setStatus(`${reports.length} rapportini confrontati con «${p.name}»`); }
  };
  checkForUpdate();
  setInterval(checkForUpdate, 5 * 60 * 1000);
  try {
    source = isEmbedded() ? await connectTrimble() : demoSource();
  } catch (e) {
    setStatus(`Errore di connessione: ${(e as Error).message}`, true);
    return;
  }
  $("project-name").textContent = `Avanzamento lavori – ${source.projectName}`;
  await load();
}

start();
