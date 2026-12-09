// Confronto tra cronoprogramma e rapportini: avanzamento per attività, previsione di fine,
// curva di avanzamento, produttività reali, presenze e giorni persi.
// Il tempo si misura in giorni lavorativi (lunedì–venerdì) dall'inizio del cronoprogramma.
import type { Plan, PlanActivity, Report } from "./types";

export type State = "non iniziata" | "in corso" | "completata";

export interface ActivityProgress {
  a: PlanActivity;
  done: number; // quantità eseguita
  pct: number; // 0..1
  state: State;
  firstDay: string | null; // primo giorno con lavoro registrato
  lastDay: string | null;
  workedDays: number; // giorni con quantità registrata
  rate: number | null; // quantità per giorno lavorato
  fs: number; // inizio previsto/effettivo (giorni lavorativi)
  ff: number; // fine prevista/effettiva (esclusa)
  delay: number; // giorni lavorativi di ritardo sulla fine rispetto al piano (+ = in ritardo)
  late: boolean; // dovrebbe essere finita/iniziata e non lo è
}

export interface Analysis {
  today: string;
  todayIdx: number;
  start: Date;
  plannedEnd: Date;
  forecastEnd: Date;
  forecastDelay: number; // giorni lavorativi
  plannedPct: number; // avanzamento che si dovrebbe avere oggi
  actualPct: number; // avanzamento reale
  acts: ActivityProgress[];
  curve: { date: string; planned: number; actual: number | null }[];
  productivity: { cat: string; label: string; unit: string; planned: number; actual: number | null; samples: number }[];
  crews: { company: string; days: number; personDays: number; hours: number }[];
  dailyPeople: { date: string; people: number }[];
  lost: { cause: string; hours: number; count: number }[];
  nonWorkable: number;
  calendar: { date: string; status: Report["status"] | "mancante" | "festivo" }[];
  outside: { date: string; label: string; qty: number | null; unit: string }[]; // lavorazioni fuori programma
}

// ---------- calendario lavorativo ----------
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const atNoon = (s: string) => new Date(`${s.slice(0, 10)}T12:00:00`);
const isWorkday = (d: Date) => d.getDay() !== 0 && d.getDay() !== 6;

export function workday(start: Date, n: number): Date {
  const d = new Date(start);
  while (!isWorkday(d)) d.setDate(d.getDate() + 1);
  let left = n;
  while (left > 0) { d.setDate(d.getDate() + 1); if (isWorkday(d)) left--; }
  while (left < 0) { d.setDate(d.getDate() - 1); if (isWorkday(d)) left++; }
  return d;
}

/** Indice del giorno lavorativo di una data (un sabato o una domenica valgono come il lunedì dopo) */
export function workIdx(start: Date, date: string): number {
  const s = atNoon(iso(start)), d = atNoon(date);
  const sign = d >= s ? 1 : -1;
  let n = 0;
  const cur = new Date(s);
  while (sign > 0 ? cur < d : cur > d) {
    cur.setDate(cur.getDate() + sign);
    if (isWorkday(cur)) n += sign;
  }
  if (sign > 0 && !isWorkday(d)) n++;
  return n;
}

const catOf = (id: string) => id.split("@")[0];

