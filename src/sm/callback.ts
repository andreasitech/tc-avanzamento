// Pagina di ritorno da Trimble ID per l'accesso a WorksManager (vedi auth.ts).
// - Accesso da popup (estensioni in Trimble Connect): il codice torna alla finestra che ha aperto il login,
//   che completa l'accesso con i propri dati PKCE.
// - Accesso con redirect (app dei rapportini): si completa qui e si torna alla pagina di partenza.
import { smCompleteLogin, smPendingRedirect } from "./auth";

const msg = document.getElementById("msg")!;
const url = new URL(location.href);
const state = url.searchParams.get("state");
const code = url.searchParams.get("code");
const error = url.searchParams.get("error_description") ?? url.searchParams.get("error");

function fail(text: string, back?: string) {
  msg.className = "error";
  msg.textContent = `Accesso a WorksManager non riuscito: ${text}`;
  if (back) {
    const a = document.createElement("a");
    a.href = back;
    a.textContent = "Torna all'app";
    msg.append(document.createElement("br"), a);
  }
}

if (smPendingRedirect(state)) {
  smCompleteLogin().then(({ returnTo }) => {
    msg.textContent = "Accesso completato, ritorno all'app…";
    location.replace(returnTo || "../tc-rapportini/");
  }).catch((e: Error & { back?: { returnTo: string } | null }) => fail(e.message, e.back?.returnTo));
} else if (window.opener && state?.startsWith("p.")) {
  window.opener.postMessage({ type: "tc-sitemgmt-code", state, code, error }, location.origin);
  if (error) fail(error);
  else {
    msg.textContent = "Accesso completato. Questa finestra si chiude da sola.";
    setTimeout(() => window.close(), 600);
  }
} else if (error) {
  fail(error);
} else {
  fail("la finestra di accesso ha perso il collegamento con Trimble Connect. Chiudi questa finestra e riprova; se si ripete, segnalalo.");
}
