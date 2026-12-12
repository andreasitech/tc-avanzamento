// Estensione di progetto "Macchine": dati WorksManager (API Civil Site Management) del cantiere.
import "../style.css";
import "./macchine.css";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { isEmbedded } from "../data";
import { smConfigured, smLoggedIn, smLoginPopup } from "../sm/auth";
import {
  deviceKind, deviceLabel, projectStatus, sm, statusLabel,
  type CompactionSummary, type CutfillDetails, type DeviceStatus, type ExportType, type PasscountSummary, type ReportType,
  type SmProject, type SmProjectDesign, type SmSurface,
} from "../sm/api";
import { demoExport, demoProjectDesigns, demoProjects, demoReport, demoStatus, demoSurfaces } from "../sm/demo";
import { designCheck, freshness, isToday, minutesAgo, relTime } from "../sm/status";
import { connectProject, type ProjectFiles, type WmLink } from "./tcfile";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const nf = (v: number, d = 1) => v.toLocaleString("it-IT", { maximumFractionDigits: d });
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
let projectDesigns: SmProjectDesign[] = [];
let surfaces: SmSurface[] = [];
let map: L.Map | null = null;
let layer: L.LayerGroup | null = null;

// ---------- schede ----------
function openTab(name: string) {
  document.querySelectorAll<HTMLButtonElement>("#tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
  document.querySelectorAll<HTMLElement>(".tab").forEach((t) => (t.hidden = t.id !== `tab-${name}`));
  if (name === "machines") setTimeout(() => map?.invalidateSize(), 50);
}

// ---------- macchine ----------
function renderMachines() {
  const st = [...status].sort((a, b) => minutesAgo(a.coords?.lastReportedAt) - minutesAgo(b.coords?.lastReportedAt));
  const fresh = st.filter((s) => freshness(s.coords?.lastReportedAt) === "fresh").length;
  const today = st.filter((s) => isToday(s.coords?.lastReportedAt)).length;
  const silent = st.filter((s) => minutesAgo(s.coords?.lastReportedAt) > 1440).length;
  const outdated = designCheck(st, projectDesigns).filter((d) => d.mismatch);
  $("kpis").innerHTML = [
    ["Dispositivi", String(st.length), `${st.filter((s) => s.machine).length} su macchine`, ""],
    ["Attivi oggi", String(today), `${fresh} nell'ultima ora`, today ? "good" : ""],
    ["Senza segnale da più di un giorno", String(silent), silent ? "da verificare" : "tutti recenti", silent ? "warn" : "good"],
    ["Design non aggiornati", String(outdated.length), outdated.length ? "macchine su una versione diversa da quella ufficiale" : "tutte sulla versione ufficiale", outdated.length ? "bad" : "good"],
  ].map(([l, v, s, k]) => `<div class="kpi ${k}"><span class="label">${l}</span><span class="value">${v}</span><span class="sub">${s}</span></div>`).join("");

  const official = new Map(projectDesigns.map((d) => [d.id, d.version]));
  $("devices").querySelector("tbody")!.innerHTML = st.map((s) => {
    const f = freshness(s.coords?.lastReportedAt);
    const c = s.coords;
    const m = s.machine;
    const makeModel = [m?.make, m?.model].filter(Boolean).join(" ");
    const gnss = [c?.correctionSource, c?.antennaType, c?.radioIntegrity != null ? `radio ${c.radioIntegrity}%` : ""].filter(Boolean).join(" · ");
    const pos = c && Number.isFinite(c.lat) && Number.isFinite(c.lon)
      ? `<br><span class="muted">${c.lat.toFixed(6)}, ${c.lon.toFixed(6)}${typeof c.ellipsoidalHeight === "number" ? ` · h ${c.ellipsoidalHeight.toFixed(2)} m` : ""}</span>` : "";
    return `<tr data-id="${esc(s.device.id)}" class="clickable">
      <td><i class="pin ${f}"></i><strong>${esc(statusLabel(s))}</strong>${statusLabel(s) !== deviceLabel(s.device) ? `<br><span class="muted small">${esc(deviceLabel(s.device))}</span>` : ""}</td>
      <td>${esc(m?.type ?? deviceKind(s.device))}${makeModel ? `<br><span class="muted small">${esc(makeModel)}</span>` : ""}<br><span class="muted small">${esc(s.device.appName ?? "")} ${esc(s.device.appVersion ?? "")}</span></td>
      <td>${esc(m?.operator || s.device.operatorName || "–")}${m?.attachment ? `<br><span class="muted small">${esc(m.attachment)}</span>` : ""}</td>
      <td class="${f === "old" || f === "none" ? "warn-text" : ""}">${relTime(c?.lastReportedAt)}</td>
      <td>${s.designs.map((d) => {
        const off = official.get(d.id);
        const old = off != null && d.version != null && String(off) !== String(d.version);
        return `${esc(d.name)} <span class="${old ? "bad" : "muted"}">v${esc(d.version ?? "?")}${old ? ` (ufficiale v${esc(off)})` : ""}</span>`;
      }).join("<br>") || '<span class="muted">nessuno</span>'}</td>
      <td class="small">${esc(gnss || "–")}${pos}${hw(s)}</td>
    </tr>`;
  }).join("") || `<tr><td colspan="6" class="muted">Nessun dispositivo assegnato a questo progetto WorksManager.</td></tr>`;
  renderMap(st);
}

/** Stato del dispositivo: batteria, temperatura, uso degli automatismi, sensori collegati */
function hw(s: DeviceStatus): string {
  const d = s.device;
  const parts: string[] = [];
  if (typeof d.batteryPercent === "number") parts.push(`<span class="${d.batteryPercent < 20 ? "bad" : ""}">batteria ${d.batteryPercent}%</span>`);
  if (typeof d.internalTemp === "number") parts.push(`${d.internalTemp} °C`);
  // il rapporto non dipende dall'unità di misura dei tempi, che l'API non dichiara
  if (typeof d.totalAutomaticsTime === "number" && typeof d.totalAppTime === "number" && d.totalAppTime > 0)
    parts.push(`automatismi ${nf(Math.min(100, (d.totalAutomaticsTime / d.totalAppTime) * 100), 0)}% del tempo`);
  const conn = (d.connectedDevices ?? []).map((c) => [c.name || c.model, c.location].filter(Boolean).join(" ")).filter(Boolean);
  const line = parts.join(" · ");
  return (line ? `<br><span class="muted">${line}</span>` : "") +
    (conn.length ? `<br><span class="muted" title="${esc(conn.join(", "))}">${conn.length} sensori collegati</span>` : "");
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
  for (const s of withPos) {
    const c = s.coords!;
    L.marker([c.lat, c.lon], {
      icon: L.divIcon({ className: "", html: `<div class="map-pin ${freshness(c.lastReportedAt)}"><span>${esc(statusLabel(s))}</span></div>`, iconSize: [0, 0] }),
      title: statusLabel(s),
    }).bindPopup(`<strong>${esc(statusLabel(s))}</strong><br>${esc(s.machine?.type ?? deviceKind(s.device))}<br>Ultima trasmissione: ${relTime(c.lastReportedAt)}` +
      (s.machine?.operator ? `<br>Operatore: ${esc(s.machine.operator)}` : "") +
      (s.designs.length ? `<br>Design: ${s.designs.map((d) => `${esc(d.name)} v${esc(d.version ?? "?")}`).join(", ")}` : "")).addTo(layer!);
    pts.push([c.lat, c.lon]);
  }
  $("map-hint").textContent = `${pts.length} dispositivi sulla mappa`;
  map.fitBounds(L.latLngBounds(pts).pad(0.25), { maxZoom: 18 });
  setTimeout(() => map?.invalidateSize(), 50);
}

function zoomTo(id: string) {
  const s = status.find((x) => x.device.id === id);
  if (!s?.coords || !Number.isFinite(s.coords.lat) || !map) return;
  map.setView([s.coords.lat, s.coords.lon], 18);
  layer?.eachLayer((l) => { const m = l as L.Marker; if (m.options.title === statusLabel(s)) m.openPopup(); });
  $("map").scrollIntoView({ behavior: "smooth", block: "center" });
}

// ---------- design ----------
function renderDesigns() {
  const checks = designCheck(status, projectDesigns);
  $("designs-note").textContent = projectDesigns.length
    ? "Versione ufficiale = ultima versione del design nel progetto WorksManager. In rosso le macchine che lavorano su una versione diversa."
    : "Il progetto WorksManager non ha restituito l'elenco dei design: la versione di riferimento è la più alta caricata sulle macchine.";
  $("designs").innerHTML = checks.length ? checks.map((d) => `
    <div class="design ${d.mismatch ? "mismatch" : ""}">
      <div class="design-head">
        <strong>${esc(d.name)}</strong>
        <span class="tag ${d.mismatch ? "bad" : d.devices.length ? "good" : ""}">${d.mismatch ? "macchine da aggiornare" : d.devices.length ? "allineato" : "non caricato su nessuna macchina"}</span>
        <span class="muted small">versione ${d.officialFromProject ? "ufficiale" : "più alta in uso"}: <strong>v${esc(d.official)}</strong>${d.status && d.status !== "ACTIVE" ? ` · ${esc(d.status.toLowerCase())}` : ""}</span>
      </div>
      ${(() => { const pd = projectDesigns.find((x) => x.id === d.id); if (!pd) return "";
        const failed = /FAIL/i.test(pd.publishStatus ?? "");
        const busy = /PROGRESS|QUEUED|NOT_STARTED|RETRYING/i.test(pd.publishStatus ?? "");
        return [pd.designType ? `<span class="muted small">tipo ${esc(pd.designType)}</span>` : "",
          failed ? `<span class="tag bad">pubblicazione non riuscita</span>` : busy ? `<span class="tag">pubblicazione in corso</span>` : ""].filter(Boolean).join(" "); })()}
      ${d.versionComment || d.lastModifiedAt ? `<p class="muted small">${d.versionComment ? `«${esc(d.versionComment)}»` : ""}${d.lastModifiedAt ? ` · modificato ${relTime(d.lastModifiedAt)}${d.lastModifiedBy ? ` da ${esc(d.lastModifiedBy)}` : ""}` : ""}</p>` : ""}
      ${d.devices.length ? `<ul>${d.devices.map((x) => `<li class="${x.outdated ? "bad" : ""}">${esc(x.label)}: v${esc(x.v)}${x.outdated ? ` → da aggiornare a v${esc(d.official)}` : ""}</li>`).join("")}</ul>` : ""}
    </div>`).join("") : `<p class="muted">Nessun design nel progetto.</p>`;
}

// ---------- produzione ----------
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function setPeriod(p: string) {
  const today = new Date();
  const from = new Date(today);
  if (p === "yesterday") { from.setDate(from.getDate() - 1); today.setDate(today.getDate() - 1); }
  else if (p === "7") from.setDate(from.getDate() - 6);
  else if (p === "30") from.setDate(from.getDate() - 29);
  $<HTMLInputElement>("p-start").value = p === "all" ? "" : iso(from);
  $<HTMLInputElement>("p-end").value = p === "all" ? "" : iso(today);
  document.querySelectorAll<HTMLButtonElement>("[data-period]").forEach((b) => b.classList.toggle("on", b.dataset.period === p));
}
/** Periodo in ISO per l'API: dall'inizio del primo giorno alla fine dell'ultimo (ora locale) */
function period() {
  const s = $<HTMLInputElement>("p-start").value, e = $<HTMLInputElement>("p-end").value;
  return {
    start: s ? new Date(`${s}T00:00:00`).toISOString() : undefined,
    end: e ? new Date(`${e}T23:59:59`).toISOString() : undefined,
    label: s || e ? `${s ? new Date(`${s}T12:00:00`).toLocaleDateString("it-IT") : "inizio"} – ${e ? new Date(`${e}T12:00:00`).toLocaleDateString("it-IT") : "oggi"}` : "tutto il periodo",
  };
}

function renderSurfaces() {
  const design = surfaces.filter((s) => !s.type || /DESIGN/i.test(s.type));
  $("surface").innerHTML = `<option value="">— nessuna (salta scavo/riporto) —</option>` +
    design.map((s) => `<option value="${esc(s.id)}">${esc(s.fileName ?? s.id)}</option>`).join("");
}

const bar = (less: number, eq: number, more: number) => `
  <div class="stack" title="sotto ${nf(less)}% · a target ${nf(eq)}% · sopra ${nf(more)}%">
    <i class="less" style="width:${less}%"></i><i class="eq" style="width:${eq}%"></i><i class="more" style="width:${more}%"></i>
  </div>
  <div class="stack-legend"><span><i class="less"></i>sotto ${nf(less)}%</span><span><i class="eq"></i>a target ${nf(eq)}%</span><span><i class="more"></i>sopra ${nf(more)}%</span></div>`;

const CUT_BANDS = ["≥ 20 cm di scavo", "10–20 cm di scavo", "5–10 cm di scavo", "in quota (±5 cm)", "5–10 cm di riporto", "10–20 cm di riporto", "≥ 20 cm di riporto"];

function reportCard(type: ReportType, data: PasscountSummary | CompactionSummary | CutfillDetails | null | Error | "wait", waitS = 0): string {
  const title = { passcountSummary: "Numero di passate", mdpSummary: "Compattazione MDP", cmvSummary: "Compattazione CMV", cutfillDetails: "Scavo e riporto rispetto al progetto" }[type];
  let body = "";
  if (data === "wait") body = `<p class="muted">Calcolo in corso${waitS ? ` (${waitS} s)` : ""}…</p>`;
  else if (data instanceof Error) body = `<p class="error">${esc(data.message)}</p>`;
  else if (!data) body = `<p class="muted">Nessun dato per il periodo${type === "mdpSummary" || type === "cmvSummary" ? " (serve un rullo con il sensore di compattazione)" : ""}.</p>`;
  else if (type === "passcountSummary") {
    const d = data as PasscountSummary;
    const t = d.passCountTarget;
    body = `<p><strong>${nf(d.totalAreaCoveredSqMeters, 0)} m²</strong> coperti · obiettivo ${t.minPassCountMachineTarget === t.maxPassCountMachineTarget ? t.minPassCountMachineTarget : `${t.minPassCountMachineTarget}–${t.maxPassCountMachineTarget}`} passate${t.targetVaries ? " (variabile)" : ""}</p>` + bar(d.percentLessThanTarget, d.percentEqualsTarget, d.percentGreaterThanTarget);
  } else if (type === "cutfillDetails") {
    const p = (data as CutfillDetails).percents;
    const max = Math.max(1, ...p);
    body = `<div class="cutfill">${CUT_BANDS.map((b, i) => `<div class="cf-row"><span>${b}</span><i class="cf-${i}" style="width:${((p[i] ?? 0) / max) * 100}%"></i><b>${nf(p[i] ?? 0)}%</b></div>`).join("")}</div>`;
  } else {
    const d = data as CompactionSummary;
    const tg = (d as unknown as { target?: Record<string, unknown> }).target;
    const tv = tg ? (tg.cmvMachineTarget ?? tg.mdpMachineTarget) : undefined;
    body = `<p><strong>${nf(d.totalAreaCoveredSqMeters, 0)} m²</strong> coperti${typeof tv === "number" ? ` · obiettivo ${nf(tv)}${tg?.targetVaries ? " (variabile)" : ""}` : ""} · valori tra ${nf(d.minPercent)}% e ${nf(d.maxPercent)}% dell'obiettivo</p>` + bar(d.percentLessThanTarget, d.percentEqualsTarget, d.percentGreaterThanTarget);
  }
  return `<div class="report" data-type="${type}"><h3>${title}</h3>${body}</div>`;
}

async function runReports() {
  if (!link) return;
  const p = period();
  const surfaceId = $<HTMLSelectElement>("surface").value || undefined;
  const types: ReportType[] = ["passcountSummary", "cmvSummary", "mdpSummary", ...(surfaceId ? ["cutfillDetails" as ReportType] : [])];
  const box = $("reports");
  box.innerHTML = `<p class="muted small">Periodo: ${esc(p.label)}</p>` + types.map((t) => reportCard(t, "wait")).join("");
  const btn = $<HTMLButtonElement>("run-reports");
  btn.disabled = true;
  await Promise.all(types.map(async (t) => {
    const slot = () => box.querySelector<HTMLElement>(`.report[data-type="${t}"]`)!;
    try {
      const data = demo ? await demoReport(t)
        : await sm.report(link!.wmProjectId, t, { start: p.start, end: p.end, surfaceId: t === "cutfillDetails" ? surfaceId : undefined },
          (s) => { slot().outerHTML = reportCard(t, "wait", s); });
      slot().outerHTML = reportCard(t, data);
    } catch (e) {
      console.error("[macchine] report", t, e);
      slot().outerHTML = reportCard(t, e as Error);
    }
  }));
  btn.disabled = false;
}

async function runExport() {
  if (!link) return;
  const p = period();
  const type = $<HTMLSelectElement>("export-type").value as ExportType;
  const label = $<HTMLSelectElement>("export-type").selectedOptions[0].textContent ?? type;
  const row = document.createElement("div");
  row.className = "export-row";
  row.innerHTML = `<span><strong>${esc(label)}</strong> · ${esc(p.label)}</span><span class="muted">Generazione in corso…</span>`;
  $("exports").prepend(row);
  try {
    const { blob, name } = demo ? await demoExport(type)
      : await sm.exportFile(link.wmProjectId, type, { start: p.start, end: p.end }, (s) => { row.lastElementChild!.textContent = `Generazione in corso (${s} s)…`; });
    const fileName = `${type} ${$<HTMLInputElement>("p-start").value || "inizio"}_${$<HTMLInputElement>("p-end").value || "oggi"} – ${name}`;
    const url = URL.createObjectURL(blob);
    const size = blob.size >= 1024 * 1024 ? `${nf(blob.size / 1024 / 1024, 1)} MB` : `${nf(Math.max(1, blob.size / 1024), 0)} KB`;
    row.lastElementChild!.innerHTML = `${size} · <a href="${url}" download="${esc(fileName)}">Scarica</a>` +
      (files ? ` · <button type="button" class="link" data-save>Salva nel progetto</button>` : "");
    row.querySelector("[data-save]")?.addEventListener("click", async (e) => {
      const b = e.target as HTMLButtonElement;
      b.disabled = true;
      b.textContent = "Salvataggio…";
      try { await files!.saveFile("Esportazioni", fileName, blob); b.outerHTML = `<span class="good">salvato in Macchine/Esportazioni</span>`; }
      catch (err) { b.disabled = false; b.textContent = "Salva nel progetto"; setStatus(`Salvataggio non riuscito: ${(err as Error).message}`, true); }
    });
  } catch (e) {
    console.error("[macchine] export", e);
    row.lastElementChild!.innerHTML = `<span class="error">${esc((e as Error).message)}</span>`;
  }
}

// ---------- caricamento ----------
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
        await refresh(true);
      } catch (e) { setStatus(`Collegamento non salvato: ${(e as Error).message}`, true); }
    };
  } catch (e) { handleError(e); }
}