export function analyse(plan: Plan, allReports: Report[], today: string): Analysis {
  const start = atNoon(plan.start);
  const reports = [...allReports].sort((a, b) => a.date.localeCompare(b.date));
  const T = workIdx(start, today);

  // ---------- avanzamento per attività ----------
  const byId = new Map(plan.activities.map((a) => [a.id, a]));
  const agg = new Map<string, { done: number; pct: number | null; days: Set<string>; qtyDays: number; first: string | null; last: string | null; doneDate: string | null }>();
  const outside: Analysis["outside"] = [];
  for (const r of reports) {
    for (const w of r.works) {
      if (!w.activityId || !byId.has(w.activityId)) {
        if (w.qty != null || w.percent != null || w.label) outside.push({ date: r.date, label: w.label, qty: w.qty, unit: w.unit });
        continue;
      }
      const a = byId.get(w.activityId)!;
      const g = agg.get(a.id) ?? { done: 0, pct: null, days: new Set(), qtyDays: 0, first: null, last: null, doneDate: null };
      if (typeof w.qty === "number" && w.qty > 0) { g.done += w.qty; g.qtyDays++; }
      if (typeof w.percent === "number") g.pct = Math.max(0, Math.min(100, w.percent));
      g.days.add(r.date);
      g.first ??= r.date;
      g.last = r.date;
      const p = Math.max(a.qty > 0 ? g.done / a.qty : 0, (g.pct ?? 0) / 100);
      if (p >= 0.999 && !g.doneDate) g.doneDate = r.date;
      agg.set(a.id, g);
    }
  }

  // ---------- previsione: passo in avanti con le date reali ----------
  const order = [...plan.activities].sort((a, b) => a.es - b.es || a.ef - b.ef);
  const prog = new Map<string, ActivityProgress>();
  for (const a of order) {
    const g = agg.get(a.id);
    const pct = g ? Math.min(1, Math.max(a.qty > 0 ? g.done / a.qty : 0, (g.pct ?? 0) / 100)) : 0;
    const state: State = !g ? "non iniziata" : g.doneDate ? "completata" : "in corso";
    const predFinish = Math.max(0, ...a.preds.map((p) => (prog.get(p.id)?.ff ?? byId.get(p.id)?.ef ?? 0) + p.lag));
    const workedDays = g ? g.days.size : 0;
    const rate = g && g.qtyDays > 0 ? g.done / g.qtyDays : null;
    let fs: number, ff: number;
    if (state === "completata") {
      fs = workIdx(start, g!.first!);
      ff = workIdx(start, g!.doneDate!) + 1;
    } else if (state === "in corso") {
      fs = workIdx(start, g!.first!);
      // ritmo reale se c'è, altrimenti quello del piano
      const remaining = Math.max(0, 1 - pct);
      const remDays = rate && a.qty > 0
        ? Math.ceil((a.qty * remaining) / rate)
        : Math.ceil(a.days * remaining);
      const from = Math.max(T, workIdx(start, g!.last!) + 1);
      ff = from + Math.max(1, remDays);
    } else {
      fs = Math.max(a.es, predFinish, T); // non può iniziare nel passato
      ff = fs + a.days;
    }
    prog.set(a.id, {
      a, done: g?.done ?? 0, pct, state, firstDay: g?.first ?? null, lastDay: g?.last ?? null,
      workedDays, rate, fs, ff, delay: ff - a.ef,
      late: (state !== "completata" && a.ef <= T) || (state === "non iniziata" && a.es < T),
    });
  }
  const acts = plan.activities.map((a) => prog.get(a.id)!);
  const forecastDays = Math.max(plan.totalDays, ...acts.map((p) => p.ff));

  // ---------- curva di avanzamento (pesata sulla durata prevista) ----------
  const weight = (a: PlanActivity) => Math.max(1, a.days);
  const W = plan.activities.reduce((s, a) => s + weight(a), 0) || 1;
  const plannedAt = (d: number) =>
    plan.activities.reduce((s, a) => s + weight(a) * Math.min(1, Math.max(0, (d - a.es) / Math.max(1, a.ef - a.es))), 0) / W;
  const actualAt = new Map<string, number>(); // avanzamento reale alla fine di ogni giorno con rapportino
  {
    const done = new Map<string, { q: number; p: number }>();
    for (const r of reports) {
      for (const w of r.works) {
        const a = byId.get(w.activityId);
        if (!a) continue;
        const cur = done.get(a.id) ?? { q: 0, p: 0 };
        if (typeof w.qty === "number") cur.q += w.qty;
        if (typeof w.percent === "number") cur.p = w.percent / 100;
        done.set(a.id, cur);
      }
      let s = 0;
      for (const [id, v] of done) {
        const a = byId.get(id)!;
        s += weight(a) * Math.min(1, Math.max(a.qty > 0 ? v.q / a.qty : 0, v.p));
      }
      actualAt.set(r.date, s / W);
    }
  }
  const curve: Analysis["curve"] = [];
  const lastIdx = Math.max(forecastDays, T + 1);
  let lastActual: number | null = null;
  for (let d = 0; d <= lastIdx; d++) {
    const date = iso(workday(start, d));
    if (actualAt.has(date)) lastActual = actualAt.get(date)!;
    curve.push({ date, planned: plannedAt(d + 1), actual: date <= today ? lastActual ?? 0 : null });
  }

  // ---------- produttività reali per lavorazione ----------
  const catAgg = new Map<string, { q: number; days: number; unit: string; label: string; plannedQ: number; plannedD: number }>();
  for (const a of plan.activities) {
    const c = catAgg.get(a.cat ?? catOf(a.id)) ?? { q: 0, days: 0, unit: a.unit, label: a.label.split(" – ")[0], plannedQ: 0, plannedD: 0 };
    c.plannedQ += a.qty;
    c.plannedD += a.days;
    const g = agg.get(a.id);
    if (g) { c.q += g.done; c.days += g.qtyDays; }
    catAgg.set(a.cat ?? catOf(a.id), c);
  }
  const productivity = [...catAgg].map(([cat, c]) => ({
    cat, label: c.label, unit: c.unit,
    planned: c.plannedD ? c.plannedQ / c.plannedD : 0,
    actual: c.days ? c.q / c.days : null,
    samples: c.days,
  }));

  // ---------- presenze, giorni persi, calendario ----------
  const crewMap = new Map<string, { days: Set<string>; personDays: number; hours: number }>();
  const dailyPeople: Analysis["dailyPeople"] = [];
  const lostMap = new Map<string, { hours: number; count: number }>();
  let nonWorkable = 0;
  for (const r of reports) {
    let people = 0;
    for (const c of r.crews) {
      if (!c.company) continue;
      const m = crewMap.get(c.company) ?? { days: new Set(), personDays: 0, hours: 0 };
      m.days.add(r.date);
      m.personDays += c.people || 0;
      m.hours += (c.people || 0) * (c.hours || 0);
      crewMap.set(c.company, m);
      people += c.people || 0;
    }
    dailyPeople.push({ date: r.date, people });
    for (const i of r.issues) {
      const l = lostMap.get(i.cause) ?? { hours: 0, count: 0 };
      l.hours += i.hoursLost || 0;
      l.count++;
      lostMap.set(i.cause, l);
    }
    if (!r.weather.workable) nonWorkable++;
  }
  const reportByDate = new Map(reports.map((r) => [r.date, r]));
  const calendar: Analysis["calendar"] = [];
  const firstReport = reports[0]?.date;
  const calStart = firstReport && firstReport < iso(start) ? atNoon(firstReport) : new Date(start);
  for (const d = new Date(calStart); iso(d) <= today; d.setDate(d.getDate() + 1)) {
    const k = iso(d);
    calendar.push({ date: k, status: reportByDate.get(k)?.status ?? (isWorkday(d) ? "mancante" : "festivo") });
  }

  return {
    today, todayIdx: T, start,
    plannedEnd: workday(start, Math.max(0, plan.totalDays - 1)),
    forecastEnd: workday(start, Math.max(0, forecastDays - 1)),
    forecastDelay: forecastDays - plan.totalDays,
    plannedPct: plannedAt(T),
    actualPct: reports.length ? (actualAt.get([...actualAt.keys()].pop()!) ?? 0) : 0,
    acts, curve, productivity,
    crews: [...crewMap].map(([company, m]) => ({ company, days: m.days.size, personDays: m.personDays, hours: m.hours })).sort((a, b) => b.hours - a.hours),
    dailyPeople,
    lost: [...lostMap].map(([cause, l]) => ({ cause, ...l })).sort((a, b) => b.hours - a.hours),
    nonWorkable, calendar, outside,
  };
}

export { iso, atNoon };
