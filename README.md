# OUTKAST web — basi del client

Client Nostr statico. Il browser comunica direttamente con i relay: Contabo dovrà soltanto servire i file compilati. Nessun relay OUTKAST, servizio Google, telemetria, wallet custodial o rewards.

## Sviluppo

Per gli strumenti di sviluppo e test usare Node.js 24.15+ (oppure 22.22.2+ o 26+).

```sh
npm ci
npm run dev
npm test
```

`npm run build` genera `dist/`. I test ricompilano prima l'applicazione e usano relay e wallet simulati: non pubblicano eventi reali e non spendono fondi.

## Controllo delle prestazioni

La Home carica il proprio codice iniziale; editor social, Markdown e signer remoto vengono caricati quando si aprono le relative funzioni. La shell PWA conserva anche questi moduli per l’uso offline. I font latini hanno un sottoinsieme dedicato, mentre greco e cirillico mantengono i font completi.

```sh
npm run build
npm run perf:budget
npm run test:ui
```

`perf:budget` controlla JavaScript iniziale, dimensioni di logo e font e presenza dei moduli nella cache offline. I test Chromium controllano anche i download effettivi della Home, il cambio pagina durante un download e l’apertura offline di funzioni mai visitate. Misure e limiti sono in [PERFORMANCE-SECURITY.md](PERFORMANCE-SECURITY.md); i report locali finiscono in `artifacts/performance-*.json`.

Logo e font ottimizzati sono già inclusi. Per rigenerarli dagli originali in `notices/`, seguire le istruzioni nello script opzionale [optimize-assets.py](scripts/optimize-assets.py), con le dipendenze Python fissate in `scripts/assets-requirements.txt`. Non servono per compilare o eseguire il sito.

## Interfaccia OUTKAST

