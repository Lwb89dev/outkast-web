# Analisi UX di Nostrich e cosa ne abbiamo fatto

Riferimento: [nostrichOS/nostrich-client](https://github.com/nostrichOS/nostrich-client), licenza **MIT**, commit `d696d78` (3 novembre 2026), letto in una copia temporanea fuori dal repository di OUTKAST. Nostrich è un'app Next.js/React con monorepo (`apps/web`, `packages/*`); OUTKAST è JavaScript vanilla con Vite. Gli stack sono diversi, quindi **nessun codice è stato copiato**: ogni schema è stato riscritto da zero a partire dal comportamento osservato. La licenza MIT consentirebbe comunque di riusare codice con attribuzione; qui non è stato necessario.

Legenda: **Adottato** = stesso comportamento · **Adattato** = stessa idea, forma diversa · **Respinto** = non coerente con OUTKAST.

## Struttura dell'app

| Pattern in Nostrich (componente) | Esito | In OUTKAST |
| --- | --- | --- |
| Rail sinistra + colonna centrale + rail destra (`LeftRail`, `RightRail`) | Adattato | Rail di vetro flottante comprimibile, colonna editoriale aperta, **Orbit** contestuale e nascondibile. Orbit mostra solo dati reali dello store locale |
| Cassetto mobile (`MobileDrawer`) | Adattato | Dock a quattro voci più menu, e foglio Orbit richiamabile dall'header |
| Ricerca con `RecentSearches` e `SearchScreen` | Adottato | Palette `Ctrl/Cmd+K` con ricerche recenti locali (10), risultati locali per pagine, persone, hashtag e note, e uscita verso la ricerca su Nostr. Nessuna richiesta di rete mentre si digita |
| `ProfileHoverCard` | Adattato | Hover card con Segui / Messaggio / Silenzia / Blocca. Il click sull'avatar apre il profilo, quindi "Apri profilo" è stato tolto |
| `MediaLightbox` | Adottato | Lightbox con frecce, `Esc`, focus restituito; gli URL non pubblici sono scartati |
| `MediaGateNotice` (motivo per cui un allegato è stato rifiutato, mostrato dove lo si allega) | Adattato | Gli errori di caricamento restano accanto al composer. Per la lettura, le immagini degli altri si caricano da sole (richiesta del brief); chi preferisce il contrario ha l'interruttore in Impostazioni → Privacy. Le note marcate sensibili restano sfocate finché non vengono rivelate |

## Messaggi (NIP-17)

`ChatScreen` apre l'inbox direttamente dalla voce di menu, con filtri Tutti / Non letti, richieste separate e un contatore dei non letti. Ogni riga ha avatar, nome e l'ultimo messaggio.

- **Adottato**: apertura immediata dell'inbox dalla voce Messaggi; riga con avatar, nome, anteprima dell'ultimo messaggio, ora e pallino dei non letti; richieste di sconosciuti separate.
- **Adattato**: le anteprime sono testo semplice sanificato (`plainPreview`); le chiavi diventano `@nome`.
- **Nota tecnica**: i gift wrap (kind 1059) hanno timestamp casuali e la decifratura richiede 1–3 secondi: l'elenco si completa progressivamente, i test di cattura aspettano.

## Notifiche

`NotificationsScreen` ha filtri e un raggruppamento opzionale (`useGroupNotifications`).

- **Adottato**: filtri per tipo, "segna tutto come letto", raggruppamento controllato da una preferenza, riga intera cliccabile.
- **Aggiunto da noi**: le nuove notifiche non rimontano la lista. Arrivano dietro una pillola in un'ancora sticky ad altezza zero, quindi **non spostano nulla** (era il difetto "le notifiche ballano"). Un test e2e misura che la posizione delle righe non cambia.
- **Rispettato**: `includeNotification()` applica la preferenza sulle risposte nei thread in cui si è menzionati.

## Ricerca avanzata

`AdvancedSearch` offre un pannello con intervallo temporale (`1h/24h/7d/30d`), ordinamento e tipi.

- **Adattato**: il motore di OUTKAST (`services/advanced-search.js`) è più ampio: frasi, negazioni, parentesi, AND/OR, autori, date, tipi di media, soglie di engagement, liste pubbliche, geotag dichiarati, client. L'espressione completa è applicata localmente ai candidati dei relay; un operatore sconosciuto produce un errore invece di essere ignorato. Il pannello è stato riprogettato (`details.advanced-search`) con la stessa veste del resto.
- **Respinto**: conteggi globali e geolocalizzazioni dedotte: i risultati sono limitati ai relay scelti e alle pagine ricevute, e l'interfaccia lo dice.

## Impostazioni

`SettingsScreen` / `SettingsPanel` raggruppano Aspetto e Preferenze, con colori personalizzati e sfumatura per il badge, impostazioni del server media (`MediaServerSettings`), relay (`RelaySettings`), strumenti per sviluppatori (`DevToolsTab`), eliminazione account.

- **Adottato**: badge verificato personalizzabile (colore, sfumatura, anteprima, ripristino); preferenze di zap predefiniti, server media preferito, visibilità dei nuovi segnalibri; pannello relay con stato.
- **Adattato**: schede Aspetto · Filtri · Preferenze · Relay e media · Privacy · Account · Console. La visibilità dei segnalibri (locale / privata / pubblica) usa `bookmark-manager.js`: la modalità privata cifra con NIP-44 verso la propria chiave e **non pubblica mai** un elenco privato in chiaro.
- **Respinto**: qualunque funzione che richieda un account sul server (OUTKAST non ha backend); portafoglio custodial integrato (vietato dal brief).

## Profilo, articoli, community

- **Profilo** (`ProfileScreen`, `ProfileEditor`): adottati tutti i campi standard e quelli extra stringa; nessun npub visibile, solo pulsante "copia identità".
- **Articoli** (`ArticleCard`, `ArticleCover`, `article-ranking`): adattato — copertina, titolo, autore e tempo, e tre ambiti **Seguiti / Rete di fiducia / Globale** con Seguiti come iniziale.
- **Community**: Nostrich non ne ha una sezione; la forma "subreddit" (copertina, nome, descrizione) è nostra, sopra la moderazione NIP-72 già presente.
- **Sondaggi**: rimossa la voce di menu, i sondaggi restano nel feed con il voto reale (kind 1018).

## Cosa NON è stato portato

- Qualsiasi dipendenza React/Next.js, Prisma o API server.
- Le regole anti-spam lato client di Nostrich (`campaign-domain`, `advertising-reply` in `lib/trust`): non fanno parte del brief di questo redesign e non sono state valutate.
- Un lettore di media che chieda il consenso prima di caricare: il brief chiede il contrario come comportamento predefinito (vedi sopra).
