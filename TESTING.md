# Verifica funzionale prima del deploy

## Stato delle verifiche

`npm test` ricompila la build statica e verifica protocollo e flussi DOM con relay, provider e wallet simulati. Il test di NIP-46 usa la reale implementazione RPC di nostr-tools su un trasporto simulato.

`npm run test:ui` aggiunge prove in Chromium sulla build con CSP: navigazione di tutte le sezioni, composer e citazioni, pubblicazione con signer simulato, dialogo remoto, Orbit mobile, persistenza del tema, tastiera e movimento ridotto. Verifica assenza di overflow, aree touch principali di almeno 44 × 44 px e accessibilità WCAG A/AA tramite axe sulle schermate controllate. Produce screenshot in `artifacts/`. Il test desktop controlla anche che non partano richieste HTTP esterne; le WebSocket sono sostituite da relay locali simulati.

La suite non certifica da sola l’accessibilità completa: restano da verificare lettori di schermo e dispositivi reali. Le prove qui sotto non sono state ancora eseguite su account, relay e wallet reali. Nessun deploy è autorizzato o necessario per eseguirle: si può usare localhost o una preview HTTPS privata.

## Preparazione

1. Avviare `npm ci` e `npm run dev`, oppure `npm run build` e `npm run preview` per provare la build con CSP e PWA.
2. Predisporre due identità usa e getta controllate, una nell’estensione NIP-07 e una in un signer remoto NIP-46. Collegare la seconda con bunker o nostrconnect: l’app non implementa login o import di nsec.
3. Predisporre almeno due relay di prova, un server Blossom con CORS e, per la sola verifica Lightning, un wallet/provider di prova con un importo esplicitamente concordato. Le prove dei pagamenti non vanno confuse con i test automatici, che non spendono fondi.
4. Annotare browser, estensione/signer, relay, versione della build ed eventuali limiti dei servizi. Usare dati fittizi nei contenuti pubblicati.

## Matrice funzionale

| Area             | Prova                                                                                                      | Risultato atteso                                                                                                                                                     |
| ---------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accesso          | Estensione, bunker, pairing corretto/errato, annullamento e logout                                         | Identità corretta, nessuna nsec richiesta; sessioni precedenti non possono completare operazioni dopo il logout.                                                     |
| Pubblicazioni    | Una destinazione accetta e una fallisce; poi Riprova                                                       | Stato parziale visibile; stesso ID ripubblicato soltanto alla destinazione mancante.                                                                                 |
| Eventi           | Pubblicare da un client e cancellare dall’altro; simulare una cancellazione con autore diverso             | Rimozione solo se l’autore coincide; gli articoli eliminati non tornano a una vecchia versione.                                                                      |
| Conversazioni    | Aprire direttamente una risposta annidata con antenati non ancora caricati                                 | Recupero di radice e genitori; eventuali riferimenti non disponibili sono indicati senza mostrare contenuti eliminati.                                               |
| Interazioni      | Like/repost, riapertura, annullamento da entrambi i client                                                 | Stato personale coerente e conteggi aggiornati secondo gli eventi ricevuti.                                                                                          |
| Feed             | Relay specifico, seguiti su outbox dedicate e paginazione                                                  | Contenuti dai relay dichiarati; nessun duplicato fra pagine; vecchie risposte non mescolate al cambio pagina.                                                        |
| Messaggi         | Due conversazioni, messaggi precedenti, tab in background e rilettura                                      | Messaggi separati, non letti corretti nella sessione e storico caricabile. Nessun testo decifrato in localStorage.                                                   |
| Errori chat      | Rifiutare una decifratura; far fallire l’invio o la sola copia personale                                   | Errori visibili e nuovo tentativo esplicito; invio ripetuto sugli stessi gift wrap, senza nuova firma delle copie già preparate.                                     |
| Notifiche        | Menzioni, reazioni, commenti, approvazioni, filtri, letti e pagine precedenti                              | Badge e stato letti separati per account; collegamenti alla destinazione corretta.                                                                                   |
| Profili          | Ricerca per nome e NIP-05, identificativo errato, redirect, lista seguiti                                  | Lookup senza redirect, corrispondenza dichiarata solo con la chiave corretta; seguire conserva la chiave pubblica.                                                   |
| Ricerca          | Note, articoli, persone, sondaggi, community, hashtag e riferimenti Nostr                                  | Risultati corrispondenti e navigazione corretta; relay senza NIP-50 non producono risultati estranei visibili.                                                       |
| Salvati          | Note, sondaggi, articoli e community; parti pubbliche/private; cambio account                              | Riferimenti preservati; voci private in memoria, mai aggiunte ai pulsanti di esportazione pubblica; account separati.                                                |
| Articoli         | Creazione, bozze, anteprima, modifica, commenti annidati e storico                                         | Indirizzo e data originale stabili; versioni corrette e commenti precedenti recuperabili.                                                                            |
| Sondaggi         | Singolo/multiplo, cambio voto, voti dopo la scadenza, storico                                              | Ultimo voto valido per chiave; nessun voto tardivo conteggiato.                                                                                                      |
| Community        | Nuova definizione, moderatori, iscrizione, proposta, approvazione, ritiro e storico                        | Solo le approvazioni dei moderatori correnti sono riconosciute; le cancellazioni non autorizzate non nascondono post.                                                |
| Relay            | Disconnessione, ritorno online, relay scoperto che richiede AUTH, revoca                                   | Sottoscrizioni ripristinate; nessuna firma AUTH verso relay sconosciuti prima dell’approvazione; diagnostica aggiornata.                                             |
| Upload           | File valido, server senza CORS, file troppo grande e cambio account durante upload                         | Autorizzazione limitata a server/hash, errori comprensibili e nessun allegato inserito nella bozza di un altro account.                                              |
| Zap              | Fattura preparata, pagamento esplicito, ricevuta autentica, importo/provider/descrizione falsi e duplicati | Solo ricevute validate nei totali; stessa fattura non conteggiata due volte. In caso di timeout, verificare l’esito sul wallet prima di decidere un nuovo tentativo. |
| PWA              | Installazione, nuova build e avvio offline                                                                 | Shell disponibile offline; nessuna cache di messaggi, token NWC o risposte dei provider.                                                                             |
| Contenuti ostili | Aprire fixture Primal, Markdown con HTML/script/iframe e link camuffati                                    | Contenuto inerte; nessuna richiesta di firma o pagamento. La CSP della build è attiva. Non scaricare né eseguire gli script esterni citati dalla fixture.            |

