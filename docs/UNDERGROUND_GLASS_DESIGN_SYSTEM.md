# Underground Glass — design system di OUTKAST

Vetro fumé, un solo colore d'energia (la brace), testo che si legge senza sforzo. Il sistema vive in `src/styles/` (sei fogli, nessun framework) e nei moduli `src/ui/`. Questo documento descrive ciò che è nel codice, non un'intenzione.

## 1. Principi

1. **Il contenuto è aperto, il cromo è di vetro.** Le note stanno direttamente sullo sfondo, separate da una linea sottile (L1). Solo ciò che *fluttua* sopra il contenuto — rail di navigazione, Orbit, menu, composer — ha un pannello (L2–L4).
2. **Un solo accento.** La brace `#FF6338` serve per indicare *dove sei* e *cosa puoi fare*: voce attiva, indicatore dei tab, azione primaria, link. Mai decorazione.
3. **Il vetro degrada.** Ogni livello traslucido ha un equivalente opaco (`--e2-solid`, `--e3-solid`). Con trasparenza ridotta, `prefers-reduced-transparency` o senza `backdrop-filter` la leggibilità non cambia.
4. **Dati veri o niente.** Orbit non mostra segnaposto: hashtag, persone attive, relay e contatori vengono dallo store locale. Se non c'è nulla da dire, la sezione non compare.
5. **Nessuna chiave in vista.** Le identità si mostrano per nome. Le chiavi si copiano con un pulsante, non si leggono.

## 2. Token

Tutti i componenti usano i soli token *semantici* di `tokens.css` (nessun `--ember-*` o colore letterale nei componenti).

### Tipografia

| Ruolo | Font | Note |
| --- | --- | --- |
| UI e corpo | **Geist** variabile (100–900) | self-hosted, WOFF2 suddiviso in `unicode-range`: latino, latino esteso, cirillico, cirillico esteso |
| Titoli e numeri | **Space Grotesk** variabile (300–700) | latino e latino esteso |

`--fs-xs` 12 · `--fs-sm` 13 · `--fs-base` 15 · `--fs-note` 17 (regolabile da Impostazioni → Aspetto) · `--fs-title` 22. Interlinea delle note `1.6`. Greco, CJK, arabo ecc. ricadono sul font di sistema (vedi limiti). Licenza OFL-1.1 in `public/fonts/LICENSE.txt`; peso totale ≈ 132 KiB.

### Colore (tema scuro, predefinito)

| Token | Valore | Uso |
| --- | --- | --- |
| `--bg` | `#090a0b` | L0, sfondo applicazione |
| `--surface`, `--surface-2` | `#17191c`, `#1f2226` | campi, riquadri interni |
| `--text` / `--text-2` / `--muted` | `#f2f1ee` / `#a6a7ac` / `#8b8f97` | testo primario, secondario, più piccolo leggibile |
| `--text-3` | `#777b82` | **solo decorativo** (sotto AA su vetro) |
| `--ember` | `#ff6338` | riempimenti, indicatori |
| `--ember-text` | `#ff916b` | brace come testo leggibile |
| `--on-ember` | `#1a0a05` | testo sopra un riempimento brace (≥ 6:1) |
| `--success`, `--warning`, `--danger` | `#65c995`, `#f2c14e`, `#ff8a80` | stato |

Il tema chiaro riscrive gli stessi token (`--ember-text: #b8381a`, `--muted: #6b675f`, …) e il tema OLED porta `--bg` a nero puro con superfici più piatte. `prefers-contrast: more` aumenta bordi e testo secondario.

### Elevazione (cinque livelli)

| Livello | Cosa | Token |
| --- | --- | --- |
| L0 | sfondo, con tre luci brace e grana | `--bg`, `--light-1..3` |
| L1 | superficie di lettura, aperta, senza riquadro | `--e1: transparent` |
| L2 | rail, Orbit, header sticky | `--e2` (vetro) / `--e2-solid`, `--glass-blur: 22px`, `--shadow-2` |
| L3 | menu, composer a pillola, hover card, palette | `--e3` / `--e3-solid`, `--shadow-3` |
| L4 | modali e lightbox | `--e4` opaco, `--shadow-4`, `--scrim` |

