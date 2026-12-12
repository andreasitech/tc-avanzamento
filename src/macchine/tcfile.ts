// Collegamento con Trimble Connect per l'estensione Macchine: progetto aperto e un piccolo file
// di configurazione nel progetto (cartella "Macchine") che dice a quale progetto WorksManager
// corrisponde. Lo leggono anche i rapportini, così il collegamento si fa una volta per tutti.
import * as WorkspaceAPI from "trimble-connect-workspace-api";

export const LINK_FOLDER = "Macchine";
export const LINK_FILE = "Collegamento WorksManager.json";

export interface WmLink {
  app: "tc-macchine";
  wmProjectId: string;
  wmProjectName: string;
  linkedAt: string;
}

const REGION_BASE: Record<string, string> = {
  europe: "https://app21.connect.trimble.com/tc/api/2.0",
  northamerica: "https://app.connect.trimble.com/tc/api/2.0",
  asia: "https://app31.connect.trimble.com/tc/api/2.0",
  australia: "https://app32.connect.trimble.com/tc/api/2.0",
};

interface Item { id: string; name: string; type: string; modifiedOn?: string; createdOn?: string }

export interface ProjectFiles {
  projectName: string;
  readLink(): Promise<WmLink | null>;
  writeLink(l: WmLink): Promise<void>;
  /** Salva un file in Macchine/<sottocartella> (es. le esportazioni di WorksManager) */
  saveFile(sub: string, name: string, blob: Blob): Promise<void>;
}

export async function connectProject(): Promise<ProjectFiles> {
  let token = "";
  let resolveToken: (t: string) => void = () => {};
  const first = new Promise<string>((r) => (resolveToken = r));
  const api = await WorkspaceAPI.connect(window.parent, ((event: string, args: { data?: unknown }) => {
    if (event === "extension.accessToken" && typeof args?.data === "string") { token = args.data; resolveToken(token); }
  }) as unknown as WorkspaceAPI.WorkspaceEventCallback, 30000);
  try { await api.ui.setMenu({ title: "Macchine", icon: new URL("../icon-macchine.svg", location.href).href, command: "tc-macchine" }); } catch { /* ignora */ }
  const perm = await api.extension.requestPermission("accesstoken");
  if (perm === "denied") throw new Error("serve il consenso all'uso del token per salvare il collegamento nel progetto");
  if (perm !== "pending" && perm.length > 20) { token = perm; resolveToken(perm); }
  await first;
  const project = await api.project.getProject();
  const base = REGION_BASE[(project.location ?? "europe").toLowerCase()] ?? REGION_BASE.europe;

  const req = async <T,>(path: string, method = "GET", body?: unknown): Promise<T> => {
    const res = await fetch(base + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`${method} ${path.split("?")[0]} → ${res.status}`);
    return res.json() as Promise<T>;
  };
  const items = (id: string) => req<Item[]>(`/folders/${id}/items`);
  let folderId: string | null = null;
  const folder = async (create: boolean) => {
    if (folderId) return folderId;
    const { rootId } = await req<{ rootId: string }>(`/projects/${project.id}`);
    const f = (await items(rootId)).find((i) => i.type === "FOLDER" && i.name === LINK_FOLDER);
    if (f) return (folderId = f.id);
    if (!create) return null;
    return (folderId = (await req<Item>("/folders", "POST", { name: LINK_FOLDER, parentId: rootId })).id);
  };

  return {
    projectName: project.name ?? "Progetto",
    async readLink() {
      const id = await folder(false);
      if (!id) return null;
      const files = (await items(id)).filter((i) => i.type === "FILE" && i.name.startsWith("Collegamento WorksManager"))
        .sort((a, b) => new Date(b.modifiedOn ?? b.createdOn ?? 0).getTime() - new Date(a.modifiedOn ?? a.createdOn ?? 0).getTime());
      if (!files.length) return null;
      const { url } = await req<{ url: string }>(`/files/fs/${files[0].id}/downloadurl`);
      const data = await (await fetch(url)).json();
      return data?.app === "tc-macchine" && data.wmProjectId ? (data as WmLink) : null;
    },
    async saveFile(sub, name, blob) {
      const base = (await folder(true))!;
      const found = (await items(base)).find((i) => i.type === "FOLDER" && i.name === sub);
      const parentId = found?.id ?? (await req<Item>("/folders", "POST", { name: sub, parentId: base })).id;
      const init = await req<{ uploadId: string; uploadURL: string }>("/files/fs/initiate", "POST", { parentId, parentType: "FOLDER", name });
      const put = await fetch(init.uploadURL, { method: "PUT", body: blob });
      if (!put.ok) throw new Error(`caricamento → ${put.status}`);
      await req("/files/fs/commit", "POST", { uploadId: init.uploadId });
    },
    async writeLink(l) {
      const parentId = (await folder(true))!;
      const blob = new Blob([JSON.stringify(l, null, 1)], { type: "application/json" });
      const upload = async (name: string) => {
        const init = await req<{ uploadId: string; uploadURL: string }>("/files/fs/initiate", "POST", { parentId, parentType: "FOLDER", name });
        const put = await fetch(init.uploadURL, { method: "PUT", body: blob });
        if (!put.ok) throw new Error(`caricamento → ${put.status}`);
        await req("/files/fs/commit", "POST", { uploadId: init.uploadId });
      };
      // se il nome esiste già e Trimble Connect non crea una nuova versione, si salva con la data
      try { await upload(LINK_FILE); }
      catch { await upload(`Collegamento WorksManager ${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`); }
    },
  };
}