Il webclient riprende logo e palette dell’app Android e li porta nell’identità **Underground Glass**: vetro fumé con accento brace (#FF6338), pannelli flottanti, feed editoriale aperto, pannello contestuale **Orbit**. Temi scuro (predefinito), chiaro, OLED e di sistema; trasparenza ridotta, densità e movimento regolabili da Impostazioni → Aspetto. Font (Geist e Space Grotesk) e icone Lucide sono serviti localmente, senza CDN, Google Fonts o servizi Google. Vedi [docs/UNDERGROUND_GLASS_DESIGN_SYSTEM.md](docs/UNDERGROUND_GLASS_DESIGN_SYSTEM.md) e [docs/UI_UX_REDESIGN_REPORT.md](docs/UI_UX_REDESIGN_REPORT.md).

Navigazione laterale su desktop; dock con Home, Scopri, Orbit, Notifiche e Messaggi su mobile. Orbit raccoglie tutte le sezioni. I controlli principali hanno aree interattive di almeno 44 px; le note hanno azioni etichettate e un menu per le opzioni secondarie. Il composer mantiene gli allegati espandibili e supporta Ctrl/⌘ + Invio. Per gli ospiti resta inizialmente compatto; dopo l’accesso il benvenuto lascia spazio al feed.

Le transizioni delle intestazioni, l’apertura dei dialoghi, il feedback dei pulsanti e i toast usano la Web Animations API e rispettano `prefers-reduced-motion`. Le note invariate restano montate durante gli aggiornamenti, conservando media già caricati, menu e ancoraggio dello scroll.

Per le verifiche visuali ripetibili:

```sh
npx playwright install chromium --only-shell
npm run test:ui
```

Il comando compila e avvia una preview temporanea, usa relay e signer simulati, controlla navigazione, tastiera, accessibilità con axe e larghezze mobile/desktop. Gli screenshot finiscono in `artifacts/`.

## Profili, feed e antispam

Avatar HTTPS su consenso, con caricamento automatico opzionale nelle impostazioni e fallback all’iniziale. Il download usa CORS, senza credenziali, referrer o redirect, con limite di 2 MiB. Gli URL locali, IP letterali, non HTTPS e dei principali domini Google sono esclusi. Le immagini del contenuto delle note continuano a richiedere un’azione esplicita. I nomi usano una cache pubblica verificata e richieste kind 0 raggruppate: vengono aggiornati al primo evento, senza attendere la directory relay.

La scheda profilo si apre su hover, focus o tocco dell’avatar. Le azioni comprendono follow, DM, blocco locale e silenziamento. Con la tastiera, Freccia giù entra nelle azioni ed Esc chiude. Il blocco nasconde contenuti e impedisce i DM in questo client; il silenziamento lascia disponibili i DM. Le liste sono separate per identità e il blocco non viene pubblicato come lista pubblica.

Seguiti e follower derivano dalle versioni più recenti delle liste kind 3 firmate. I follower vengono confermati recuperando anche la lista corrente del candidato, così una vecchia lista non lo fa risultare ancora un follower. Il simbolo `+` indica un minimo osservato sui relay scelti, non un totale globale; gli elenchi hanno caricamento aggiuntivo. Un dato non ricevuto non viene inventato come zero.

- **Per te**: freschezza, vicinanza nella rete e interazioni di autori distinti.
- **Seguiti**: ordine cronologico dei contatti diretti.
- **Amici di amici**: autori sostenuti dalle liste correnti dei contatti, in ordine cronologico.
- **Tendenze**: eventi delle ultime 48 ore con interazioni osservate, duplicati rimossi e massimo due note per autore. Le interazioni vengono richieste anche quando la classifica iniziale è vuota.

Il web of trust è attivo per default all’accesso e comprende sé stessi, i contatti diretti e il secondo livello. La soglia è configurabile da una a cinque conferme indipendenti. Senza contatti il feed protetto rimane vuoto o contiene soltanto le proprie note: non passa silenziosamente al pubblico. Per gli ospiti non viene simulata una rete personale. La costruzione consulta fino a 1000 contatti e conserva fino a 5000 autori di secondo livello; lo stato mostra la copertura ricevuta. WoT e antispam riducono lo spam senza prometterne l’assenza.

Il filtro considera anche PoW NIP-13 verificato, menzioni e hashtag eccessivi, link ripetuti e caratteri invisibili. Il PoW non scavalca il WoT. Le nuove note usano di default 12 bit di mining in Web Worker; difficoltà e soglia in lettura sono configurabili. Il processo ha un limite di 20 secondi, si può annullare conservando la bozza, e il risultato viene confrontato con il testo originale prima di chiedere la firma. Browser senza Worker non attivano il mining.

I suoni di like, pubblicazione e zap confermato da NWC sono sintetizzati localmente con Web Audio, dopo un gesto dell’utente. Volume e disattivazione sono nelle impostazioni. Nessun file audio esterno, tracker o autoplay all’apertura.

## Lingue e cataloghi locali

Sono disponibili le **24 lingue ufficiali UE più cinese, giapponese e russo**. Il browser determina la prima scelta; la preferenza manuale è salvata per identità, mentre quella ospite resta separata. Non si presume che una chiave Nostr riveli la lingua della persona. Nomi, post, articoli e messaggi degli utenti restano nella lingua originale. Le date usano la locale attiva.

I cataloghi JSON sono in `public/locales/` e fanno parte della shell offline. `src/i18n/source.json` registra i messaggi dell’interfaccia. La copertura e i segnaposto sono verificati nei test. Non c’è un servizio di traduzione a runtime e nessun dato degli utenti viene inviato ai modelli.

La base dei cataloghi è stata generata **in locale** con M2M100 (MIT) e OPUS-MT per il maltese (Apache-2.0), con correzioni manuali per i controlli principali. Restano da revisionare con madrelingua i testi estesi, in particolare quelli relativi ai pagamenti, prima della produzione. Le revisioni esatte dei modelli sono in `public/locales/provenance.json`. La procedura opzionale è `scripts/translate-catalogs.py`; il sito non richiede Python né modelli per funzionare.

```sh
node scripts/extract-ui.mjs
# Solo per rigenerare i cataloghi: ambiente Python con le dipendenze documentate nello script.
python scripts/translate-catalogs.py
node scripts/apply-locale-overrides.mjs
```

## Funzioni presenti

- Feed globale o di un singolo relay, seguiti, paginazione.
- Accesso NIP-07 tramite estensione oppure NIP-46 con bunker e pairing nostrconnect. Nessun login con nsec. La chiave temporanea di trasporto del signer remoto resta solo in memoria; logout e chiusura della sessione ne eliminano il materiale locale.
- Pubblicazione di note e hashtag, risposte NIP-10, citazioni con riferimenti Nostr cliccabili, reazioni e repost con stato personale e annullamento. Le cancellazioni NIP-09 ricevute vengono applicate solo se firmate dall’autore corretto; le versioni eliminate degli articoli non riappaiono.
- Composer indipendente con bozze locali per identità: conserva testo, risposta e allegati passando tra le pagine e dopo il riavvio.
- Upload pubblico Blossom (BUD-02/BUD-11) su un server HTTPS scelto dall’utente: immagini, video e audio fino a 25 MB; autorizzazione limitata a server e hash, verifica del descrittore e metadati `imeta`.
- Profili e modifica dei metadati, conservando i campi non gestiti dal form.
- Ricerca NIP-50 per note, persone, articoli, sondaggi e community, con filtro locale e paginazione. Lookup e verifica NIP-05 senza redirect, apertura dei riferimenti pubblici Nostr e consultazione dei seguiti dei profili.
- Conversazioni con recupero della radice e degli antenati, risposte ordinate e indicazione dei messaggi precedenti mancanti. Notifiche con filtri, letti/non letti separati per identità, badge e storico.
- Segnalibri e silenziamento locali separati per identità, importazione e gestione delle liste NIP-51 pubbliche e private. Gli elementi privati sbloccati restano solo in memoria. L’editor conserva gli altri tipi di tag, legge anche liste legacy NIP-04 e cifra le nuove modifiche con NIP-44.
- Chat individuali NIP-17/NIP-44/NIP-59 con estensione o signer remoto compatibile: conversazioni separate, non letti della sessione, storico paginato, decifratura in coda, errore e ripetizione esplicita degli invii sugli stessi gift wrap. Gli invii parziali ritentano solo la copia mancante. Messaggi decifrati soltanto in memoria.
- NWC NIP-47: connessione in memoria, negoziazione NIP-44/NIP-04 e pagamento esplicito di fatture BOLT11. Le risposte sono correlate alla richiesta e al wallet.
- Link e media caricati su richiesta. Nessun caricamento automatico delle immagini delle note.
- Statistiche ricevute dai relay per risposte dirette, reazioni e repost, aggiornate dalle cancellazioni; totali zap deduplicati per payment hash, includendo solo ricevute verificate.
- Relay personali NIP-65: carica/pubblica la propria lista lettura/scrittura e seleziona fino a quattro relay. Il client applica una policy che limita letture, storico e pubblicazioni ai relay selezionati, senza aprire automaticamente le outbox dei contatti. NWC e signer remoto usano connessioni separate richieste esplicitamente dall’utente.
- Riconnessione delle sottoscrizioni ai relay, diagnostica delle connessioni e delle pubblicazioni, ritentativo esplicito solo sui relay che non hanno accettato l’evento. Autenticazione NIP-42 facoltativa e revocabile per singolo relay e identità, inclusi i relay scoperti tramite directory.
- Zap NIP-57 da profili e note: crea una fattura vincolata alla richiesta firmata e all’importo, poi paga con NWC o copia nel wallet.
- PWA con interfaccia disponibile offline e cache limitata ai file statici. Richiede HTTPS o localhost; la rete Nostr continua a richiedere connessione.
- Salvati locali e NIP-51 anche per articoli, sondaggi e community, mantenendo distinti riferimenti pubblici e cifrati.
- Articoli NIP-23: esplorazione, creazione, bozze locali, anteprima Markdown, modifica con indirizzo stabile e data originale, richiesta di eliminazione, commenti e risposte NIP-22.
- Sondaggi NIP-88: creazione con scelta singola o multipla, scadenza, voto pubblico e risultati con l’ultima risposta valida per chiave pubblica.
- Community moderate NIP-72: esplorazione, creazione e modifica dei metadati e moderatori, iscrizioni pubbliche NIP-51, proposte e risposte NIP-22, approvazioni dei moderatori correnti, ritiro delle proprie approvazioni ed eliminazione dei propri post.
- Notifiche anche per commenti e approvazioni, con apertura della nota, articolo o community corretta.
- URL interni per pagine, profili, conversazioni, articoli, sondaggi e community, con cronologia del browser.

## Limiti attuali

Questa è una base di sviluppo, non una versione completa. I risultati dipendono dai relay configurati: la ricerca non è un indice di tutta Nostr e i feed hanno caricamenti limitati. L'eliminazione è una richiesta ai relay, non una garanzia di cancellazione.

Le chat supportano solo conversazioni individuali kind 14; non ancora gruppi o allegati cifrati. Lo storico viene caricato progressivamente dai relay disponibili. I relay scoperti che richiedono autenticazione appaiono tra le richieste nelle impostazioni: la firma è consentita soltanto dopo autorizzazione esplicita per l’identità corrente. L’estensione può chiedere autorizzazione per decifrare ogni messaggio. I relay scelti devono accettare gift wrap.

I segnalibri e i silenziati restano locali finché non si usano i pulsanti di sincronizzazione. I pulsanti di aggiunta pubblica conservano i contenuti privati e non promuovono gli elementi sbloccati a pubblici. L’editor completo consente di rimuovere o spostare gli elementi gestiti e controlla che la versione remota non sia cambiata prima del salvataggio. Gli elementi cifrati vanno sbloccati nuovamente dopo il logout o la chiusura della scheda.

Le bozze sono memorizzate in chiaro nel browser: contengono il testo destinato alla pubblicazione, non messaggi privati. Gli upload sono pubblici e conservano i metadati originali del file. Il server Blossom deve supportare CORS. Non viene selezionato un fornitore predefinito.

Gli zap supportano un solo destinatario, senza split. Importo, scadenza e hash della descrizione vengono controllati prima del pagamento; la verifica crittografica della firma BOLT11 spetta al wallet. Il pagamento viene confermato solo con un preimage corrispondente al payment hash. Dopo un timeout verificare l’esito nel wallet prima di riprovare. Le ricevute vengono controllate per firma Nostr, richiesta firmata, destinatario/oggetto, chiave del provider LNURL, importo, hash della descrizione, LNURL opzionale e preimage se presente. Le fatture storiche scadute sono ammesse come ricevute; ricevute non verificabili non contribuiscono ai conteggi. La fiducia finale nella dichiarazione di pagamento rimane quella prevista dal protocollo verso il provider LNURL.

La policy del pool ammette al massimo quattro relay pubblici contemporanei. La lista NIP-65 personale viene applicata all’accesso; i suggerimenti presenti negli eventi e le liste dei contatti non espandono le connessioni. La propagazione dipende dai relay comuni e non è garantita verso server non selezionati. I conteggi rappresentano gli eventi ricevuti dai relay consultati, non totali globali. Le cancellazioni sono recuperate anche per gli eventi già caricati.

Le community usano il formato pubblico NIP-72 per compatibilità con i client esistenti; lo standard è attualmente indicato come `unrecommended`, e non rappresenta una implementazione dei gruppi NIP-29. Le approvazioni vengono rivalutate rispetto ai moderatori della versione corrente della community. Le iscrizioni possono conservare elementi privati preesistenti, ma l’editor delle iscrizioni gestisce solo quelli pubblici.

La scoperta carica inizialmente fino a 60 articoli, sondaggi o community; il pulsante “Carica altri” pagina i risultati. Commenti, voti, proposte e approvazioni dispongono di paginazione per relay con deduplicazione e gestione dei timestamp uguali. Relay indisponibili o limiti del server possono comunque rendere lo storico parziale. Un voto per chiave non equivale a una persona verificata: non sono implementati filtri antisybil avanzati.

Le live sono escluse dal perimetro su richiesta. Restano estensioni ulteriori come gruppi privati e allegati cifrati. La verifica automatica comprende build e test di protocollo/DOM con servizi simulati. La matrice delle prove con browser, account e relay reali è in [TESTING.md](TESTING.md); queste prove restano da eseguire prima del deploy. La shell PWA è verificata con simulazione del service worker. La resa visiva e i flussi di navigazione sono verificati anche in Chromium; installazione e aggiornamento della PWA su dispositivi reali restano da provare.

Protocolli: [Blossom](https://github.com/hzrd149/blossom/tree/master/buds), [NIP-57](https://github.com/nostr-protocol/nips/blob/master/57.md), [NIP-65](https://github.com/nostr-protocol/nips/blob/master/65.md).

## Contenuti non attendibili

La regressione della [segnalazione Primal #253](https://github.com/PrimalHQ/primal-web-app/issues/253#issuecomment-7577217804) è coperta da una fixture inerte e test su testo e Markdown. Il renderer valida URL completi, disabilita HTML ed embed, sanitizza il Markdown e non richiede firme o pagamenti durante la lettura. La build aggiunge una CSP che blocca script inline, eval, frame e oggetti. Vedi [SECURITY.md](SECURITY.md).

## Riferimenti e struttura

Logo, palette, font e riferimento Orbit: [OUTKAST Android](https://github.com/Lwb89dev/outkast), revisione consultata `e6b424defcd278d421127296ead0962d217ff78a`. L'avviso di licenza originale è in `notices/outkast-android-LICENSE.txt`; Ubuntu Sans conserva la propria licenza in `public/fonts/LICENSE.txt`. Le icone [Lucide](https://github.com/lucide-icons/lucide) sono distribuite con licenza ISC.

[Jumble](https://github.com/CodyTseng/jumble) è il riferimento per esplorazione per relay, organizzazione dei servizi e copertura funzionale. Non è stato copiato il suo codice. Vedi [ARCHITECTURE.md](ARCHITECTURE.md).

Il polish dei feed, la distinzione tra fiducia e PoW e la gestione delle tendenze prendono spunto da [Firewisp](https://github.com/mptfire/firewisp-web), revisione consultata `587a3b4e0cf0158f742be0c5a33832f9037833fa`, e dalla sua [interfaccia pubblica](https://firewisp.de/). La classifica OUTKAST resta locale ai relay scelti; non usa la cache Primal né un relay Firewisp dedicato.

## Ottimizzazione e controllo di sicurezza

Rendering per frame, schede conservate, indici delle interazioni, traduzioni incrementali e font WOFF2 riducono il lavoro del browser. Pulsanti principali da 16 px e note da 17–18 px; azioni distribuite su più righe sui telefoni.

Il corpo della nota si apre con clic o tastiera: contesto, nota selezionata e risposte annidate, inclusi eventi legacy senza radice. Il composer risponde alla nota selezionata e il ritorno conserva la posizione del feed.

Avatar e verifica automatica delle ricevute zap richiedono consenso: le richieste a questi server rivelano l’IP. Dal menu Altro si possono verificare gli zap della singola nota. Non viene mostrato un totale non verificato come pagamento ricevuto.

Misure prima/dopo, budget delle risorse, verifiche e limiti residui sono in [PERFORMANCE-SECURITY.md](PERFORMANCE-SECURITY.md). Il modello [Nginx](deploy/nginx.conf) serve solo file statici ed è collaudabile localmente; TLS e mitigazione DDoS di rete restano parte del successivo deploy.
