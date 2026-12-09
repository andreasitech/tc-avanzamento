// Esportazione Excel: giornale di cantiere (un giorno per riga), lavorazioni registrate,
// maestranze e situazione di avanzamento delle attività. Libreria caricata solo quando serve.
import { workday, type Analysis } from "./analysis";
import type { Plan, Report } from "./types";

const xd = (s: string) => { const d = new Date(`${s.slice(0, 10)}T12:00:00`); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); };
const xdd = (d: Date) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));

export async function journalXlsx(project: string, plan: Plan, reports: Report[], an: Analysis): Promise<Blob> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Avanzamento lavori";
  const head = (ws: import("exceljs").Worksheet) => {
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).alignment = { vertical: "middle", wrapText: true };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE9EEF3" } };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columnCount } };
  };
  const sorted = [...reports].sort((a, b) => a.date.localeCompare(b.date));

  // giornale
  const g = wb.addWorksheet("Giornale");
  g.columns = [
    { header: "Data", key: "date", width: 11, style: { numFmt: "dd/mm/yyyy" } },
    { header: "Stato", key: "status", width: 10 },
    { header: "Meteo", key: "weather", width: 14 },
    { header: "Lavorabile", key: "workable", width: 9 },
    { header: "Persone", key: "people", width: 8 },
    { header: "Ore uomo", key: "hours", width: 9 },
    { header: "Imprese", key: "crews", width: 30 },
    { header: "Lavorazioni eseguite", key: "works", width: 50 },
    { header: "Problemi", key: "issues", width: 32 },
    { header: "Ore perse", key: "lost", width: 8 },
    { header: "Note", key: "notes", width: 40 },
    { header: "Compilato da", key: "author", width: 16 },
    { header: "Approvato da", key: "approved", width: 16 },
  ];
  for (const r of sorted) {
    g.addRow({
      date: xd(r.date), status: r.status, weather: r.weather.condition, workable: r.weather.workable ? "sì" : "no",
      people: r.crews.reduce((s, c) => s + (c.people || 0), 0),
      hours: r.crews.reduce((s, c) => s + (c.people || 0) * (c.hours || 0), 0),
      crews: r.crews.filter((c) => c.company).map((c) => `${c.company} (${c.people})`).join(", "),
      works: r.works.map((w) => `${w.label}: ${w.qty != null ? `${w.qty} ${w.unit}` : w.percent != null ? `${w.percent}%` : "-"}`).join("; "),
      issues: r.issues.map((i) => `${i.cause}${i.note ? ` – ${i.note}` : ""}`).join("; "),
      lost: r.issues.reduce((s, i) => s + (i.hoursLost || 0), 0),
      notes: r.notes, author: r.author, approved: r.approvedBy ?? "",
    }).alignment = { vertical: "top", wrapText: true };
  }
  head(g);

  // lavorazioni, una riga per registrazione
  const l = wb.addWorksheet("Lavorazioni");
  l.columns = [
    { header: "Data", key: "date", width: 11, style: { numFmt: "dd/mm/yyyy" } },
    { header: "Lavorazione", key: "label", width: 40 },
    { header: "Quantità", key: "qty", width: 10, style: { numFmt: "#,##0.0" } },
    { header: "Unità", key: "unit", width: 7 },
    { header: "Avanzamento %", key: "pct", width: 11 },
    { header: "Nel cronoprogramma", key: "inPlan", width: 12 },
    { header: "Note", key: "note", width: 30 },
  ];
  const ids = new Set(plan.activities.map((a) => a.id));
  for (const r of sorted) for (const w of r.works) {
    l.addRow({ date: xd(r.date), label: w.label, qty: w.qty ?? undefined, unit: w.unit, pct: w.percent ?? undefined, inPlan: ids.has(w.activityId) ? "sì" : "no", note: w.note });
  }
  head(l);

  // maestranze
  const m = wb.addWorksheet("Maestranze");
  m.columns = [
    { header: "Data", key: "date", width: 11, style: { numFmt: "dd/mm/yyyy" } },
    { header: "Impresa", key: "company", width: 30 },
    { header: "Persone", key: "people", width: 9 },
    { header: "Ore per persona", key: "h", width: 10 },
    { header: "Ore totali", key: "tot", width: 10 },
  ];
  for (const r of sorted) for (const c of r.crews) if (c.company) m.addRow({ date: xd(r.date), company: c.company, people: c.people, h: c.hours, tot: (c.people || 0) * (c.hours || 0) });
  head(m);

  // avanzamento attività
  const a = wb.addWorksheet("Avanzamento");
  a.columns = [
    { header: "Attività", key: "label", width: 40 },
    { header: "Stato", key: "state", width: 12 },
    { header: "Quantità prevista", key: "qty", width: 11, style: { numFmt: "#,##0.0" } },
    { header: "Eseguita", key: "done", width: 10, style: { numFmt: "#,##0.0" } },
    { header: "Unità", key: "unit", width: 7 },
    { header: "%", key: "pct", width: 7, style: { numFmt: "0%" } },
    { header: "Inizio previsto", key: "ps", width: 11, style: { numFmt: "dd/mm/yyyy" } },
    { header: "Fine prevista", key: "pf", width: 11, style: { numFmt: "dd/mm/yyyy" } },
    { header: "Inizio reale", key: "as", width: 11, style: { numFmt: "dd/mm/yyyy" } },
    { header: "Fine reale / prevista ora", key: "af", width: 13, style: { numFmt: "dd/mm/yyyy" } },
    { header: "Ritardo (gg lav.)", key: "delay", width: 10 },
    { header: "Ritmo reale al giorno", key: "rate", width: 11, style: { numFmt: "#,##0.0" } },
    { header: "Critica", key: "crit", width: 8 },
  ];
  for (const p of [...an.acts].sort((x, y) => x.a.es - y.a.es)) {
    const row = a.addRow({
      label: p.a.label, state: p.state, qty: p.a.qty, done: p.done, unit: p.a.unit, pct: p.pct,
      ps: xd(p.a.start), pf: xd(p.a.end), as: p.firstDay ? xd(p.firstDay) : undefined,
      af: xdd(workday(an.start, p.ff - 1)), delay: p.delay, rate: p.rate ?? undefined, crit: p.a.critical ? "sì" : "",
    });
    if (p.delay > 0) row.getCell("delay").font = { color: { argb: "FFB3261E" }, bold: true };
  }
  head(a);

  const info = wb.addWorksheet("Info");
  info.addRows([
    ["Progetto", project],
    ["Cronoprogramma", plan.name],
    ["Esportato il", new Date().toLocaleString("it-IT")],
    ["Fine lavori prevista dal piano", xdd(an.plannedEnd)],
    ["Fine lavori prevista oggi", xdd(an.forecastEnd)],
    ["Scostamento (gg lavorativi)", an.forecastDelay],
    ["Rapportini", reports.length],
  ]);
  info.getColumn(1).width = 30;
  info.getColumn(2).width = 30;
  info.getCell("B4").numFmt = info.getCell("B5").numFmt = "dd/mm/yyyy";

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
