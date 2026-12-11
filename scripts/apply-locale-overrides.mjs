import { readFileSync, writeFileSync } from "node:fs";
const keys = [
  "Home",
  "Seguiti",
  "Follower",
  "Scopri",
  "Notifiche",
  "Messaggi",
  "Articoli",
  "Sondaggi",
  "Community",
  "Salvati",
  "Impostazioni",
  "Connetti",
  "Pubblica",
  "Mi piace",
  "Rispondi",
  "Salva",
  "Altro",
  "Chiudi",
  "Annulla",
  "Segui",
  "Non seguire più",
  "Blocca",
  "Sblocca",
  "Silenzia",
  "Riattiva",
  "Tendenze",
  "Amici di amici",
  "Per te",
  "Lingua",
  "Caricamento…",
  "Apri profilo",
];
const rows = {
  en: "Home|Following|Followers|Explore|Notifications|Messages|Articles|Polls|Communities|Bookmarks|Settings|Connect|Publish|Like|Reply|Save|More|Close|Cancel|Follow|Unfollow|Block|Unblock|Mute|Unmute|Trending|Friends of friends|For you|Language|Loading…|View profile",
  bg: "Начало|Следвани|Последователи|Открий|Известия|Съобщения|Статии|Анкети|Общности|Запазени|Настройки|Свързване|Публикувай|Харесване|Отговор|Запази|Още|Затвори|Отказ|Последвай|Спри следването|Блокирай|Отблокирай|Заглуши|Включи|Тенденции|Приятели на приятели|За теб|Език|Зареждане…|Виж профила",
  cs: "Domů|Sledovaní|Sledující|Objevovat|Oznámení|Zprávy|Články|Ankety|Komunity|Záložky|Nastavení|Připojit|Publikovat|To se mi líbí|Odpovědět|Uložit|Další|Zavřít|Zrušit|Sledovat|Přestat sledovat|Blokovat|Odblokovat|Ztišit|Zrušit ztišení|Trendy|Přátelé přátel|Pro vás|Jazyk|Načítání…|Zobrazit profil",
  da: "Hjem|Følger|Følgere|Udforsk|Notifikationer|Beskeder|Artikler|Afstemninger|Fællesskaber|Bogmærker|Indstillinger|Forbind|Udgiv|Synes godt om|Svar|Gem|Mere|Luk|Annuller|Følg|Stop med at følge|Bloker|Fjern blokering|Slå fra|Slå til|Populært|Venners venner|Til dig|Sprog|Indlæser…|Vis profil",
  de: "Startseite|Gefolgte|Follower|Entdecken|Benachrichtigungen|Nachrichten|Artikel|Umfragen|Communitys|Lesezeichen|Einstellungen|Verbinden|Veröffentlichen|Gefällt mir|Antworten|Speichern|Mehr|Schließen|Abbrechen|Folgen|Nicht mehr folgen|Blockieren|Entsperren|Stummschalten|Stummschaltung aufheben|Trends|Freunde von Freunden|Für dich|Sprache|Laden…|Profil ansehen",
  el: "Αρχική|Ακολουθείτε|Ακόλουθοι|Εξερεύνηση|Ειδοποιήσεις|Μηνύματα|Άρθρα|Δημοσκοπήσεις|Κοινότητες|Σελιδοδείκτες|Ρυθμίσεις|Σύνδεση|Δημοσίευση|Μου αρέσει|Απάντηση|Αποθήκευση|Περισσότερα|Κλείσιμο|Ακύρωση|Ακολουθήστε|Διακοπή ακολούθησης|Αποκλεισμός|Άρση αποκλεισμού|Σίγαση|Άρση σίγασης|Τάσεις|Φίλοι φίλων|Για εσάς|Γλώσσα|Φόρτωση…|Προβολή προφίλ",
  es: "Inicio|Siguiendo|Seguidores|Explorar|Notificaciones|Mensajes|Artículos|Encuestas|Comunidades|Guardados|Configuración|Conectar|Publicar|Me gusta|Responder|Guardar|Más|Cerrar|Cancelar|Seguir|Dejar de seguir|Bloquear|Desbloquear|Silenciar|Activar|Tendencias|Amigos de amigos|Para ti|Idioma|Cargando…|Ver perfil",
  et: "Avaleht|Jälgitavad|Jälgijad|Avasta|Teavitused|Sõnumid|Artiklid|Küsitlused|Kogukonnad|Järjehoidjad|Seaded|Ühenda|Avalda|Meeldib|Vasta|Salvesta|Veel|Sulge|Tühista|Jälgi|Lõpeta jälgimine|Blokeeri|Tühista blokeering|Vaigista|Tühista vaigistus|Populaarsed|Sõprade sõbrad|Sulle|Keel|Laadimine…|Vaata profiili",
  fi: "Etusivu|Seuratut|Seuraajat|Tutustu|Ilmoitukset|Viestit|Artikkelit|Kyselyt|Yhteisöt|Kirjanmerkit|Asetukset|Yhdistä|Julkaise|Tykkää|Vastaa|Tallenna|Lisää|Sulje|Peruuta|Seuraa|Lopeta seuraaminen|Estä|Poista esto|Mykistä|Poista mykistys|Suosittua|Kavereiden kaverit|Sinulle|Kieli|Ladataan…|Näytä profiili",
  fr: "Accueil|Abonnements|Abonnés|Explorer|Notifications|Messages|Articles|Sondages|Communautés|Favoris|Paramètres|Se connecter|Publier|J’aime|Répondre|Enregistrer|Plus|Fermer|Annuler|Suivre|Ne plus suivre|Bloquer|Débloquer|Masquer|Réactiver|Tendances|Amis d’amis|Pour vous|Langue|Chargement…|Voir le profil",
  ga: "Baile|Á leanúint|Leantóirí|Fiosraigh|Fógraí|Teachtaireachtaí|Ailt|Pobalbhreitheanna|Pobail|Leabharmharcanna|Socruithe|Ceangail|Foilsigh|Is maith liom|Freagair|Sábháil|Tuilleadh|Dún|Cealaigh|Lean|Ná lean a thuilleadh|Blocáil|Díbhlocáil|Balbhaigh|Díbhalbhaigh|Treochtaí|Cairde cairde|Duitse|Teanga|Á lódáil…|Féach ar an bpróifíl",
  hr: "Početna|Pratim|Pratitelji|Istraži|Obavijesti|Poruke|Članci|Ankete|Zajednice|Spremljeno|Postavke|Poveži|Objavi|Sviđa mi se|Odgovori|Spremi|Više|Zatvori|Odustani|Prati|Prestani pratiti|Blokiraj|Odblokiraj|Utišaj|Uključi|U trendu|Prijatelji prijatelja|Za tebe|Jezik|Učitavanje…|Pogledaj profil",
  hu: "Kezdőlap|Követettek|Követők|Felfedezés|Értesítések|Üzenetek|Cikkek|Szavazások|Közösségek|Könyvjelzők|Beállítások|Csatlakozás|Közzététel|Tetszik|Válasz|Mentés|Továbbiak|Bezárás|Mégse|Követés|Követés leállítása|Letiltás|Tiltás feloldása|Némítás|Némítás feloldása|Felkapott|Ismerősök ismerősei|Neked|Nyelv|Betöltés…|Profil megtekintése",
  ja: "ホーム|フォロー中|フォロワー|見つける|通知|メッセージ|記事|アンケート|コミュニティ|ブックマーク|設定|接続|投稿|いいね|返信|保存|その他|閉じる|キャンセル|フォロー|フォロー解除|ブロック|ブロック解除|ミュート|ミュート解除|トレンド|友達の友達|おすすめ|言語|読み込み中…|プロフィールを見る",
  lt: "Pradžia|Sekami|Sekėjai|Atrasti|Pranešimai|Žinutės|Straipsniai|Apklausos|Bendruomenės|Žymės|Nustatymai|Prisijungti|Skelbti|Patinka|Atsakyti|Išsaugoti|Daugiau|Uždaryti|Atšaukti|Sekti|Nebesekti|Blokuoti|Atblokuoti|Nutildyti|Įjungti|Populiaru|Draugų draugai|Jums|Kalba|Įkeliama…|Peržiūrėti profilį",
  lv: "Sākums|Sekoju|Sekotāji|Atklāt|Paziņojumi|Ziņas|Raksti|Aptaujas|Kopienas|Grāmatzīmes|Iestatījumi|Savienot|Publicēt|Patīk|Atbildēt|Saglabāt|Vairāk|Aizvērt|Atcelt|Sekot|Pārtraukt sekot|Bloķēt|Atbloķēt|Apklusināt|Ieslēgt|Populārais|Draugu draugi|Tev|Valoda|Ielādē…|Skatīt profilu",
  mt: "Paġna ewlenija|Qed issegwi|Segwaċi|Esplora|Notifiki|Messaġġi|Artikli|Stħarriġ|Komunitajiet|Salvati|Settings|Qabbad|Ippubblika|Jogħġobni|Wieġeb|Issejvja|Aktar|Agħlaq|Ikkanċella|Segwi|Tibqax issegwi|Imblokka|Żblokka|Sikket|Neħħi s-silenzju|Tendenzi|Ħbieb tal-ħbieb|Għalik|Lingwa|Qed jitgħabba…|Ara l-profil",
  nl: "Start|Volgend|Volgers|Ontdekken|Meldingen|Berichten|Artikelen|Peilingen|Community’s|Bladwijzers|Instellingen|Verbinden|Publiceren|Vind ik leuk|Beantwoorden|Opslaan|Meer|Sluiten|Annuleren|Volgen|Ontvolgen|Blokkeren|Deblokkeren|Dempen|Dempen opheffen|Trending|Vrienden van vrienden|Voor jou|Taal|Laden…|Profiel bekijken",
  pl: "Strona główna|Obserwowani|Obserwujący|Odkrywaj|Powiadomienia|Wiadomości|Artykuły|Ankiety|Społeczności|Zakładki|Ustawienia|Połącz|Opublikuj|Lubię to|Odpowiedz|Zapisz|Więcej|Zamknij|Anuluj|Obserwuj|Przestań obserwować|Zablokuj|Odblokuj|Wycisz|Wyłącz wyciszenie|Trendy|Znajomi znajomych|Dla ciebie|Język|Ładowanie…|Zobacz profil",
  pt: "Início|A seguir|Seguidores|Explorar|Notificações|Mensagens|Artigos|Sondagens|Comunidades|Guardados|Definições|Ligar|Publicar|Gosto|Responder|Guardar|Mais|Fechar|Cancelar|Seguir|Deixar de seguir|Bloquear|Desbloquear|Silenciar|Reativar|Tendências|Amigos de amigos|Para ti|Idioma|A carregar…|Ver perfil",
  ro: "Acasă|Urmăriți|Urmăritori|Explorează|Notificări|Mesaje|Articole|Sondaje|Comunități|Salvate|Setări|Conectează|Publică|Îmi place|Răspunde|Salvează|Mai multe|Închide|Anulează|Urmărește|Nu mai urmări|Blochează|Deblochează|Dezactivează sunetul|Reactivează|Tendințe|Prietenii prietenilor|Pentru tine|Limbă|Se încarcă…|Vezi profilul",
  ru: "Главная|Подписки|Подписчики|Обзор|Уведомления|Сообщения|Статьи|Опросы|Сообщества|Закладки|Настройки|Подключиться|Опубликовать|Нравится|Ответить|Сохранить|Ещё|Закрыть|Отмена|Подписаться|Отписаться|Заблокировать|Разблокировать|Скрыть|Показывать|Популярное|Друзья друзей|Для вас|Язык|Загрузка…|Открыть профиль",
  sk: "Domov|Sledovaní|Sledujúci|Objavovať|Oznámenia|Správy|Články|Ankety|Komunity|Záložky|Nastavenia|Pripojiť|Zverejniť|Páči sa mi|Odpovedať|Uložiť|Viac|Zavrieť|Zrušiť|Sledovať|Prestať sledovať|Blokovať|Odblokovať|Stíšiť|Zrušiť stíšenie|Trendy|Priatelia priateľov|Pre vás|Jazyk|Načítava sa…|Zobraziť profil",
  sl: "Domov|Sledim|Sledilci|Razišči|Obvestila|Sporočila|Članki|Ankete|Skupnosti|Zaznamki|Nastavitve|Poveži|Objavi|Všeč mi je|Odgovori|Shrani|Več|Zapri|Prekliči|Sledi|Nehaj slediti|Blokiraj|Odblokiraj|Utišaj|Vklopi|Priljubljeno|Prijatelji prijateljev|Zate|Jezik|Nalaganje…|Poglej profil",
  sv: "Hem|Följer|Följare|Utforska|Aviseringar|Meddelanden|Artiklar|Omröstningar|Gemenskaper|Bokmärken|Inställningar|Anslut|Publicera|Gilla|Svara|Spara|Mer|Stäng|Avbryt|Följ|Sluta följa|Blockera|Avblockera|Tysta|Slå på|Populärt|Vänners vänner|För dig|Språk|Laddar…|Visa profil",
  zh: "首页|正在关注|关注者|发现|通知|消息|文章|投票|社区|书签|设置|连接|发布|喜欢|回复|保存|更多|关闭|取消|关注|取消关注|屏蔽|取消屏蔽|静音|取消静音|热门|朋友的朋友|为你推荐|语言|加载中…|查看个人资料",
};
for (const [locale, row] of Object.entries(rows)) {
  const values = row.split("|");
  if (values.length !== keys.length)
    throw Error(locale + " invalid overrides " + values.length);
  const file = "public/locales/" + locale + ".json";
  let catalog;
  try {
    catalog = JSON.parse(readFileSync(file));
  } catch {
    continue;
  }
  keys.forEach((key, i) => {
    if (key in catalog) catalog[key] = values[i];
  });
  const repairs = {
    de: { "Bozza locale": "Lokaler Entwurf" },
    ga: {
      "Carica media": "Uaslódáil meáin",
      Conversazione: "Comhrá",
      Disattivato: "Díchumasaithe",
      Disconnesso: "Dícheangailte",
      "Modifica community": "Cuir an pobal in eagar",
      "Navigazione principale": "Príomhnascleanúint",
      Orbit: "Orbit",
      "Sondaggio pubblico": "Pobalbhreith phoiblí",
    },
  };
  for (const [key, value] of Object.entries(repairs[locale] || {}))
    if (key in catalog) catalog[key] = value;
  if ("Orbit" in catalog) catalog.Orbit = "Orbit";
  // The product and protocol names must remain recognizable in every language.
  for (const [key, value] of Object.entries(catalog))
    if (key === "· OUTKAST") catalog[key] = "· OUTKAST";
  if (locale === "en")
    Object.assign(catalog, {
      "Signer remoto": "Remote signer",
      "Scrivi una nota": "Write a note",
      Titolo: "Title",
      Nome: "Name",
      Descrizione: "Description",
      Messaggio: "Message",
      "Utente Nostr": "Nostr user",
      "Rete fidata attiva": "Trusted network on",
      "Rete pubblica": "Public network",
      "La tua esperienza": "Your experience",
      "Accettato dai relay": "Accepted by relays",
      Aggiungi: "Add",
      "Segna tutte come lette": "Mark all as read",
      "Nessun autore nascosto.": "No muted accounts.",
      "Suoni per like, zap e pubblicazione":
        "Sounds for likes, zaps and publishing",
      Volume: "Volume",
      Impostazioni: "Settings",
      Profilo: "Profile",
      Lingua: "Language",
      "Il tuo profilo": "Your profile",
      "Nome visualizzato": "Display name",
      "Nome utente": "Username",
      "URL immagine profilo": "Profile image URL",
      "Indirizzo Lightning": "Lightning address",
      "Salva profilo": "Save profile",
      "Verifica identificativo": "Verify identifier",
      "Nessuna persona bloccata.": "No blocked accounts.",
      "Persone bloccate": "Blocked accounts",
      "Allega foto, video o audio": "Attach a photo, video or audio",
      "Bozza locale": "Local draft",
      "Bozza salvata": "Draft saved",
      "Annulla mining": "Cancel mining",
      "Proof of work in corso…": "Mining proof of work…",
      "Connetti la tua identità.": "Connect your identity.",
      "Questo è il tuo profilo.": "This is your profile.",
      "Sblocca questa persona prima di inviare messaggi.":
        "Unblock this person before sending messages.",
      "Nessuna nota nella rete fidata.": "No notes in your trusted network.",
      "Accedi per costruire la tua rete fidata.":
        "Sign in to build your trusted network.",
      "Costruzione della rete fidata…": "Building your trusted network…",
      "Come viene ordinato il feed?": "How is the feed ranked?",
      "Carica altre note": "Load more notes",
      "NOTE RECENTI": "RECENT NOTES",
      "DALLA RETE NOSTR": "FROM THE NOSTR NETWORK",
      "LA TUA RETE": "YOUR NETWORK",
      "IL TUO SPAZIO": "YOUR SPACE",
      "OLTRE IL FEED": "BEYOND THE FEED",
      "IL TUO ACCOUNT": "YOUR ACCOUNT",
      "Apri contenuto": "Open content",
      "Amici di amici": "Friends of friends",
      "In attesa di approvazione": "Awaiting approval",
      "Pubblicazione…": "Publishing…",
      Minimo: "Minimum",
      "Opzioni avanzate": "Advanced options",
      "Carica automaticamente le immagini dei profili":
        "Automatically load profile images",
      "Carica immagine del profilo": "Load profile image",
      "I server esterni contattati vedono il tuo indirizzo IP. Le immagini restano nascoste finché non le carichi dal menu del profilo o abiliti il caricamento automatico.":
        "External servers can see your IP address. Profile images stay hidden until you load them from the profile menu or enable automatic loading.",
      "Le nuove note inviate qui rispondono alla nota selezionata. Le risposte sono visibili sui relay consultati.":
        "Notes sent here reply to the selected note. Replies come from your selected relays.",
      "Verifica zap": "Verify zaps",
      "Privacy delle connessioni": "Connection privacy",
      "Torna al feed": "Back to feed",
      "In risposta a": "Replying to",
      "Il server dell’immagine vedrà il tuo indirizzo IP.":
        "The image server will see your IP address.",
      "Puoi verificare le ricevute di una singola nota dal menu Altro. Gli zap non verificati non vengono conteggiati.":
        "Verify a note’s receipts from its More menu. Unverified zaps are excluded from the count.",
      "Verifica automaticamente gli zap contattando i provider Lightning":
        "Automatically verify zaps by contacting Lightning providers",
      "Contesto della conversazione": "Conversation context",
      "Nota selezionata": "Selected note",
      "Le immagini dei profili sono caricate su richiesta.":
        "Profile images load on request.",
      "Follower osservati sui relay selezionati: il conteggio può essere parziale.":
        "Followers observed on your selected relays; the count may be incomplete.",
    });
  const base = JSON.parse(readFileSync("public/locales/it.json"));
  for (const key of Object.keys(catalog))
    if (!(key in base)) delete catalog[key];
  writeFileSync(file, JSON.stringify(catalog, null, 2) + "\n");
}
