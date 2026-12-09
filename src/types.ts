// Formati dei dati scritti dalle altre due app nel progetto Trimble Connect.

/** Attività della versione salvata del cronoprogramma (estensione "Cronoprogramma dal modello") */
export interface PlanActivity {
  id: string; // es. "solai@Piano 2"
  cat: string;
  label: string;
  group: string;
  storey: string;
  storeyIdx: number;
  qty: number;
  unit: string;
  days: number;
  es: number; // giorni lavorativi dall'inizio
  ef: number;
  critical: boolean;
  preds: { id: string; lag: number }[];
  start: string; // ISO
  end: string; // ISO
}

export interface Plan {
  name: string;
  savedAt: string;
  start: string; // ISO, primo giorno lavorativo
  totalDays: number;
  activities: PlanActivity[];
  prod: Record<string, { prod: number; crews: number }>;
}

/** Rapportino giornaliero (app "Rapportini di cantiere") */
export interface Report {
  app: "tc-rapportini";
  date: string; // yyyy-mm-dd
  status: "bozza" | "inviato" | "approvato";
  author: string;
  weather: { condition: string; tMin: number | null; tMax: number | null; workable: boolean; note: string };
  crews: { company: string; people: number; hours: number; note: string }[];
  equipment: { name: string; hours: number }[];
  works: { activityId: string; label: string; unit: string; qty: number | null; percent: number | null; note: string }[];
  issues: { cause: string; hoursLost: number; note: string }[];
  notes: string;
  photos: { fileId: string; name: string; caption: string }[];
  approvedBy?: string;
}

export function planFromSnapshot(name: string, snap: unknown): Plan | null {
  const s = snap as {
    app?: string; savedAt?: string; settings?: { prod?: Plan["prod"] };
    schedule?: { start?: string; totalDays?: number; activities?: PlanActivity[] };
  };
  if (s?.app !== "tc-cronoprogramma" || !Array.isArray(s.schedule?.activities)) return null;
  return {
    name,
    savedAt: s.savedAt ?? "",
    start: s.schedule!.start!,
    totalDays: s.schedule!.totalDays ?? 0,
    activities: s.schedule!.activities!,
    prod: s.settings?.prod ?? {},
  };
}

export const isReport = (x: unknown): x is Report =>
  !!x && (x as Report).app === "tc-rapportini" && typeof (x as Report).date === "string" && Array.isArray((x as Report).works);
