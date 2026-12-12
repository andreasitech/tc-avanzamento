// Estensione di progetto "Macchine": dati WorksManager (API Civil Site Management) del cantiere.
import "../style.css";
import "./macchine.css";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { isEmbedded } from "../data";
import { smConfigured, smLoggedIn, smLoginPopup, smLogout } from "../sm/auth";
import { deviceKind, deviceLabel, projectStatus, sm, statusLabel, type DeviceStatus, type SmProject } from "../sm/api";
import { demoProjects, demoStatus } from "../sm/demo";
import { connectProject, type ProjectFiles, type WmLink } from "./tcfile";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
function setStatus(msg: string, error = false) {
  $("status").textContent = `${msg}  ·  versione ${__BUILD__}`;
  $("status").classList.toggle("error", error);
}

// solo in locale: ?testlogin prova il flusso di accesso senza Trimble Connect
const testLogin = location.hostname === "localhost" && new URLSearchParams(location.search).has("testlogin");
const demo = (!isEmbedded() || !smConfigured()) && !testLogin;
let files: ProjectFiles | null = null;
let link: WmLink | null = null;
let status: DeviceStatus[] = [];
let map: L.Map | null = null;
let layer: L.LayerGroup | null = null;

// ---------- tempi ----------
const minutesAgo = (iso?: string | null) => (iso ? (Date.now() - new Date(iso).getTime()) / 60000 : Infinity);
const isToday = (iso?: string | null) => !!iso && new Date(iso).toDateString() === new Date().toDateString();
function freshness(iso?: string | null): "fresh" | "today" | "old" | "none" {
  if (!iso) return "none";
  return minutesAgo(iso) <= 60 ? "fresh" : isToday(iso) ? "today" : "old";
}
function relTime(iso?: string | null): string {
  if (!iso) return "mai";
  const m = minutesAgo(iso);
  if (m < 1) return "adesso";
  if (m < 60) return `${Math.round(m)} min fa`;
  if (isToday(iso)) return `oggi alle ${new Date(iso).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}`;
  const d = Math.round(m / 1440);
  return d <= 1 ? `ieri alle ${new Date(iso).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}` : `${d} giorni fa (${new Date(iso).toLocaleDateString("it-IT")})`;
}

// ---------- controllo dei design: stesso design con versioni diverse ----------
function designCheck(st: DeviceStatus[]) {
  const byName = new Map<string, Map<string, string[]>>();
  for (const s of st) for (const d of s.designs) {
    const v = d.version == null ? "?" : String(d.version);
    const m = byName.get(d.name) ?? new Map<string, string[]>();
    m.set(v, [...(m.get(v) ?? []), statusLabel(s)]);
    byName.set(d.name, m);
  }
  return [...byName].map(([name, versions]) => {
    const vs = [...versions.keys()].sort((a, b) => (Number(b) || 0) - (Number(a) || 0));
    return { name, latest: vs[0], versions: vs.map((v) => ({ v, devices: versions.get(v)! })), mismatch: vs.length > 1 };
  }).sort((a, b) => Number(b.mismatch) - Number(a.mismatch) || a.name.localeCompare(b.name, "it"));
}

