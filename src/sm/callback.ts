// Pagina di ritorno da Trimble ID per l'accesso a WorksManager (vedi auth.ts)
import { smCompleteLogin } from "./auth";

const msg = document.getElementById("msg")!;
const tell = (ok: boolean, error?: string) => {
  try { window.opener?.postMessage({ type: "tc-sitemgmt", ok, error }, location.origin); } catch { /* finestra chiusa */ }
};

smCompleteLogin().then(({ mode, returnTo }) => {
  if (mode === "popup" && window.opener) {
    tell(true);
    msg.textContent = "Accesso completato. Puoi chiudere questa finestra.";
    setTimeout(() => window.close(), 400);
  } else {
    msg.textContent = "Accesso completato, ritorno all'app…";
    location.replace(returnTo || "../tc-rapportini/");
  }
}).catch((e: Error & { back?: { mode: string; returnTo: string } | null }) => {
  tell(false, e.message);
  msg.className = "error";
  msg.innerHTML = "";
  msg.append(`Accesso a WorksManager non riuscito: ${e.message}`);
  if (e.back?.mode === "redirect" && e.back.returnTo) {
    const a = document.createElement("a");
    a.href = e.back.returnTo;
    a.textContent = "Torna all'app";
    msg.append(document.createElement("br"), a);
  }
});
