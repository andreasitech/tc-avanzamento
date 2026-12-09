// Lettura dei dati dal progetto Trimble Connect: ultima versione del cronoprogramma
// (cartella "Cronoprogramma") e rapportini (cartella "Rapportini/Dati", e i primi in "Rapportini").
import * as WorkspaceAPI from "trimble-connect-workspace-api";
import { isReport, planFromSnapshot, type Plan, type Report } from "./types";

const REGION_BASE: Record<string, string> = {
  europe: "https://app21.connect.trimble.com/tc/api/2.0",
  northamerica: "https://app.connect.trimble.com/tc/api/2.0",
  asia: "https://app31.connect.trimble.com/tc/api/2.0",
  australia: "https://app32.connect.trimble.com/tc/api/2.0",
};

interface Item { id: string; name: string; type: string; modifiedOn?: string; createdOn?: string }

export interface Source {
  projectName: string;
  load(progress: (m: string) => void): Promise<{ plan: Plan | null; plans: string[]; reports: Report[] }>;
  loadPlan(name: string): Promise<Plan | null>;
}

/** true quando la pagina è dentro l'iframe di Trimble Connect */
export function isEmbedded(): boolean {
  try { return window.self !== window.top; } catch { return true; }
}

const fileDate = (i: Item) => new Date(i.modifiedOn ?? i.createdOn ?? 0).getTime();

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

export async function connectTrimble(): Promise<Source> {
  let token = "";
  let resolveToken: (t: string) => void = () => {};
  const first = new Promise<string>((r) => (resolveToken = r));
  const api = await WorkspaceAPI.connect(window.parent, ((event: string, args: { data?: unknown }) => {
    if (event === "extension.accessToken" && typeof args?.data === "string") { token = args.data; resolveToken(token); }
  }) as unknown as WorkspaceAPI.WorkspaceEventCallback, 30000);

  try { await api.ui.setMenu({ title: "Avanzamento", icon: new URL("icon.svg", location.href).href, command: "tc-avanzamento" }); } catch { /* solo nelle estensioni di progetto */ }
  const perm = await api.extension.requestPermission("accesstoken");
  if (perm === "denied") throw new Error("serve il consenso all'uso del token per leggere cronoprogramma e rapportini");
  if (perm !== "pending" && perm.length > 20) { token = perm; resolveToken(perm); }
  await first;

  const project = await api.project.getProject();
  const base = REGION_BASE[(project.location ?? "europe").toLowerCase()] ?? REGION_BASE.europe;

  const get = async <T,>(path: string): Promise<T> => {
    const res = await fetch(base + path, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
    if (!res.ok) throw new Error(`GET ${path.split("?")[0]} → ${res.status}`);
    return res.json() as Promise<T>;
  };
  const download = async (id: string): Promise<unknown> => {
    const { url } = await get<{ url: string }>(`/files/fs/${id}/downloadurl`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`download → ${res.status}`);
    return res.json();
  };
  const items = (folderId: string) => get<Item[]>(`/folders/${folderId}/items`);
  const sub = (list: Item[], name: string) => list.find((i) => i.type === "FOLDER" && i.name === name);

  let planFiles: Item[] = [];
  const planName = (i: Item) => i.name.replace(/^Cronoprogramma - /, "").replace(/\.json$/i, "");

  return {
    projectName: project.name ?? "Progetto",
    async load(progress) {
      progress("Lettura delle cartelle del progetto…");
      const { rootId } = await get<{ rootId: string }>(`/projects/${project.id}`);
      const root = await items(rootId);

      const cron = sub(root, "Cronoprogramma");
      planFiles = cron ? (await items(cron.id)).filter((i) => i.type === "FILE" && /^Cronoprogramma - .*\.json$/i.test(i.name)).sort((a, b) => fileDate(b) - fileDate(a)) : [];
      progress("Lettura del cronoprogramma…");
      const plan = planFiles.length ? planFromSnapshot(planName(planFiles[0]), await download(planFiles[0].id)) : null;

      const rap = sub(root, "Rapportini");
      let reports: Report[] = [];
      if (rap) {
        const top = await items(rap.id);
        const dati = sub(top, "Dati");
        const all = [...top, ...(dati ? await items(dati.id) : [])]
          .filter((i) => i.type === "FILE" && /^Rapportino \d{4}-\d{2}-\d{2}.*\.json$/i.test(i.name));
        const latest = new Map<string, Item>();
        for (const f of all) {
          const d = f.name.slice(11, 21);
          const cur = latest.get(d);
          if (!cur || fileDate(f) > fileDate(cur)) latest.set(d, f);
        }
        let n = 0;
        const files = [...latest.values()];
        const loaded = await pool(files, 6, async (f) => {
          const r = await download(f.id).catch(() => null);
          progress(`Lettura dei rapportini… ${++n} di ${files.length}`);
          return r;
        });
        reports = loaded.filter(isReport);
      }
      return { plan, plans: planFiles.map(planName), reports };
    },
    async loadPlan(name) {
      const f = planFiles.find((i) => planName(i) === name);
      return f ? planFromSnapshot(name, await download(f.id)) : null;
    },
  };
}