// ---------- disegno ----------
function render() {
  const st = status;
  const fresh = st.filter((s) => freshness(s.coords?.lastReportedAt) === "fresh").length;
  const today = st.filter((s) => isToday(s.coords?.lastReportedAt)).length;
  const silent = st.filter((s) => minutesAgo(s.coords?.lastReportedAt) > 1440).length;
  const designs = designCheck(st);
  const mismatch = designs.filter((d) => d.mismatch);
  $("kpis").innerHTML = [
    ["Dispositivi", String(st.length), `${st.filter((s) => s.device.associatedMachineId).length} su macchine`, ""],
    ["Attivi oggi", String(today), `${fresh} nell'ultima ora`, today ? "good" : ""],
    ["Senza segnale da più di un giorno", String(silent), silent ? "da verificare" : "tutti recenti", silent ? "warn" : "good"],
    ["Design con versioni diverse", String(mismatch.length), mismatch.length ? "qualcuno lavora su una versione vecchia" : "tutti allineati", mismatch.length ? "bad" : "good"],
  ].map(([l, v, s, k]) => `<div class="kpi ${k}"><span class="label">${l}</span><span class="value">${v}</span><span class="sub">${s}</span></div>`).join("");

  // tabella
  const order = [...st].sort((a, b) => minutesAgo(a.coords?.lastReportedAt) - minutesAgo(b.coords?.lastReportedAt));
  $("devices").querySelector("tbody")!.innerHTML = order.map((s) => {
    const f = freshness(s.coords?.lastReportedAt);
    const c = s.coords;
    return `<tr data-id="${esc(s.device.id)}" class="clickable">
      <td><i class="pin ${f}"></i>${esc(statusLabel(s))}${statusLabel(s) !== deviceLabel(s.device) ? `<br><span class="muted small">${esc(deviceLabel(s.device))}</span>` : ""}${s.machine?.type ? `<br><span class="muted small">${esc(s.machine.type)}</span>` : ""}</td>
      <td>${esc(deviceKind(s.device))}${s.device.appVersion ? ` <span class="muted small">${esc(s.device.appVersion)}</span>` : ""}</td>
      <td class="${f === "old" || f === "none" ? "warn-text" : ""}">${relTime(c?.lastReportedAt)}</td>
      <td>${s.designs.map((d) => `${esc(d.name)}${d.version != null ? ` <span class="muted">v${esc(d.version)}</span>` : ""}`).join("<br>") || '<span class="muted">nessuno</span>'}</td>
      <td class="small">${c && Number.isFinite(c.lat) && Number.isFinite(c.lon) ? `${c.lat.toFixed(6)}, ${c.lon.toFixed(6)}${typeof c.ellipsoidalHeight === "number" ? `<br><span class="muted">h ${c.ellipsoidalHeight.toFixed(2)} m</span>` : ""}` : `<span class="muted">${esc(s.error ?? "posizione non disponibile")}</span>`}</td>
      <td class="small">${esc(c?.correctionSource ?? "")}</td>
    </tr>`;
  }).join("") || `<tr><td colspan="6" class="muted">Nessun dispositivo assegnato a questo progetto WorksManager.</td></tr>`;

  // design
  $("designs").innerHTML = designs.length ? designs.map((d) => `
    <div class="design ${d.mismatch ? "mismatch" : ""}">
      <strong>${esc(d.name)}</strong>
      ${d.mismatch ? `<span class="tag bad">versioni diverse</span>` : `<span class="tag good">allineato</span>`}
      <ul>${d.versions.map((v) => `<li><span class="${v.v === d.latest ? "" : "bad"}">v${esc(v.v)}${v.v === d.latest ? " (più recente)" : ""}</span>: ${v.devices.map(esc).join(", ")}</li>`).join("")}</ul>
    </div>`).join("") : `<p class="muted">Nessun design assegnato ai dispositivi.</p>`;

  renderMap(order);
}

function renderMap(st: DeviceStatus[]) {
  const withPos = st.filter((s) => s.coords && Number.isFinite(s.coords.lat) && Number.isFinite(s.coords.lon));
  $("map-card").hidden = !withPos.length;
  $("no-map").hidden = !!withPos.length || !st.length;
  if (!withPos.length) return;
  if (!map) {
    map = L.map("map", { zoomControl: true, attributionControl: true });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 20, maxNativeZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>',
    }).addTo(map);
    layer = L.layerGroup().addTo(map);
  }
  layer!.clearLayers();
  const pts: L.LatLngExpression[] = [];
  for (const s of st) {
    const c = s.coords;
    if (!c || !Number.isFinite(c.lat) || !Number.isFinite(c.lon)) continue;
    const f = freshness(c.lastReportedAt);
    const m = L.marker([c.lat, c.lon], {
      icon: L.divIcon({ className: "", html: `<div class="map-pin ${f}"><span>${esc(statusLabel(s))}</span></div>`, iconSize: [0, 0] }),
      title: statusLabel(s),
    });
    m.bindPopup(`<strong>${esc(statusLabel(s))}</strong><br>${esc(deviceKind(s.device))}<br>Ultima trasmissione: ${relTime(c.lastReportedAt)}` +
      (s.designs.length ? `<br>Design: ${s.designs.map((d) => `${esc(d.name)} v${esc(d.version ?? "?")}`).join(", ")}` : ""));
    m.addTo(layer!);
    pts.push([c.lat, c.lon]);
  }
  $("map-hint").textContent = pts.length ? `${pts.length} dispositivi sulla mappa` : "nessuna posizione disponibile";
  if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(0.25), { maxZoom: 18 });
  else map.setView([42.5, 12.5], 5);
  setTimeout(() => map?.invalidateSize(), 50);
}

function zoomTo(id: string) {
  const s = status.find((x) => x.device.id === id);
  if (!s?.coords || !Number.isFinite(s.coords.lat) || !map) return;
  map.setView([s.coords.lat, s.coords.lon], 18);
  layer?.eachLayer((l) => { const m = l as L.Marker; if (m.options.title === statusLabel(s)) m.openPopup(); });
  $("map").scrollIntoView({ behavior: "smooth", block: "center" });
}

