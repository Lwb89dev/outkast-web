# Direzione tecnica di OUTKAST web

## Riferimento Jumble

Lettura del repository https://github.com/CodyTseng/jumble: rotte primarie in `src/routes/primary.tsx`, servizi in `src/services/`, utility in `src/lib/` e componenti in `src/components/`.

Adottiamo i principi di esplorazione dei relay e separazione della logica di protocollo dalle viste. La bozza resta JavaScript/Vite; una migrazione a React/TypeScript va valutata come intervento dedicato. Non importiamo automaticamente il catalogo di dipendenze, i servizi remoti preconfigurati o le integrazioni Android/Electron di Jumble.

## Struttura corrente

- `src/app/main.js`: bootstrap e viste principali; coordina signer, directory relay e pubblicazione.
- `src/app/social-pages.js`: sezioni e flussi di articoli, sondaggi e community, con sottoscrizioni chiuse quando cambia pagina.
- `src/services/social-content.js`: costruzione e validazione degli eventi, versioni degli articoli, conteggi dei voti e controllo dei moderatori.
- `src/services/remote-signer.js`: trasporto NIP-46 su un pool distinto, pairing verificato dalla libreria nostr-tools, scadenza e cancellazione della sessione.
- `src/services/signer.js`: adattatore comune per firma e cifratura; confronto fra hash richiesto e firmato, tipi consentiti e controllo della generazione della sessione.
- `src/app/login-dialog.js`: collegamento remoto esplicito, senza navigazione automatica agli URL di autorizzazione.
- `src/services/private-lists.js` e `src/app/list-dialog.js`: lettura legacy NIP-04, nuove modifiche NIP-44, gestione separata dei contenuti pubblici e privati e controllo delle versioni.
- `src/lib/safe-url.js` e `src/lib/markdown.js`: URL validati con parser, Markdown senza HTML o immagini automatiche, sanitizzazione DOMPurify.
- `src/services/messaging.js`: inbox, cifratura tramite estensione, validazione dei messaggi e ciclo di vita della sessione.
- `src/app/composer.js`: composer condiviso, ripristino delle bozze e upload senza dipendere dal ciclo di rendering delle pagine.
- `src/services/drafts.js`: serializzazione delle bozze per identità e costruzione dei tag delle note.
- `src/services/blossom.js`: hash del file, autorizzazione limitata e upload pubblico.
- `src/services/relay-directory.js`: discovery NIP-65 e selezione delle destinazioni; numero di relay limitato per evitare connessioni eccessive.
- `src/services/zaps.js` e `invoices.js`: fatture zap e verifiche su importo, scadenza e hash.
- `src/services/event-store.js`: cache comune degli eventi, versioni sostituibili, tombstone NIP-09 legate all’autore e recupero delle cancellazioni di eventi conosciuti.
- `src/services/note-stats.js`: aggregazione delle interazioni ricevute e stato personale, rispettando le cancellazioni.
- `src/services/thread.js`: caricamento di antenati, radice e risposte, con rilevamento dei riferimenti mancanti e protezione dai cicli.
- `src/services/pager.js`: cursori indipendenti per relay, confini inclusivi, deduplicazione e ripetizione degli errori di lettura.
- `src/services/notification-state.js`: stato letto/non letto separato per identità.
- `src/services/profile-discovery.js`: lookup NIP-05, verifica della corrispondenza con la chiave e ricerca dei metadati.
- `src/services/publisher.js`: esiti per singolo relay e ripetizione dello stesso evento solo sulle destinazioni mancanti.
- `src/services/relay-access.js`: approvazione NIP-42 per identità e relay; nessuna autorizzazione automatica dei relay sconosciuti.
- `src/services/zap-receipts.js`: verifica dei ricevuti, esclusione dei dati non verificabili e deduplicazione per payment hash.
- `scripts/build.mjs` e `public/sw.js`: build Vite e cache offline dei soli file statici, con revisione derivata dalla build.
- `src/services/nwc.js`: connessione separata dal signer dell'identità, negoziazione della cifratura e richieste al wallet.
- `src/lib/content.js`: rendering sicuro di testo e link.
- `src/lib/lists.js`: fusione delle liste senza perdere tag sconosciuti o contenuti privati.
- `src/lib/routes.js`: URL interni, validazione delle rotte.
- `tests/`: protocollo, protezione da impersonazione, cambio sessione e flussi DOM con relay simulati.

Il server distribuisce file statici. Le chiavi delle identità restano nell’estensione o nel signer remoto. La chiave locale temporanea NIP-46 è destinata solo al trasporto ed è cancellata al logout; non sono supportati import o login con nsec. Il token NWC e i messaggi decifrati non vengono scritti in localStorage. Segnalibri e silenziati pubblici/locali sono separati per identità. Le parti private decifrate non vengono scritte in localStorage. Le bozze dei contenuti destinati alla pubblicazione e i relay locali sono memorizzati nel browser.

## Prossime separazioni

1. Estendere la cache pubblica in memoria con IndexedDB, senza riversarvi dati privati.
2. Ridurre ulteriormente le sottoscrizioni sovrapposte e rendere configurabili i limiti delle connessioni.
3. Ottimizzare il rendering del feed conservando scroll e riproduzione dei media durante gli aggiornamenti.
4. Pagine indipendenti e componenti condivisi per note, composer e profili.
5. Verifiche di interoperabilità secondo TESTING.md prima del rilascio.

## Copertura funzionale da Jumble