Il bordo illuminato (`--edge-lit`) è l'unico effetto "luce" sui pannelli. Il bagliore dietro la rail segue la destinazione attiva (`--nav-glow-y`, registrata con `@property` così può scorrere).

### Forma, spazio, layout

Raggi `10 / 14 / 22 / 28 / pill`. Scala spazio `4 · 8 · 12 · 16 · 24 · 32`. Bersaglio tattile minimo `--tap: 44px` (verificato dall'e2e su mobile). Rail `244px` (76px compressa), colonna principale `760px`, Orbit `322px`; a ≥ 1760px `256 / 800 / 344`, a ≥ 2200px un terzo scaglione.

### Movimento

`--dur-now 100 · --dur-fast 150 · --dur-menu 210 · --dur-layout 260 ms`, easing `cubic-bezier(.2,.8,.2,1)` in entrata. Si anima solo `transform` e `opacity` (più `grid-template-rows` per i pannelli a scomparsa). Le animazioni di menu sono dichiarate solo su `details[open]`: un `<details>` chiuso non viene renderizzato, e l'animazione dichiarata su di esso non avanza mai (causava un'animazione pendente per ogni nota). `prefers-reduced-motion` e l'impostazione "Movimento ridotto" azzerano durate e scorrimenti; l'e2e verifica che le animazioni JavaScript siano disattivate.

## 3. Temi e impostazioni di aspetto

`dark` (predefinito) · `light` · `oled` · `system`. In più: densità (comoda/compatta), rail (auto/espansa/compressa), Orbit (sì/no), movimento, effetti, trasparenza. Sono salvati in `localStorage` con prefisso `outkast-ui-`, **mai** sincronizzati e mai legati all'identità. `public/theme-init.js` — uno script classico, bloccante, di una trentina di righe — li applica prima del primo paint, così non c'è il lampo scuro sul tema chiaro. Il file è same-origin, quindi compatibile con `script-src 'self'`.

## 4. Anatomia

```
┌ Rail (L2, comprimibile) ┐ ┌ Colonna principale (L1) ─────────────┐ ┌ Orbit (L2, nascondibile) ┐
│ logo · destinazioni     │ │ Header sticky traslucido + tab       │ │ ricerca · hashtag · persone│
│ "Scrivi una nota"       │ │   con indicatore animato             │ │ rete · relay               │
│ account + tema          │ │ Composer a pillola (L3)              │ │ (contestuale alla pagina)  │
└─────────────────────────┘ │ Note in feed aperto                  │ └────────────────────────────┘
                            └──────────────────────────────────────┘
```

- **Rail** (`src/ui/shell.js`): Home, Seguiti, Scopri, Notifiche (badge), Messaggi, Salvati, Il mio profilo e "Altro" (Articoli, Community, Lightning, Relay, Impostazioni). Sotto 900 px diventa un dock (Home, Scopri, Notifiche, Messaggi e un menu per il resto); sotto 1200 px la rail si comprime e l'Orbit si ritira in un foglio richiamabile dall'header (`.orbit-sheet`).
- **Header**: titolo, azione di login/identità (con il nome, mai la chiave), tab con indicatore che scorre. Su mobile i tab hanno una sfumatura ai bordi per segnalare lo scorrimento.
- **Orbit** (`src/ui/orbit.js`): contesto per pagina — conversazione e persone attive nel feed, partecipanti nei thread, rete e relay sempre. Le persone compaiono solo quando il profilo è noto (altrimenti si legge "Utente Nostr" per un istante).
- **Palette** (`src/ui/palette.js`, `Ctrl/Cmd+K`): pagine, persone, hashtag e note già presenti nello store; ultima riga "Cerca su Nostr: …". È `role="combobox"` con lista `listbox`, rimette il focus sull'elemento che l'ha aperta. Mentre si digita **non fa alcuna richiesta di rete**.
- **Lightbox** (`src/ui/lightbox.js`): galleria con frecce, `Esc`, focus restituito; filtra gli URL non pubblici.
- **Composer**: pillola vetro con "+" brace che si espande in editor, con allegati, flag "Contenuto NSFW o sensibile", bozza salvata.
- **Note**: avatar, nome (+ badge NIP-05 personalizzabile), `@nome · tempo`, testo con markdown sanificato, galleria media, azioni (risposta, like, zap, ripubblica, salva). Le note sensibili sono sfocate e inerti finché non vengono rivelate.
- **Impostazioni**: schede Aspetto, Filtri, Preferenze, Relay e media, Privacy, Account, Console. Il badge NIP-05 (Aspetto) ha un'anteprima dal vivo; la scheda Privacy decide se caricare avatar e immagini delle note.

