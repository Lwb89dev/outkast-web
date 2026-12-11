# Coordinamento Codex / Claude — 11 dicembre 2026

Claude ha in carico l'intero redesign Underground Glass: CSS, token, markup, shell, feed, thread, media, composer, profili, notifiche, chat, ricerca e impostazioni. Codex, dalla segnalazione delle 22:52, non modifica più questi file né esegue formattazioni globali. I servizi e i test di protocollo restano il lavoro di Codex. Nessuna comunicazione esterna o deploy.

La cartella corrente non contiene `.git`: Codex non ha creato branch, commit o repository. Esiste una copia dei file di presentazione com'erano al momento del coordinamento in `artifacts/codex-functional-checkpoint-20261211-225208/`. Non ripristinarla sopra il lavoro successivo: serve solo per confronto.

## Modifiche funzionali già integrate prima del coordinamento

- `src/app/main.js`: nomi nel login, risoluzione nomi/referenze, apertura note, feed con kind 1068, ricerca avanzata, pagine notifiche/chat, metadati profilo e filtri articoli.
- `src/app/notifications-page.js`: struttura persistente e righe con chiave stabile; nuovi arrivi proposti con un pulsante, senza ricreare filtri e azioni. Raggruppamento controllato dalla preferenza.
- `src/app/messages-page.js`: caricamento NIP-17 entrando nella pagina, anteprime conversazioni, richieste, non letti, ricerca locale, chat selezionata e bozze private solo in memoria.
- `src/app/social-pages.js`: articoli con Seguiti/WoT/Globale (iniziale Seguiti), schede community con immagine, nome e descrizione; nessuna modifica alla moderazione NIP-72.
- `src/app/composer.js` e `src/services/drafts.js`: flag sensibile persistente nella bozza e tag `content-warning` NIP-36 in pubblicazione.
- `src/ui/shell.js`: tolta la destinazione Sondaggi. Rotte e votazioni restano supportate; non reintrodurre il pulsante.
- `src/ui/profile-card.js`: hover con Segui/DM/Blocca/Silenzia, senza Apri profilo; clic sull'avatar apre il profilo.
- `src/ui/profile.js`: metadati standard e campi extra stringa; copia identità mediante pulsante, senza mostrare npub.
- `src/ui/poll-card.js`: sondaggio nel feed, opzioni e voto reale kind 1018.
- `src/ui/identity.js`: badge dopo verifica NIP-05, non dopo la sola dichiarazione. Colori letti dalle preferenze.
- `src/ui/remote-avatars.js`: caricamento immagini nativo e lazy, anche da host senza CORS, quattro richieste programmate in parallelo. URL validati e no-referrer. Diversamente dal precedente fetch Blob, il caricamento nativo può seguire redirect e non controlla il numero di byte: non documentare garanzie che non offre.
- `src/lib/content.js`, `markdown.js`, `sensitive.js`: media automatici (inclusi hash Blossom e imeta), riferimenti profilo con nomi e contenuti sensibili da rivelare esplicitamente.

`style.css` non è stato modificato da Codex per questo nuovo giro. Le nuove classi hanno bisogno della veste Underground Glass di Claude. La compilazione al momento del coordinamento passava; l'integrazione non è ancora stata dichiarata completata o collaudata nel browser.

## Contratti da collegare nella nuova presentazione

### Preferenze e impostazioni

- `services/preferences.js`: `getPreferences()`, `loadPreferences(identity)`, `updatePreferences(patch)`, `preferencesRevision()`, `hiddenByPreferences(event)`.
- `services/settings-schema.js`: schema delle impostazioni funzionali di Nostrich applicabili a OUTKAST, azioni, setter validato, zap predefiniti, server media preferito, feed salvati, pulizia offline e diagnostica solo per conteggi.
- Temi, densità, trasparenze, rail e Orbit appartengono all'architettura visiva di Claude: non è stato creato un secondo sistema di temi.
- Variabili già applicate: `--content-size`, `--badge-a`, `--badge-b`; attributo `data-sensitive`. Possono essere adattate dal renderer mantenendo i valori validati.
- Evento `outkast-preferences` dopo un cambiamento. Preferenze per account, account ospite separato.
- Usare `zapDefaults()` per importo e preset del dialogo; `preferredMediaServer()` nel composer.
- Usare i feed salvati per valorizzare la ricerca avanzata. Nessun feed aggiunge relay estranei.

### Nomi e identità

`profileName()` non restituisce mai npub: fino ai metadati usa Utente Nostr. I nomi non identificano univocamente una chiave: `createPersonResolver()` rifiuta nomi ambigui e accetta NIP-05 o identità pubbliche incollate dall'utente. Gli identificativi possono essere copiati; non devono comparire nelle etichette, nel login o nei profili.

### Ricerca avanzata

`compileSearch(query, dependencies)` restituisce `filters`, `matches(event)`, `needsEngagement`, `order`, `limitedMetadata`. Parser con limiti di complessità, senza eval; include frasi, negazioni, parentesi, AND/OR, autori, date, tipi media, engagement, liste pubbliche, geotag dichiarati e client. I filtri Nostr sono candidati; il controllo locale applica l'espressione completa. I risultati restano limitati ai relay scelti e alle pagine ricevute. Non presentare conteggi globali o geolocalizzazioni dedotte. Un comando non supportato genera un errore, non viene ignorato.

`lang:` usa tag lingua dichiarati. `near:` testuale usa località dichiarate; raggio con coordinate/geohash, senza geocoder o servizi Google. ID numerici Twitter non sono ID Nostr.

### Sensibili e media

Il flag NIP-36 non è un rilevatore automatico: dipende dalla marcatura dell'autore. `nsfw` ammette `blur`, `hide`, `show`. Non rimuovere overlay, semantica accessibile e protezione dalla riproduzione involontaria durante il redesign. Non autoplay audio. URL vengono validati prima di diventare attributi. Non inserire mai HTML utente direttamente.

### Punti di integrazione ancora da verificare insieme

- Collegare l'intero schema impostazioni alla nuova schermata di Claude.
- Applicare `includeNotification()` alla policy notifiche quando si cambia la preferenza sulle menzioni nei thread.
- Ripulire le bozze della chat al cambio identità usando `messagesPage.reset()`.
- Collegare i nuovi default di visibilità segnalibri senza pubblicare liste private come pubbliche.
- Aggiornare traduzioni per i nuovi testi UI una volta stabilizzati i template, evitando due estrazioni concorrenti.
- I test vecchi con pulsante Sondaggi, npub visibili e media manuali vanno aggiornati ai requisiti nuovi, conservando prove equivalenti delle funzioni reali.