function showLink() {
  $("link-info").textContent = link ? `Collegato a «${link.wmProjectName}»` : "";
  $("change-link").hidden = !link;
}

async function refresh(full = false) {
  showLink();
  if (!link) return showSetup();
  setStatus("Lettura delle macchine…");
  try {
    if (demo) {
      status = demoStatus();
      projectDesigns = demoProjectDesigns();
      if (full || !surfaces.length) surfaces = demoSurfaces();
    } else {
      const [st, des, srf] = await Promise.all([
        projectStatus(link.wmProjectId, (d, t) => setStatus(`Lettura delle macchine… ${d} di ${t}`)),
        sm.projectDesigns(link.wmProjectId).catch((e) => { console.warn("[macchine] design", e); return [] as SmProjectDesign[]; }),
        full || !surfaces.length ? sm.surfaces(link.wmProjectId).catch((e) => { console.warn("[macchine] superfici", e); return [] as SmSurface[]; }) : Promise.resolve(surfaces),
      ]);
      status = st;
      projectDesigns = des;
      surfaces = srf;
      if (des[0]) console.info("[macchine] esempio di design del progetto", JSON.stringify(des[0]));
    }
    $("tabs").hidden = false;
    if (document.querySelectorAll(".tab:not([hidden])").length === 0) openTab("machines");
    renderMachines();
    renderDesigns();
    renderSurfaces();
    setStatus(`${status.length} dispositivi · ${projectDesigns.length} design · aggiornato alle ${new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}${demo ? " · dati di esempio" : ""}`);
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
  $("refresh").onclick = () => refresh(true);
  $("change-link").onclick = () => showSetup();
  $("login").onclick = async () => {
    try {
      await smLoginPopup();
      $("login").hidden = true;
      setStatus("Accesso a WorksManager riuscito.");
      await (link ? refresh(true) : showSetup());
    } catch (e) { setStatus(`Accesso non riuscito: ${(e as Error).message}`, true); }
  };
  document.querySelectorAll<HTMLButtonElement>("#tabs button").forEach((b) => b.addEventListener("click", () => openTab(b.dataset.tab!)));
  $("devices").addEventListener("click", (e) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>("tr[data-id]")?.dataset.id;
    if (id) zoomTo(id);
  });
  document.querySelectorAll<HTMLButtonElement>("[data-period]").forEach((b) => b.addEventListener("click", () => setPeriod(b.dataset.period!)));
  ["p-start", "p-end"].forEach((id) => $(id).addEventListener("change", () => document.querySelectorAll("[data-period]").forEach((b) => b.classList.remove("on"))));
  setPeriod("7");
  $("run-reports").onclick = () => runReports();
  $("run-export").onclick = () => runExport();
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
  await refresh(true);
  // le macchine si aggiornano da sole; report ed esportazioni solo su richiesta
  setInterval(() => { if (link && (demo || smLoggedIn()) && !$("tab-machines").hidden) refresh(false); }, 2 * 60 * 1000);
}

start();
