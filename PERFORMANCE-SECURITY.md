# Performance e sicurezza — 11 dicembre 2026

Interventi e collaudi locali. Nessun deploy, pubblicazione su relay reali o pagamento.

## Misura ripetibile

`e2e/performance.spec.js` consegna 160 note firmate da quattro autori agli stessi relay simulati, in Chromium con CPU rallentata di quattro volte. Il feed monta le prime 40 schede. La suite usa un solo worker per evitare che altri test browser contendano la CPU durante la misura.

| Misura | Prima | Dopo |
| --- | ---: | ---: |
| Somma dei blocchi oltre 50 ms | 12.043 ms | 70 ms |
| Singolo task più lungo | 12.068 ms | 68 ms |
| Intervallo massimo fra frame | 12.133 ms | 250 ms |
| Mutazioni childList nel feed | 6.335 | 344 |
| Durata osservata, inclusa attesa finale di 1.200 ms | 13.802 ms | 2.341 ms |

Il tempo di blocco diminuisce di circa il 99,4% in questo carico sintetico. La somma considera solo la parte di ogni task che supera 50 ms. Non è una misura sul campo dei Core Web Vitals né una garanzia per ogni dispositivo o relay. Restano frame lunghi durante il montaggio iniziale: non viene dichiarato un rendering costante a 60 fps. I JSON sono prodotti sotto `artifacts/performance-*.json`, cartella esclusa dal versionamento.

## Cause corrette

- Rendering raggruppato per frame, invece di una ricostruzione per ogni evento e callback dello store.
- Schede identificate da ID e revisione: vengono analizzate e montate soltanto quelle cambiate. Menu, media e composer conservano il proprio DOM.
- Interazioni indicizzate per nota; ranking costruito con un indice dei riferimenti, invece di una scansione completa per candidato.
- Traduzione e arricchimento dei pulsanti limitati ai sottorami modificati. Conteggi e attributi invariati non vengono riscritti.
- Verifica e consegna WebSocket distribuite in intervalli di circa 6 ms che cedono il controllo al browser e preservano l’ordine di EVENT, EOSE e OK.
- Persistenza profili e aggiornamenti del grafo di fiducia raggruppati. Le liste già ammesse al grafo non vengono riverificate a ogni contatto ricevuto.
- Recupero cancellazioni in gruppi stabili: una nuova nota non riapre tutti i gruppi esistenti.
- Geist e Space Grotesk (OFL-1.1) variabili, già in WOFF2 e suddivisi per `unicode-range`: circa 132 KiB complessivi, rispetto a circa 572 KiB di Ubuntu Sans nella versione precedente. Un browser scarica solo i sottoinsiemi che la pagina usa davvero (il latino basta per l’italiano e l’inglese). Licenze in `public/fonts/LICENSE.txt`.
- Ridotti blur e ombre ripetuti sulle schede. Animazioni locali e rispetto del movimento ridotto conservati.

## Leggibilità e conversazioni