La base copre note brevi, seguiti, ricerca, profili, notifiche, chat individuali, segnalibri e relay. Il composer supporta ora allegati e citazioni e il flusso Lightning prepara zap per un destinatario. Articoli, sondaggi, community e liste cifrate hanno ora flussi funzionali dedicati e test. Sono ora integrati storici paginati, annullamento delle interazioni, ricevute zap validate e autorizzazioni selettive dei relay. Restano le prove di interoperabilità con browser, signer e relay reali. Le live sono deliberatamente escluse. Il confronto con Jumble è una guida alla copertura, non una dichiarazione di parità.

Le integrazioni esterne devono avere codice verificabile e configurazione esplicita. Traduzioni eventualmente tramite LibreTranslate autogestibile; nessuna dipendenza da Google Translate, Firebase, Google Fonts o Play Services.

## Interfaccia web

`src/ui/shell.js` definisce destinazioni, shell responsive e azioni delle note. `src/ui/icons.js` importa solo le icone Lucide utilizzate; le etichette dinamiche restano testo DOM. `src/ui/interface.js` gestisce Orbit nativo, tema locale, nomi accessibili dei campi, pulsanti e animazioni JavaScript; non richiede firme o chiamate di rete. Il modulo applica gli stessi controlli anche alle pagine e ai dialoghi creati in modo asincrono.

`src/ui/feed.js` riconcilia le note per ID e markup generato. Conserva gli elementi DOM invariati quando arrivano nuovi eventi; le note modificate, eliminate o escluse dai filtri vengono aggiornate o rimosse. Il renderer del contenuto e la policy URL restano la barriera per i contenuti non attendibili.

I fogli di stile stanno in `src/styles/` (tokens, base, shell, feed, social, pages): i token semantici sono in `tokens.css`; il dock mobile compare sotto 850 px e la colonna Orbit da 1200 px. I font (Geist, Space Grotesk) sono locali e inclusi nella shell offline. Il tema non conserva dati dell’identità. Le animazioni usano la Web Animations API, senza script inline e senza deroghe alla CSP.

## Profili, fiducia e policy relay

- `profiles.js` raccoglie le richieste kind 0, accetta subito il primo evento verificato e conserva una cache pubblica fino a 800 profili in memoria e 200 persistiti (massimo 2 Mi caratteri), con freschezza di cinque minuti basata sul recupero, non sulla data del profilo.
- `social-graph.js` usa liste kind 3 correnti, firme verificate e conferme di autori distinti. I contatori follower sono minimi osservati e verificano l’ultima lista dei candidati; le vecchie sottoscrizioni vengono chiuse al cambio profilo/identità.
- `feed-policy.js` separa ordinamento, fiducia e PoW. Il ranking non dipende da server di raccomandazioni e ignora eventi futuri. Le reazioni eliminate non partecipano perché il ranking legge la vista corrente dello store.
- `relay-policy.js` è il limite comune per letture, storico e pubblicazioni. Chiude e ricrea le sottoscrizioni quando cambia selezione, e rifiuta pubblicazioni dirette a un relay estraneo. La directory mantiene il supporto NIP-65 interoperabile, ma l’app usa `configuredOnly`, senza espansione per contatto. NWC riceve il pool esplicito separato dalla policy pubblica.
- `pow-worker.js`, `mining.js` e `mining-validation.js` isolano il lavoro CPU e verificano che nonce e difficoltà siano l’unica modifica al template prima della firma. Il worker è un asset locale incluso nella shell offline.
- `event-verification.js` ricalcola l’hash canonico e non eredita la memoizzazione di firme da un oggetto copiato/modificato; conserva una cache limitata della verifica delle firme, legata a hash e firma.
- `profile-card.js` gestisce avatar e popover accessibili; `feedback.js` produce animazioni e audio locale solo dopo azioni riuscite. L’animazione decorativa non include il contenuto interattivo.

## Localizzazione

`src/i18n/index.js` seleziona la lingua dal browser o dalla preferenza per identità e aggiorna solo stringhe UI note. I contenuti degli utenti sono marcati `data-user-content` e non vengono tradotti. I segnaposto vengono sostituiti in un’unica passata, senza reinterpretare il testo inserito. I cataloghi sono asset JSON locali, precacheati; la revisione della shell include il loro contenuto. I modelli servono solo per la generazione offline e non sono una dipendenza del sito.

## Prestazioni e controllo degli ingressi

`guarded-socket.js` limita frame, coda e frequenza prima della lettura Nostr e distribuisce la verifica in piccoli intervalli. `event-verification.js` controlla la forma e le dimensioni prima dell’hash. `bounded-collections.js`, lo store e il pool limitano cache e sottoscrizioni; le strutture interne di deduplicazione di nostr-tools vengono rinnovate nei flussi lunghi.

`updateFeed` riceve righe con revisione degli input e conserva il DOM invariato, incluso il composer del thread. Ranking e statistiche usano indici dei riferimenti. Gli observer UI elaborano i sottorami cambiati. Il grafo usa solo liste già verificate e aggiorna in blocchi.

`privacy.js` contiene le preferenze per avatar e verifica zap; entrambe richiedono consenso iniziale. `remote-json.js` limita risposte, redirect, credenziali e timeout; `remote-avatars.js` carica immagini raster tramite Blob, con concorrenza e dimensioni limitate. NWC ha un pool dedicato, chiuso al distacco. I dettagli dei budget e dei compromessi sono in `PERFORMANCE-SECURITY.md`.
