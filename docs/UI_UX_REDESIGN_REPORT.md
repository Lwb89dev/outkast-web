# Report del redesign — Project Underground Glass

Branch: `feat/underground-glass-redesign` (punto di partenza: branch `baseline-codex-snapshot`). Nessun deploy, nessun merge sul ramo principale, nessuna chiamata a servizi esterni oltre ai relay già configurati dall'utente.

Documenti collegati: [design system](UNDERGROUND_GLASS_DESIGN_SYSTEM.md) · [analisi di Nostrich](NOSTRICH_UX_ANALYSIS.md) · [passaggio di consegne di Codex](CODEX_FUNCTIONAL_HANDOFF.md) · screenshot in `docs/screenshots/before` (32) e `docs/screenshots/after` (52).

## 1. Cosa è cambiato

**Identità e sistema** — `src/styles/` riscritto in sei fogli (tokens, base, shell, feed, social, pages): vetro fumé, brace `#FF6338`, cinque livelli di elevazione con equivalente opaco, Geist + Space Grotesk self-hosted, temi scuro/chiaro/OLED/sistema, densità, movimento e trasparenza regolabili. Applicazione del tema prima del primo paint (`public/theme-init.js`).

**Shell** — rail flottante comprimibile, header sticky traslucido con indicatore animato dei tab, dock mobile, **Orbit** contestuale con dati reali (hashtag, persone attive, partecipanti al thread, relay), Orbit nascondibile.

**Feed e note** — feed editoriale aperto, composer a pillola, note con avatar, badge NIP-05 personalizzabile, gallerie e **lightbox**, citazioni, contenuti sensibili sfocati e inerti, thread con guida visiva.

**Pagine** — notifiche stabili (chip di filtro, icone per tipo, riga intera cliccabile), messaggi stile Nostrich (avatar + ultimo messaggio), articoli con Seguiti/Rete di fiducia/Globale (iniziale Seguiti), community "da subreddit", profilo con tutti i campi, ricerca avanzata con pannello restilizzato, relay con stato di connessione, impostazioni in sette schede.

**Ricerca globale** — palette `Ctrl/Cmd+K` con risultati locali, recenti e nessuna rete durante la digitazione.

## 2. I 13 punti funzionali

| # | Richiesta | Stato | Come è verificato |
| --- | --- | --- | --- |
| 1 | Le notifiche non "ballano" in apertura | Fatto | e2e: righe ferme mentre arriva una nuova notifica (pillola ad altezza zero) |
| 2 | Mai npub in vista, nemmeno nel login | Fatto, incluso il dialogo zap (mostrava la chiave: corretto) | e2e su feed, notifiche, profilo, inbox, login e zap; `stress-check` a sei larghezze |
| 3 | Via "Apri profilo" dall'hover dell'avatar | Fatto | e2e |
| 4 | Foto profilo in feed e profili | Fatto (predefinito attivo; Privacy → interruttore) | e2e |
| 5 | Media Blossom automatici; sensibili sfocati | Fatto, con interruttore "Carica le immagini delle note" | e2e + unit (spento → link) |
| 6 | Inbox da Messaggi con avatar e anteprima (NIP-17) | Fatto | e2e |
| 7 | Ricerca avanzata stile Twitter | Motore di Codex (unit test suoi), pannello restilizzato da me | unit; non c'è un e2e dedicato a ogni operatore |
| 8 | Articoli Seguiti / WoT / Globale | Fatto | e2e |
| 9 | Via il pulsante Sondaggi, sondaggi nel feed | Fatto | e2e |
| 10 | Community come subreddit | Fatto | e2e + screenshot |
| 11 | Profilo completo | Fatto, anche con campi ostili | e2e + `stress-check` |
| 12 | Impostazioni con tutte le voci di Nostrich | Fatto per le voci applicabili (vedi [analisi](NOSTRICH_UX_ANALYSIS.md)) | e2e: il test CSP visita ogni scheda; ricarica e persistenza testate per il badge |
| 13 | Badge NIP-05 personalizzabile | Fatto, persiste dopo il ricaricamento | e2e |

