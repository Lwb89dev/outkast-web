# Profili, feed, lingue e polish OUTKAST

Richiesta: implementare tutte le voci, mantenendo client statico, nessun relay OUTKAST, nessun servizio Google, nessun accesso nsec e nessuna live.

- [x] Avatar HTTPS nei post, fallback e protezioni delle immagini.
- [x] Nomi immediati con cache pubblica verificata e richieste metadata raggruppate; niente attesa della directory relay.
- [x] Profili con conteggio seguiti e follower, elenco e limiti di copertura dichiarati.
- [x] Scheda profilo su hover, focus tastiera e touch: follow, DM, blocco e silenziamento distinti.
- [x] Home ordinata per pertinenza, Seguiti cronologico, amici di amici e Tendenze.
- [x] Web of trust attivo per default, grafi per identità, soglia e stato di caricamento; nessun allargamento silenzioso.
- [x] Antispam e proof of work NIP-13 verificato; mining cancellabile in Web Worker prima della firma.
- [x] Lista relay personale NIP-65, come confermato dopo il chiarimento sul riferimento NIP-08; poche connessioni, diagnostica e nessuna espansione automatica alle outbox altrui.
- [x] Verifica dei relay iniziali; nessuna promessa di propagazione globale.
- [x] UI nelle 24 lingue ufficiali UE più cinese, giapponese e russo; rilevamento browser, scelta per identità, cataloghi locali e copertura verificata.
- [x] Translucenze, punti luce e animazioni JavaScript con movimento ridotto e controlli sempre accessibili.
- [x] Suoni locali per like, zap confermato e nota pubblicata, con controllo volume/disattivazione.
- [x] Test di sicurezza, unitari e browser, incluse cache, WoT, ranking, blocco/DM, lingue, PoW e motion.

## Riferimenti verificati

Firewisp: `https://github.com/mptfire/firewisp-web` e `https://firewisp.de/`. La sua scoperta trending usa anche una cache Primal e un relay dedicato: OUTKAST calcola il ranking da eventi verificati sui relay scelti, dichiarandone la copertura. Nessuna classifica globale inventata.

NIP-08 gestisce le menzioni ed è deprecata in favore di NIP-27. La lista relay è NIP-65, kind 10002. Il proof of work delle note è NIP-13. WoT e PoW sono filtri complementari e non garantiscono l’assenza di spam.

## Esito della verifica

Implementate tutte le voci. Build completata, 65 test di protocollo/DOM e 14 prove Chromium passate; queste ultime comprendono Worker PoW reale, avatar, azioni profilo, conteggi, blocco, lingue e installazione offline. Le immagini e i signer delle fixture sono simulati; nessun evento o pagamento reale è stato inviato.

I tre relay iniziali sono stati sondati in sola lettura. Follower e tendenze indicano la copertura ricevuta, non totali globali. I 27 cataloghi hanno copertura dei messaggi e segnaposto verificati; i testi estesi generati automaticamente richiedono ancora revisione madrelingua prima della produzione. Le prove con account e wallet reali restano nella matrice `TESTING.md`. Nessun deploy.

## Ottimizzazione e hardening

- [x] Prova di carico ripetibile prima/dopo, rendering raggruppato e interazioni indicizzate.
- [x] Tipografia più grande e layout dei tasti verificato anche a 320 px.
- [x] Clic/tastiera sulla nota, contesto e albero risposte, inclusi riferimenti legacy.
- [x] Budget di frame, code, eventi, cache e richieste esterne; verifica firme conservata.
- [x] Consenso per avatar e verifica automatica zap, controllo redirect e risposte eccessive.
- [x] Modello Nginx statico, header e limiti HTTP, collaudati localmente senza deploy.

Misure e limiti residui: `PERFORMANCE-SECURITY.md`. Difese volumetriche del provider e configurazione del server restano da eseguire al deploy.