Pulsanti principali da 16 px, note da 17–18 px, metadati da 14 px e navigazione desktop da 19 px. Su schermi stretti filtri e azioni si dispongono su più righe. Le aree touch principali controllate restano di almeno 44 px. Riferimento consultato: [token di Nostrich](https://github.com/nostrichOS/nostrich-client/blob/main/packages/ui/src/tokens.ts). Font e palette restano OUTKAST.

Clic sul corpo o attivazione da tastiera aprono la conversazione. Link, media, selezione del testo e pulsanti mantengono le proprie azioni. La vista presenta antenati disponibili, nota selezionata e rami delle sue risposte, anche quando gli eventi legacy non dichiarano la radice. Il composer resta tra nota selezionata e commenti; pubblicare da questa vista genera una risposta NIP-10. Il ritorno usa la cronologia e conserva la posizione del feed. I rami grandi possono essere aperti separatamente; dati assenti dai relay scelti non vengono inventati.

## Budget del client

| Ingresso o struttura | Limite attuale |
| --- | --- |
| Frame relay | 256 Ki caratteri; coda 1.024 frame o 4 MiB stimati in UTF-16; 2.000 messaggi/s per socket |
| Superamento budget relay | Chiusura 1009, svuotamento coda e sospensione locale di 30 s; nessun ACK mancante viene presentato come successo |
| Evento prima dell’hash | Contenuto e valori tag complessivi fino a 128 Ki caratteri, 2.000 tag, 32 valori per tag; interi e data controllati |
| Store pubblico | 6.000 eventi o 8 Mi caratteri serializzati; 1.024 tombstone separate |
| Feed | 2.000 note in memoria; prime 40 montate inizialmente, altre su richiesta |
| Statistiche e query | 6.000 interazioni; query fino a 10.000 eventi o 8 Mi caratteri |
| Sottoscrizioni pubbliche | Massimo 192; rotazione dopo 4.000 eventi per contenere la deduplicazione interna di nostr-tools |
| Tracciamento relay | 10.000 ID; massimo quattro relay pubblici scelti dall’utente |
| Profili | 800 in memoria; fino a 200 eventi firmati e 2 Mi caratteri persistiti |
| WoT | 1.000 liste o 8 Mi caratteri; fino a 20.000 candidati e 5.000 contatti di secondo livello |
| Thread | 64 antenati, 32 livelli di risposte, 1.000 ID; riferimenti in gruppi da 100 |
| JSON esterno | 256 KiB letti in streaming, timeout 10 s; upload Blossom fino a 120 s |
| Avatar | Quattro richieste concorrenti, timeout 10 s, massimo 2 MiB ciascuno, formati raster ammessi |
| Zap | Quattro lavori concorrenti, 64 pendenti; cache provider 256 e risultati/errori fino a 1.000 ciascuno |
| Inbox cifrata | Coda di decifratura 100; cache messaggi/wrap 2.000, deduplicazione 4.000 e fallimenti 500 |

Sono budget applicativi, non nuovi limiti Nostr. Eventi o liste molto grandi possono essere esclusi. Cache e tombstone hanno memoria finita; i risultati restano parziali e legati ai relay consultati. JavaScript non impedisce al browser di ricevere inizialmente un pacchetto ostile e non sostituisce le difese di rete.

## Privacy e validazione

Gli avatar remoti e la verifica automatica degli zap sono disattivati inizialmente. Dal menu del profilo si può caricare una singola immagine; dal menu Altro si possono verificare le ricevute della singola nota. Le impostazioni consentono i rispettivi automatismi. Il testo chiarisce che i server contattati vedono l’IP. Gli zap non verificati non vengono conteggiati.

Gli avatar usano CORS, senza credenziali o referrer, senza redirect, e vengono visualizzati tramite Blob locale. Se un host non consente CORS o restituisce un tipo non ammesso, resta l’iniziale. I Blob vengono revocati quando le immagini escono dal DOM. JSON NIP-05, provider Lightning e risposte Blossom usano la stessa politica di credenziali, redirect, timeout e dimensione massima. URL con credenziali, host locali, IP letterali e principali domini Google vengono rifiutati per queste connessioni e per i relay. Il controllo sintattico dei nomi non può escludere DNS rebinding o nomi pubblici che risolvono a indirizzi privati: servono anche controlli del browser/rete. Le immagini non rendono anonimi dopo il consenso.

Profili malformati ridotti a campi stringa limitati, anche nei percorsi di ricerca e Lightning. Hash e firme verificati senza ereditare il Symbol di verifica da copie modificate. NWC usa un pool dedicato che chiude i relay al distacco; token e chiavi restano in memoria. Alla chiusura della pagina le connessioni vengono chiuse; un ripristino dalla back-forward cache ricarica l’interfaccia, che riprende l’accesso dal record descritto in `SECURITY.md` (solo «Disconnetti» lo cancella). La shell offline conserva solo asset propri e la revisione comprende font, logo e cataloghi.

## Server statico e DDoS

`deploy/nginx.conf` è un modello locale per la sola directory `dist`, su `127.0.0.1`. Nessun API, proxy, relay o caricamento file viene esposto. Serve percorsi ammessi, nega sorgenti, dotfile e mappe, accetta GET/HEAD e applica header CSP, anti-framing, no-referrer, nosniff e restrizioni delle funzionalità browser. Nessun access log con IP, URL o parametri viene scritto. Asset con hash possono essere conservati; shell, service worker, font e cataloghi vengono rivalidati.

Limiti iniziali: 10 richieste/s per IP con burst 120, 64 richieste/connessioni attive per IP e 256 per origine; header, corpo, keepalive e timeout sono limitati. Vanno dimensionati con traffico reale e utenti dietro NAT. Dietro un terminatore TLS bisogna configurare esclusivamente gli indirizzi proxy attendibili per ricavare l’IP reale: altrimenti il proxy condivide il budget di tutti gli utenti. Non abilitare fiducia generica in `X-Forwarded-For`.

Collaudo con Nginx OSS 1.30.9 compilato in `/tmp` dai [sorgenti ufficiali](https://nginx.org/en/download.html), senza installazione di sistema o porta pubblica. SHA-256 dell’archivio consultato: `ac9d2bdee6da1f98e12eedf25775048dab2ca2253a4979f54f0402eaaf414039`. Controllati sintassi, file vietati, metodi, header, installazione reale della PWA e raffica locale di 170 richieste con risposte 429. I [limiti richieste](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html) e [connessioni](https://nginx.org/en/docs/http/ngx_http_limit_conn_module.html) riducono abusi HTTP; non proteggono da saturazione della banda. TLS, firewall, aggiornamenti del sistema e mitigazione volumetrica del provider richiedono il successivo lavoro su Contabo.

## Verifiche e margini residui

65 test Node e 14 prove Chromium passati; `npm audit` non segnala vulnerabilità note nelle dipendenze installate, comprese quelle di sviluppo. Le prove includono il payload Primal #253, firme modificate, limiti di memoria, cancellazioni legate all’autore, code WebSocket, stream JSON eccessivi, redirect avatar, consenso, lingue, PoW, PWA e thread legacy. Il controllo Nginx è aggiuntivo.

Non è un audit indipendente o una dimostrazione di assenza di vulnerabilità sconosciute. Restano prove con signer/wallet/relay reali e dispositivi mobili, revisione madrelingua delle traduzioni e verifiche del server prima del deploy. Le misure sopra descrivono gli interventi dell’11 dicembre; il caricamento iniziale è stato ulteriormente ottimizzato il 12 dicembre, come riportato sotto.

## Ottimizzazioni del 12 dicembre 2026

Confronto con il primo commit `66cf96d`, pubblicato prima di questi interventi. Dimensioni in kB decimali; gzip usa `node:zlib` con le stesse impostazioni per entrambi i bundle.

| Risorsa | Prima | Dopo | Riduzione |
| --- | ---: | ---: | ---: |
| JavaScript iniziale | 558,8 kB | 338,4 kB | 39,4% |
| JavaScript iniziale gzip | 198,0 kB | 115,2 kB | 41,8% |
| Logo dell’interfaccia | 1.260,1 kB | 51,6 kB | 95,9% |
| Font normale per testo latino | 319,1 kB | 127,6 kB | 60,0% |

Le pagine social e i loro editor, Markdown/DOMPurify e il signer remoto sono moduli caricati su richiesta. Gli import Nostr usano i punti di ingresso specifici della libreria. La cache delle icone evita di ricostruire ripetutamente gli stessi SVG e l’osservatore delle traduzioni cerca gli antenati dei nodi modificati senza confrontare ogni nodo con tutti gli altri.

Il caricamento social mantiene una generazione di navigazione: cambiare pagina o identità annulla il montaggio pendente. Errori di caricamento vengono mostrati e la navigazione può essere ritentata. Il pulsante del signer impedisce richieste concorrenti e ricontrolla la sessione prima di aprire il dialogo.

Il logo originale resta in `notices/logo-original.png`; il sito usa una versione da 256 px e icone PWA separate da 192/512 px. I font latini comprendono accenti combinati, simboli e legature; la copertura originale restante, greco e cirillico, usa i file completi. Verificati cmap e assi variabili contro gli originali. Gli intervalli CSS evitano di scaricare il font completo per un simbolo che richiede comunque un font di sistema. Le risorse si rigenerano con `scripts/optimize-assets.py` e dipendenze Python fissate, senza aggiungere dipendenze alla build del sito.

Nel benchmark con 160 note, Chromium e CPU 4×, la prima misura del 12 dicembre aveva 159 ms di blocco oltre 50 ms, task massimo 84 ms e 360 mutazioni. L’ultima esecuzione completa ha registrato rispettivamente 35 ms, 63 ms e 356 mutazioni. Altre esecuzioni ottimizzate hanno oscillato fra 9 e 373 ms di blocco; la macchina era impegnata anche da compilazioni esterne al progetto. Questi tempi sono quindi indicativi, senza un miglioramento percentuale affidabile, e non rappresentano Core Web Vitals raccolti da utenti reali. I JSON dell’esecuzione iniziale e dell’ultima completa sono in `artifacts/performance-baseline-20261212.json` e `artifacts/performance-optimized-20261212.json`.

Il controllo `npm run perf:budget`, dopo la build, impone meno di 360 kB di JavaScript iniziale, 125 kB gzip, 60 kB per il logo e 135 kB per il font latino normale. Verifica inoltre che la shell offline includa tutti i chunk e tutti i font. Il report è `artifacts/performance-build.json`.

I valori del JavaScript iniziale descrivono il codice della Home prima dell’apertura delle funzioni opzionali. L’installazione della PWA scarica successivamente anche i moduli differiti, tutti i cataloghi e i font, per conservarne l’uso offline: questi byte non sono scomparsi dal download complessivo. Il nuovo test di avvio isola il caricamento della pagina disabilitando il service worker e registra i download effettivi in `artifacts/performance-startup.json`.

Passano 68 test Node e 16 prove Chromium: navigazione desktop/mobile, accessibilità, 27 lingue, PoW, download differiti e uso offline di editor e signer mai aperti online. Sono stati aggiornati i test che si riferivano ai requisiti precedenti: pulsante Sondaggi nella navigazione, vecchio campo destinatario chat e avatar Blob caricati solo su consenso. I media nativi possono seguire redirect e non hanno il limite di byte del vecchio caricatore Blob; la disattivazione degli avatar impedisce le relative richieste, mentre le richieste abilitate non inviano referrer.
