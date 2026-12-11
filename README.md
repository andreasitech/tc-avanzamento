# Avanzamento lavori: estensione di progetto per Trimble Connect

Confronta l'avanzamento reale, ricavato dai rapportini giornalieri, con il cronoprogramma salvato. Funziona in coppia con:

- **Cronoprogramma dal modello** (`tc-cronoprogramma`): fornisce le attività, le quantità e le date previste (ultima versione nella cartella `Cronoprogramma`)
- **Rapportini di cantiere** (`tc-rapportini`): fornisce le quantità eseguite giorno per giorno (cartella `Rapportini/Dati`)

## Cosa mostra

- avanzamento reale contro previsto a oggi e data di fine lavori prevista, ricalcolata con il ritmo reale
- Gantt previsto e reale: barra del piano, parte eseguita, previsione per la parte da fare, ritardo di ogni attività
- curva di avanzamento pianificata contro reale (pesata sulla durata delle attività)
- attività in ritardo
- produttività reali per lavorazione confrontate con quelle del cronoprogramma
- presenze per impresa, persone in cantiere al giorno, ore perse per causa
- calendario dei rapportini (approvati, inviati, bozze, giorni mancanti)
- lavorazioni registrate fuori programma
- esportazione Excel del giornale di cantiere (giornale, lavorazioni, maestranze, avanzamento)

## Come si calcola

- un'attività è **completata** quando la quantità registrata raggiunge quella prevista, oppure quando un rapportino la segna al 100%
- per le attività **in corso** la fine si prevede con il ritmo reale (quantità per giorno lavorato); per quelle **non iniziate** si parte dopo i predecessori, non prima di oggi, con la durata del piano
- giorni lavorativi dal lunedì al venerdì, festività non considerate

## Installazione

Trimble Connect for Browser → progetto → Impostazioni → Estensioni → aggiungi `https://andreasitech.github.io/tc-avanzamento/manifest.json`.

Fuori da Trimble Connect la pagina mostra un cantiere di esempio.

## Sviluppo

```bash
npm install
npm run dev
npm run build
```

---

# Macchine (dati WorksManager)

Seconda estensione di progetto in questo repository: `https://andreasitech.github.io/tc-avanzamento/macchine/manifest.json`.

Usa l'API **Trimble Civil Site Management** (BETA, su invito, serve WorksManager Pro), base `https://cloud.api.trimble.com/site-management/v1`, scope `site-management`:

- collegamento del cantiere Trimble Connect a un progetto WorksManager, salvato nel progetto in `Macchine/Collegamento WorksManager.json` (lo leggono anche i rapportini)
- mappa con l'ultima posizione trasmessa da ogni dispositivo (OpenStreetMap)
- stato delle trasmissioni: ultima ora, oggi, senza segnale da più di un giorno
- design assegnati a ogni dispositivo e **controllo delle versioni**: segnala quando lo stesso design è caricato in versioni diverse
- aggiornamento automatico ogni 2 minuti

Limiti dell'API: solo l'ultima posizione (niente storico), niente ore macchina né dati di produzione.

## Accesso

App separata nella Developer Console (End-User App, prodotto *Civil Site Management*): ogni app può avere un solo prodotto API. Client ID in `src/sm/auth.ts` (`SM_CLIENT_ID`, vuoto = dati di esempio). Redirect URI: `https://andreasitech.github.io/tc-avanzamento/worksmanager-callback.html`, unica per l'estensione (accesso in popup) e per l'app dei rapportini (accesso con redirect). Il token vale per tutte le app su andreasitech.github.io.

Codice: `macchine/`, `src/macchine/`, `src/sm/` (copiato anche in tc-rapportini).