// ---------- flusso ----------
async function showSetup() {
  $("setup").hidden = false;
  setStatus("Scegli il progetto WorksManager da collegare a questo cantiere.");
  const sel = $<HTMLSelectElement>("wm-projects");
  sel.innerHTML = "<option>Caricamento dei progetti WorksManager…</option>";
  try {
    const ps: SmProject[] = demo ? demoProjects : await sm.projects();
    sel.innerHTML = ps.map((p) => `<option value="${esc(p.id)}"${p.id === link?.wmProjectId ? " selected" : ""}>${esc(p.name)}</option>`).join("")
      || "<option value=''>Nessun progetto WorksManager disponibile</option>";
    $("save-link").onclick = async () => {
      const p = ps.find((x) => x.id === sel.value);
      if (!p) return;
      const l: WmLink = { app: "tc-macchine", wmProjectId: p.id, wmProjectName: p.name, linkedAt: new Date().toISOString() };
      try {
        if (files) await files.writeLink(l);
        else try { localStorage.setItem("tc-macchine-demo-link", JSON.stringify(l)); } catch { /* ignora */ }
        link = l;
        $("setup").hidden = true;
        await refresh();
      } catch (e) { setStatus(`Collegamento non salvato: ${(e as Error).message}`, true); }
    };
  } catch (e) { handleError(e); }
}

function showLink() {
  $("link-info").textContent = link ? `Collegato a «${link.wmProjectName}»` : "";
  $("change-link").hidden = !link;
}

async function refresh() {
  showLink();
  if (!link) return showSetup();
  setStatus("Lettura dei dispositivi…");
  try {
    status = demo ? demoStatus() : await projectStatus(link.wmProjectId, (d, t) => setStatus(`Lettura dei dispositivi… ${d} di ${t}`));
    render();
    setStatus(`${status.length} dispositivi · aggiornato alle ${new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}${demo ? " · dati di esempio" : ""}`);
  } catch (e) { handleError(e); }
}

function handleError(e: unknown) {
  console.error("[macchine]", e);
  const err = e as Error & { needsLogin?: boolean };
  if (err.needsLogin) {
    $("login").hidden = false;
    setStatus("Accedi a WorksManager con il tuo Trimble ID per vedere le macchine.", true);
  } else setStatus(`Errore: ${err.message}`, true);
}

async function checkForUpdate() {
  try {
    const res = await fetch(`../version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return;
    const { build } = (await res.json()) as { build?: string };
    if (!build || build === __BUILD_ID__) return;
    $("update-bar").hidden = false;
    $("update-now").onclick = () => { const u = new URL(location.href); u.searchParams.set("v", build); location.replace(u.toString()); };
  } catch { /* nessun avviso */ }
}

async function start() {
  $("refresh").onclick = () => refresh();
  $("change-link").onclick = () => showSetup();
  $("login").onclick = async () => {
    try {
      await smLoginPopup();
      $("login").hidden = true;
      setStatus("Accesso a WorksManager riuscito.");
      await (link ? refresh() : showSetup());
    }
    catch (e) { setStatus(`Accesso non riuscito: ${(e as Error).message}`, true); }
  };
  $("devices").addEventListener("click", (e) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>("tr[data-id]")?.dataset.id;
    if (id) zoomTo(id);
  });
  checkForUpdate();
  setInterval(checkForUpdate, 5 * 60 * 1000);

  if (demo) {
    const n = $("demo-notice");
    n.hidden = false;
    n.innerHTML = isEmbedded()
      ? "<strong>Dati di esempio.</strong> Per i dati reali servono l'accesso alla beta dell'API Civil Site Management (WorksManager Pro) e il Client ID dell'app registrata nella Developer Console."
      : "<strong>Dati di esempio.</strong> Fuori da Trimble Connect l'estensione mostra un cantiere dimostrativo.";
    try { link = JSON.parse(localStorage.getItem("tc-macchine-demo-link") ?? "null"); } catch { /* ignora */ }
  }
  if (isEmbedded() && !testLogin) {
    try {
      files = await connectProject();
      $("title").textContent = `Macchine in cantiere – ${files.projectName}`;
      link = await files.readLink().catch(() => null);
    } catch (e) { setStatus(`Errore di connessione a Trimble Connect: ${(e as Error).message}`, true); return; }
  }
  if (!demo && !smLoggedIn()) {
    $("login").hidden = false;
    showLink();
    setStatus("Accedi a WorksManager con il tuo Trimble ID per vedere le macchine.");
    return;
  }
  await refresh();
  setInterval(() => { if (link && (demo || smLoggedIn())) refresh(); }, 2 * 60 * 1000);
  void smLogout; // disponibile per un futuro pulsante "Esci"
}

start();