Punti di integrazione lasciati da Codex e ora collegati: `includeNotification()` nella policy notifiche; `messagesPage.reset()` al cambio di identità; importo e preset di `zapDefaults()` nel dialogo zap; `preferredMediaServer()` nel composer; visibilità dei segnalibri (locale/privata/pubblica) tramite `bookmark-manager`.

## 3. Accessibilità

- Axe (`wcag2a/aa`, `wcag21aa`) nei test e2e: zero violazioni. Ne ha trovata una vera (`button-name` sul pulsante del signer remoto in mobile), corretta con `aria-label`.
- Focus visibile, tastiera completa, ruoli corretti su palette, filtri e gruppi segmentati; dialoghi che restituiscono il focus.
- Layout senza scorrimento orizzontale da 320 a 2560 px (`stress-check`, e2e su 320/390/768/1024/1200). Un test ha anche intercettato una regressione dell'ultimo momento: la nuova lista relay sforava di 23 px a 320 px; corretta.
- **Non** è stato fatto un test con uno screen reader reale: la conformità WCAG 2.2 AA è verificata in automatico e a vista, non certificata.

## 4. Prestazioni (misure reali, non stime)

Benchmark `e2e/performance.spec.js`: 160 note consegnate in raffica, CPU rallentata 4×, Chromium. Tre esecuzioni per lato.

| | Prima (baseline Codex) | Dopo |
| --- | --- | --- |
| Mutazioni DOM nel feed | 352 · 360 · 356 | **282 · 278 · 286** (≈ −20 %) |
| Tempo bloccante (ms) | 83 · 56 · 53 | 87 · 108 · 142 |
| Task più lungo (ms) | 72 · 64 · 66 | 74 · 75 · 88 |
| Frame più lungo (ms) | 250 · 267 · 250 | 267 · 283 · 300 |

Lettura onesta: il feed aggiorna meno DOM, ma i task lunghi sono **leggermente peggiori** (+ circa 10–30 ms sul più lungo, più tempo bloccante), coerente con una pagina più ricca di stili e markup per nota. Le soglie del test (< 1600 mutazioni, < 1000 ms) sono rispettate con ampio margine. Non è stata fatta una misura di Lighthouse/CLS/INP su dispositivo reale.

Dimensioni della build (non compresse / gzip):

| | Prima | Dopo |
| --- | --- | --- |
| CSS | 35 KiB / 8 KiB | 83 KiB / 16 KiB |
| JavaScript principale | 546 KiB / 192 KiB | 622 KiB / 216 KiB |
| Font | 572 KiB (Ubuntu Sans) | 132 KiB (Geist + Space Grotesk, a sottoinsiemi) |

Il crescere di CSS e JS è reale (palette, lightbox, Orbit, impostazioni, nuovi temi). Il risparmio sui font compensa in parte, ed è maggiore per chi usa solo latino perché il browser scarica solo i sottoinsiemi necessari.

Correzione prestazionale trovata durante i test: le animazioni dei menu erano dichiarate su `<details>` chiusi, che non vengono renderizzati, e creavano un'animazione pendente per ogni nota (e facevano bloccare i test). Ora sono limitate a `details[open]`.

## 5. Sicurezza: cosa è stato cercato e cosa è emerso

Ricerca fatta da più prospettive: contenuti ostili nel feed e nei profili, spoofing visivo, fughe di rete, CSP, privilegi del DOM, stato condiviso tra identità, flussi di denaro.

**Problemi trovati e corretti**

1. *Spoofing di nomi con caratteri bidi, a larghezza zero e di riempimento* → `cleanName()` li rimuove (conserva U+200D per le emoji composte); fallback "Utente Nostr". Unit test.
2. *La palette risolveva il NIP-05 a ogni tasto*, rivelando a terzi domini digitati a metà → rimosso: nessuna richiesta durante la digitazione; test che lo verifica.
3. *Lightbox con URL non validati* → filtra tutto ciò che non è un URL di rete pubblico (`publicNetworkUrl`).
4. *Dialogo zap con chiave in chiaro* → ora il nome del destinatario.
5. *Blocchi sensibili molto alti* → limitati in altezza (`max-height: min(60vh, 360px)`), per impedire che un contenuto ostile monopolizzi la pagina.
6. *Flash del tema e script inline* → script classico esterno same-origin, compatibile con la CSP.
7. *Anteprime di notifica con chiavi o markup* → solo testo semplice (`plainPreview`).
8. *Segnalibri privati* → il nuovo default di visibilità passa dal `bookmark-manager`: la modalità privata cifra con NIP-44 e non pubblica in chiaro; l'e2e controlla che l'evento non contenga l'id nei tag.

