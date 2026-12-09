// Cantiere di esempio per la modalità demo: un cronoprogramma e circa sei settimane di rapportini,
// con i solai più lenti del previsto e qualche giornata di pioggia.
import { iso, workday } from "./analysis";
import type { Source } from "./data";
import type { Plan, PlanActivity, Report } from "./types";

function demoPlan(): Plan {
  const start = workday(new Date(Date.now() - 45 * 86400000), 0);
  const acts: PlanActivity[] = [];
  const add = (cat: string, label: string, storey: string, idx: number, group: string, unit: string, qty: number, es: number, days: number, preds: string[], critical = true) => {
    const id = cat === "fondazioni" ? "fondazioni@Edificio" : `${cat}@${storey}`;
    acts.push({
      id, cat, label, group, storey, storeyIdx: idx, qty, unit, days, es, ef: es + days, critical,
      preds: preds.map((p) => ({ id: p, lag: p.startsWith("solai") ? 3 : 0 })),
      start: workday(start, es).toISOString(), end: workday(start, es + days - 1).toISOString(),
    });
  };
  add("fondazioni", "Fondazioni", "Edificio", -1, "Strutture", "m³", 156, 0, 11, []);
  add("solai", "Solai – Interrato", "Interrato", 0, "Strutture", "m²", 440, 11, 8, ["fondazioni@Edificio"]);
  add("pilastri", "Pilastri – Interrato", "Interrato", 0, "Strutture", "m³", 10.8, 22, 2, ["solai@Interrato"], false);
  add("setti", "Setti e muri portanti – Interrato", "Interrato", 0, "Strutture", "m³", 25.2, 22, 4, ["solai@Interrato"]);
  add("travi", "Travi – Interrato", "Interrato", 0, "Strutture", "m³", 18, 26, 3, ["pilastri@Interrato", "setti@Interrato"]);
  add("solai", "Solai – Piano terra", "Piano terra", 1, "Strutture", "m²", 440, 29, 8, ["travi@Interrato"]);
  add("impianti", "Impianti – Interrato", "Interrato", 0, "Impianti", "m", 540, 29, 14, ["solai@Piano terra"], false);
  add("pilastri", "Pilastri – Piano terra", "Piano terra", 1, "Strutture", "m³", 10.8, 40, 2, ["solai@Piano terra"]);
  add("travi", "Travi – Piano terra", "Piano terra", 1, "Strutture", "m³", 18, 42, 3, ["pilastri@Piano terra"]);
  add("solai", "Solai – Piano 1", "Piano 1", 2, "Strutture", "m²", 440, 45, 8, ["travi@Piano terra"]);
  add("murature", "Murature e tamponamenti – Piano terra", "Piano terra", 1, "Involucro", "m²", 400, 53, 16, ["solai@Piano 1"]);
  const total = Math.max(...acts.map((a) => a.ef));
  return {
    name: "Baseline contratto (demo)", savedAt: start.toISOString(), start: start.toISOString(), totalDays: total, activities: acts,
    prod: { solai: { prod: 60, crews: 1 }, fondazioni: { prod: 15, crews: 1 } },
  };
}

function demoReports(plan: Plan): Report[] {
  const start = new Date(plan.start);
  const out: Report[] = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // giorni lavorativi reali in cui si è lavorato a ciascuna attività (più lenti del piano sui solai)
  const sched: [string, number, number, number][] = [ // id, primo giorno, giorni, quantità totale da fare in quel periodo
    ["fondazioni@Edificio", 0, 12, 156],
    ["solai@Interrato", 13, 10, 440],
    ["pilastri@Interrato", 26, 2, 10.8],
    ["setti@Interrato", 26, 5, 25.2],
    ["travi@Interrato", 31, 2, 12],
  ];
  const today = new Date();
  const doneSoFar = new Map<string, number>();
  for (let d = 0; ; d++) {
    const day = workday(start, d);
    if (day > today) break;
    const date = iso(day);
    const rain = d === 9 || d === 17;
    const works = sched.filter(([, s, n]) => d >= s && d < s + n).map(([id, s, n, q]) => {
      const a = plan.activities.find((x) => x.id === id)!;
      // l'ultimo giorno si completa la quantità del periodo
      const sofar = doneSoFar.get(id) ?? 0;
      const qty = rain ? null : d === s + n - 1 ? Math.max(0, Math.round((q - sofar) * 10) / 10) : Math.round((q / n) * (0.85 + rnd() * 0.25) * 10) / 10;
      if (qty) doneSoFar.set(id, sofar + qty);
      return { activityId: id, label: a.label, unit: a.unit, qty, percent: null, note: "" };
    }).filter((w) => w.qty != null);
    out.push({
      app: "tc-rapportini", date, status: d < sched[0][1] + 25 ? "approvato" : "inviato", author: "Mario Bianchi",
      weather: { condition: rain ? "Pioggia forte" : rnd() < 0.6 ? "Sereno" : "Nuvoloso", tMin: 2, tMax: 11, workable: !rain, note: "" },
      crews: [
        { company: "Edil Rossi srl", people: rain ? 2 : 5 + Math.round(rnd() * 2), hours: 8, note: "" },
        ...(d > 12 ? [{ company: "Ferri Armature snc", people: rain ? 0 : 3, hours: 8, note: "" }] : []),
        ...(d > 24 ? [{ company: "Termoidraulica Verdi", people: 2, hours: 8, note: "" }] : []),
      ],
      equipment: [{ name: "Gru a torre", hours: rain ? 0 : 8 }],
      works,
      issues: rain ? [{ cause: "Meteo avverso", hoursLost: 8, note: "Pioggia tutto il giorno" }]
        : d === 15 || d === 21 ? [{ cause: "Ritardo forniture", hoursLost: 3, note: "Calcestruzzo in ritardo" }] : [],
      notes: "", photos: [],
    });
    if (d > 200) break;
  }
  return out;
}

export function demoSource(): Source {
  const plan = demoPlan();
  return {
    projectName: "Cantiere di esempio – Via Roma 12",
    async load() { return { plan, plans: [plan.name], reports: demoReports(plan) }; },
    async loadPlan() { return plan; },
  };
}