## Chiusura delle prove

Registrare esiti e ID degli eventi di prova, ripulire i contenuti tramite richieste di cancellazione e revocare le connessioni temporanee nei signer/wallet. Conservare nel repository solo risultati privi di credenziali. Il deploy resta una fase successiva.

## Profili, ranking, WoT e lingue

La suite verifica richieste profilo raggruppate e risoluzione immediata, ripristino della cache firmata, rifiuto di profili modificati e URL avatar non ammessi, versioni correnti delle liste e conferme indipendenti. Copre i quattro ordinamenti e il filtro chiuso quando non esiste ancora una rete, la verifica del mining e il rifiuto di pubblicazioni a relay estranei.

In Chromium vengono eseguiti il vero Worker PoW con un signer simulato, annullamento e conservazione della bozza, avatar e menu su hover, follower/seguiti, blocco e DM, preferenze di lingua separate fra ospite e identità, layout nelle 27 lingue e installazione della shell offline con cataloghi e worker. I test HTTP con fixture bloccano i Service Worker per consentire l’intercettazione delle immagini; una prova separata abilita il Worker reale e controlla la cache offline. I relay, signer e pagamenti dei flussi funzionali restano simulati.

I relay iniziali sono stati sondati in sola lettura: nos.lol e relay.primal.net hanno restituito una nota firmata e relay.damus.io ha completato EOSE. Non sono stati pubblicati eventi di prova su questi server. Disponibilità e propagazione possono cambiare; la prova non equivale a una garanzia futura. La revisione madrelingua dei cataloghi, browser mobili reali e test con identità/wallet usa e getta restano da eseguire prima del deploy.

## Performance e hardening

Esito del giro: 65 test Node e 14 prove Chromium passati. La prova `e2e/performance.spec.js` usa note firmate, relay simulati e CPU Chromium rallentata di quattro volte; scrive le misure in `artifacts/performance-current.json`. Per scegliere il nome: `PERF_LABEL=after npx playwright test e2e/performance.spec.js`. La suite esegue un worker per evitare misure influenzate da browser concorrenti. Controlla anche limiti ampi di regressione per mutazioni e durata del task peggiore.

`thread-privacy.spec.js` copre apertura con clic/tastiera, rami legacy annidati, ritorno, pubblicazione come risposta, consenso avatar, blocco redirect e chiusura di frame eccessivi. `resource-security.test.js` verifica i budget, le tombstone dopo eviction, gli indici, le code, gli stream JSON e il cambio conversazione durante una risposta pendente.

Per il server: dopo `npm run build`, eseguire `NGINX_BIN=/percorso/nginx NGINX_MIME=/percorso/mime.types node scripts/check-static-server.mjs`. Occorrono un Nginx OSS locale e Chromium di Playwright; non serve root né Docker. Il test usa soltanto loopback, chiude le WebSocket e richieste esterne del browser e arresta Nginx al termine. Controlla anche installazione reale della shell offline e una raffica locale. Nessun test DDoS viene diretto a servizi terzi. I risultati e le limitazioni sono in `PERFORMANCE-SECURITY.md`.