**Verificato senza trovare difetti**: nessun `innerHTML` con contenuto utente non sanificato nei nuovi componenti (e2e con persona ostile `mallory`); zero violazioni CSP su ogni pagina e scheda; nessuna richiesta verso `localhost`/IP privati dai contenuti; nessuna analitica, CDN o font esterni; nessun portafoglio custodial.

**Limiti residui (da conoscere)**

- Avatar e media usano `<img>` nativo (scelta di Codex per funzionare anche senza CORS): il browser può seguire i redirect e non limita i byte, e il server dell'immagine vede l'IP del lettore. Mitigazione: interruttori in Impostazioni → Privacy per avatar e immagini delle note.
- `frame-ancestors` non si può impostare con una CSP in `<meta>`: serve l'intestazione HTTP al deploy.
- Un nome che contiene letteralmente "✓ Verified" può somigliare al badge SVG; il badge reale compare solo dopo la verifica NIP-05.
- Le chiavi non sono mostrate, ma il pulsante "copia identità" mette la chiave negli appunti di sistema, come richiesto.

## 6. Test e regressioni

- Unit (`npm test`, build inclusa): **72/72**, compreso il test di parità dei cataloghi per 27 lingue e quelli nuovi di `tests/redesign.test.js`.
- E2E Playwright: **29/29** in Chromium. `e2e/redesign.spec.js` copre: nessuna chiave in vista, contenuti ostili inerti, notifiche stabili, palette, lightbox, sensibili/media, badge, inbox, sondaggi e community, articoli, hover card, tema pre-paint, zero violazioni CSP, dialogo zap, visibilità segnalibri.
- `scripts/stress-check.mjs`: contenuti ostili e lunghi a 320/390/768/1024/1440/2560 px — "no problems".
- `scripts/visual-capture.mjs`: 52 screenshot (desktop, laptop, tablet, mobile, chiaro, OLED, ospite, palette, lightbox, ogni pagina e scheda).

## 7. Lavoro di Codex e lavoro mio

- **Codex** (prima dell'interruzione): servizi (preferenze, schema impostazioni, policy notifiche, bookmark-manager, messaggistica NIP-17, ricerca avanzata), contenuti (markdown, media, sensibili), avatar remoti, hover card, badge NIP-05, poll card, e il primo giro di integrazione in `main.js`.
- **Io**: tutta la presentazione, il design system, Orbit, palette, lightbox, notifiche, impostazioni, community, relay, i test e2e, gli strumenti di cattura e di stress, la sicurezza descritta sopra, il collegamento dei punti di integrazione e l'interruttore media.

## 8. Limiti noti e lavoro rimasto

- **Traduzioni**: le stringhe nuove sono in italiano e inglese; le altre 25 lingue mostrano l'inglese finché non si rilancia `translate-catalogs.py` (richiede `ctranslate2` e `torch`, non installati qui). Il test di parità passa.
- **Font**: greco, CJK, arabo, ebraico, devanagari ecc. usano il font di sistema.
- Il test su screen reader reale e la misura su dispositivi fisici non sono stati eseguiti.
- La guida visiva del thread è accettabile ma migliorabile; "Voci attive" nell'Orbit resta vuoto quando tutte le persone attive sono già seguite o i loro profili non sono ancora noti.

## 9. Come portare il lavoro nell'app in produzione

La cartella `outkast.app` non è un repository git: il lavoro è in `outkast.app-glass`. Il diff completo è `git diff baseline-codex-snapshot..feat/underground-glass-redesign`. Prima di copiare qualcosa sopra la cartella viva: fare un backup, poi riportare i file e rieseguire `npm ci && npm test && npx playwright test`. Nulla è stato pubblicato né unito al ramo principale.