## 5. Accessibilità (WCAG 2.2 AA)

- Contrasto: `--text`, `--text-2` e `--muted` ≥ 4.5:1 su L0–L3 in tutti i temi; il solo `--text-3` è sotto soglia ed è riservato a elementi decorativi. Il testo sopra la brace usa `--on-ember`.
- Focus visibile ovunque (anello brace di 2 px con scarto di 2 px, più scuro sul tema chiaro), navigazione completa da tastiera, nessuna trappola; i dialoghi restituiscono il focus.
- Ruoli: `role="search"` sul modulo di ricerca, `radiogroup` per le scelte segmentate, `combobox/listbox` nella palette, `aria-pressed` sui filtri, `aria-label` sui pulsanti che hanno solo un'icona (anche in mobile).
- Axe (`wcag2a`, `wcag2aa`, `wcag21aa`) nei test e2e: zero violazioni sulle pagine principali.
- Zoom del testo da Impostazioni senza spostare la navigazione; il layout regge 320–2560 px senza scorrimento orizzontale (verificato a 320/360/390/768/1024/1440/2560).
- Movimento, trasparenza e contrasto seguono le preferenze del sistema e hanno un controllo dedicato.
- Limite noto: non è stato eseguito un test con screen reader reale; la conformità WCAG 2.2 AA è quindi *verificata automaticamente* e per ispezione, non certificata.

## 6. Sicurezza del livello di presentazione

- CSP (generata da `scripts/build.mjs`): `script-src 'self'`, `style-src 'self'` — niente `style=` in linea; i valori dinamici (colori del badge, indicatore dei tab) passano da `el.style.setProperty` (CSSOM). L'e2e visita ogni pagina e scheda e conta le violazioni CSP: zero.
- Il contenuto delle note non entra mai nel DOM come HTML non sanificato: DOMPurify con whitelist di attributi (`ALLOW_DATA_ATTR: false`), markdown-it con `html: false`. Nomi, bio e campi di profilo passano da `escapeHtml`.
- I nomi visualizzati sono ripuliti da caratteri bidi, a larghezza zero e di riempimento (`cleanName`), così un profilo ostile non può invertire il testo o imitare un altro nome.
- Le anteprime nelle notifiche sono testo semplice (`plainPreview`), con chiavi sostituite da `@nome` e URL ridotti al dominio.

## 7. Come estendere

- Nuovo colore o superficie: aggiungere il token in `tokens.css` per **tutti** i temi (scuro, chiaro, OLED, trasparenza ridotta) e usare solo quello nel componente.
- Nuova animazione: usare i `--dur-*`, limitarsi a `transform`/`opacity`, dichiararla su un elemento realmente renderizzato, e prevedere il ramo `prefers-reduced-motion`.
- Nuova stringa: scriverla in italiano nel template, poi `node scripts/extract-ui.mjs && node scripts/sync-locales.mjs`; il test di parità blocca i cataloghi incompleti.
- Dopo ogni modifica: `npm test` e `npx playwright test`, poi `node scripts/stress-check.mjs` (contenuti ostili, overflow, chiavi in vista) e `node scripts/visual-capture.mjs` per rigenerare `docs/screenshots/after/`.
