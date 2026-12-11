# Confine fra contenuti e operazioni autorizzate

Il riferimento di regressione è la [segnalazione Primal #253 e il commento indicato dall’utente](https://github.com/PrimalHQ/primal-web-app/issues/253#issuecomment-7577217804). L’issue contiene una nota con un URI `javascript:` camuffato mediante una URL HTTPS nel suffisso. Il commento descrive conseguenze che includono richieste di firma, tentativi di pagamento ed esfiltrazione; questi effetti non sono stati riprodotti su Primal durante questo lavoro.

Il payload in `tests/fixtures/primal-253.json` è esclusivamente un dato di test. Non viene eseguito né vengono scaricate le risorse che cita.

## Difese implementate

- Gli URL sono analizzati nella loro interezza. Non basta contenere o terminare con una URL nota. `javascript:`, `data:`, URL relative a protocollo, credenziali incorporate e caratteri di controllo non vengono accettati come link web.
- I riferimenti Nostr vengono decodificati e possono produrre solo rotte interne note per chiavi pubbliche, note, articoli e community. Le chiavi private non sono riferimenti navigabili o modalità di accesso.
- Le note vengono convertite da testo con escaping; il Markdown degli articoli disabilita HTML e linkificazione automatica. Il risultato viene ulteriormente sanitizzato con DOMPurify e una lista limitata di tag e attributi. Immagini Markdown ed embed restano link, senza iframe o caricamento automatico.
- La build genera una Content Security Policy con `script-src 'self'`, senza `unsafe-inline` o `unsafe-eval`, e blocca frame, oggetti e base URL iniettate. La CSP via meta riguarda la build statica, non il server Vite di sviluppo; i test controllano sia la policy emessa sia il DOM generato.
- Le firme dell’identità passano da un adattatore che confronta l’hash dell’evento richiesto con quello restituito dal signer e verifica firma, autore, tipo e sessione. Un evento validamente firmato con contenuto o tag diversi viene rifiutato.
- Leggere note, articoli, sondaggi, risultati o community non chiama `sign_event` né NWC. Firma e pagamento sono collegati a operazioni esplicite; l’autenticazione NIP-42 è una preferenza separata per i relay configurati.
- Gli URL di autorizzazione del signer remoto sono validati come HTTPS, mostrati e aperti solo su scelta dell’utente. Il client non naviga automaticamente e non carica script dal signer.
- La cache pubblica conserva tombstone NIP-09 controllate per autore e timestamp delle versioni indirizzabili. Un altro autore non può far sparire un evento; una cancellazione ricevuta prima dell’evento viene applicata quando questo arriva.
- Gli esiti delle pubblicazioni sono registrati per relay. Il nuovo tentativo ripete lo stesso evento solo alle destinazioni mancanti e non è utilizzato per ritentare automaticamente pagamenti NWC.
- Le ricevute zap sono validate rispetto al provider LNURL del destinatario, alla richiesta firmata, all’oggetto, all’importo, all’hash della descrizione e agli eventuali LNURL/preimage. Il conteggio elimina i duplicati dello stesso payment hash e non tratta una ricevuta come prova trustless del pagamento.
- Il protocollo NIP-46 usa un pool distinto, una chiave temporanea locale e il pubkey utente restituito da `get_public_key`, che può differire dalla chiave del bunker. Il pairing verifica il segreto tramite nostr-tools, ha scadenza e può essere annullato. Il logout tenta la chiusura remota e cancella i dati locali; la revoca sul signer resta verificabile nell’app del signer.
- Token NWC, chiavi di trasporto e messaggi privati decifrati restano in memoria. Le liste private decifrate non vengono riversate nella persistenza o nei pulsanti di esportazione pubblica. Il service worker conserva solo i file statici dell’interfaccia.

Un signer remoto riduce l’esposizione della chiave dell’identità, ma un client compromesso potrebbe comunque tentare operazioni delegate. La sanitizzazione e la separazione fra rendering e azioni sono quindi necessarie anche con NIP-46.

## Verifica

I test includono il payload segnalato, Markdown con HTML e URI ostili, risposte del signer alterate, sessioni scadute, pairing con un segreto errato, ciclo RPC NIP-46 reale su trasporto simulato, preservazione delle liste private e flussi DOM senza firme durante la lettura.

Le verifiche sono locali e simulate. Non costituiscono un audit completo né una prova di interoperabilità con tutti i browser, signer, wallet e relay. Non sono stati pubblicati eventi reali o effettuati pagamenti durante i test.

## Profili, WoT e localizzazione

Gli avatar sono URL HTTPS validati e caricati soltanto su consenso, con CORS, senza credenziali/referrer/redirect e limiti di dimensione/concorrenza; vengono mostrati come Blob raster. Gli host senza CORS mantengono il fallback all’iniziale. I profili in cache conservano gli eventi originali e vengono riverificati prima dell’uso. Le liste del grafo sono firmate e aggiornate per autore; duplicare un contatto in una lista non aggiunge una conferma. Un hash PoW è valido solo con firma, nonce e difficoltà coerenti; non rende attendibile un autore esterno al WoT.

La verifica degli eventi ricostruisce i campi canonici prima di controllare la firma, evitando di fidarsi del Symbol di memoizzazione copiato da un altro oggetto. I risultati del mining vengono confrontati con tutti i campi originali, salvo il tag nonce, prima di passare al signer.

La policy pubblica limita le connessioni a quattro relay scelti e non pubblica segretamente su un relay suggerito da terzi. Il blocco locale viene applicato anche alla ricezione e all’invio dei DM. Non implica cancellazione dei contenuti dai relay o dagli altri client.

I cataloghi di lingua aggiornano testo e attributi accessibili, non `innerHTML`, e ignorano i contenuti degli utenti. Sono generati localmente: nessun account, post, messaggio, nsec o token NWC viene mandato a un traduttore. La revisione linguistica umana resta necessaria prima della produzione.

## Ingressi, privacy e disponibilità

Frame relay, eventi prima dell’hash, cache, sottoscrizioni, verifiche zap e code di decifratura hanno budget espliciti. Un relay che supera i limiti viene chiuso e sospeso temporaneamente. JSON esterno viene letto in streaming con un limite e un timeout. La verifica automatica delle ricevute zap è disattivata inizialmente; il consenso è nelle impostazioni o nell’azione sulla singola nota.

Il modello Nginx aggiunge header HTTP (compreso `frame-ancestors`), distribuzione statica con percorsi ammessi, GET/HEAD e limiti di richieste/connessioni. Il collaudo locale non equivale a protezione contro attacchi volumetrici. Non è stato eseguito alcun deploy. Per difese, misure e limiti residui, consultare [PERFORMANCE-SECURITY.md](PERFORMANCE-SECURITY.md).
