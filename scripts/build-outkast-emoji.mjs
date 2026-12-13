// Original vector expression system, based on the OUTKAST design master.
// Every Unicode face has an explicit expression; no random facial variants.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const faces = JSON.parse(readFileSync("scripts/outkast-faces.json", "utf8"));
const specifications = `
😀 open grin
😃 big grin
😄 smile grin
😁 smile teeth
😆 squint grin
😅 smile grin sweat
🤣 squint huge roll tears
😂 smile huge tears
🙂 open smile
🙃 open smile upside
🫠 half smirk melt
🫫 squint teeth crack
😉 wink smirk
😊 smile smile blush
😇 smile smile halo
🥰 smile smile hearts blush
😍 heart grin
🤩 star grin
😘 wink kiss kissheart
😗 open kiss
☺️ closed smile blush
😚 closed kiss blush
😙 smile kiss
🥲 open smile tear
😋 smile tongue
😛 open tongue
😜 wink tongue
🤪 zany tongue
😝 squint tongue
🤑 dollar tongue money
🤗 smile smile hug
🤭 smile absent cover
🫢 wide absent cover
🫣 wide flat peek
🤫 open kiss shush
🤔 half flat think raised
🫡 open smile salute
🤐 open zip
🤨 half flat raised
😐 open flat
😑 closed flat
😶 open absent
🫥 small flat dotted
😶‍🌫️ open absent clouds
😏 half smirk
😒 half frown annoyed
🙄 roll flat
😬 open teeth
😮‍💨 closed open exhale
🤥 open flat nose
🫨 big open shake
🙂‍↔️ closed smile shakehorizontal
🙂‍↕️ closed smile shakevertical
😌 closed smile relieved
😔 closed frown worried
😪 closed open sleepy
🤤 half smile drool
😴 closed open sleep
🫩 half flat bags
😷 half absent mask
🤒 half flat thermometer sweat
🤕 half frown bandage
🤢 squint wave nausea
🤮 squint open vomit
🤧 squint absent tissue
🥵 half open hot sweat
🥶 big teeth cold
🥴 zany wave woozy
😵 cross open
😵‍💫 spiral open
🤯 big open explode
🤠 open grin cowboy
🥳 smile open party
🥸 open flat disguise
😎 sunglasses smirk
🤓 glasses teeth
🧐 monocle flat raised
😕 open diagonal
🫤 half diagonal
😟 open frown worried
🙁 open frown
☹️ big deepfrown
😮 open open
😯 small open
😲 big scream
😳 big flat blush
🫪 zany scream distorted
🥺 plead frown worried
🥹 plead smile teary
😦 open deepfrown
😧 big deepfrown worried
😨 big open fear
😰 big frown sweat fear
😥 open frown sweat
😢 open frown tear
😭 closed scream waterfalls
😱 big scream scream
😖 squint wave worried
😣 squint frown
😞 closed deepfrown
😓 closed frown sweat
😩 squint deepfrown worried
😫 closed scream worried
🥱 closed scream yawn
😤 closed frown steam angry
😡 open frown angry rage
😠 open flat angry
🤬 open absent angry swear
😈 open smirk horns angry
👿 open frown horns angry
💀 skull teeth skull
☠️ skull teeth skull bones
💩 open grin swirl
🤡 smile grin clown
👹 open teeth ogre angry
👺 half frown goblin nose angry
👻 zany tongue ghost
👽 alien smile alien
👾 cross teeth invader
🤖 robot teeth robot
😺 open grin cat
😸 smile grin cat
😹 smile huge cat tears
😻 heart smile cat
😼 half smirk cat
😽 closed kiss cat
🙀 big scream cat
😿 open frown cat tear
😾 half frown cat angry
🙈 smile smile see
🙉 open grin hear
🙊 open absent speak
`;
const specs = new Map(specifications.trim().split("\n").map((row) => {
  const [emoji, eyes, mouth, ...flags] = row.trim().split(/\s+/);
  return [emoji, { eyes, mouth, flags: new Set(flags) }];
}));
const ink = "#4a1f12";
const path = (d, attrs = "") => `<path d="${d}" ${attrs}/>`;
const line = (d, attrs = "") => path(d, `${/\bfill=/.test(attrs) ? "" : 'fill="none"'} ${/\bstroke=/.test(attrs) ? "" : `stroke="${ink}"`} ${/\bstroke-width=/.test(attrs) ? "" : 'stroke-width="4"'} stroke-linecap="round" stroke-linejoin="round" ${attrs}`);
const circle = (x, y, r, color, attrs = "") => `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" ${attrs}/>`;
const ellipse = (x, y, rx, ry, color, attrs = "") => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${color}" ${attrs}/>`;
const heart = (x, y, scale = 1) => `<g transform="translate(${x} ${y}) scale(${scale})">${path("M0 5C-12-5-12-14-5-15C-1-16 0-12 0-12C0-12 3-17 8-15C18-11 10-2 0 5", 'fill="#f54066" stroke="#c3284b" stroke-width="1"')}</g>`;
const star = (x, y, r = 11) => {
  const pts = Array.from({ length: 10 }, (_, i) => { const a = i * Math.PI / 5 - Math.PI / 2, n = i % 2 ? r * .46 : r; return `${x + Math.cos(a) * n},${y + Math.sin(a) * n}`; });
  return `<polygon points="${pts.join(" ")}" fill="#ffe477" stroke="#db8e26" stroke-width="1.5"/>`;
};
const drop = (x, y, size = 1) => `<g transform="translate(${x} ${y}) scale(${size})">${path("M0-12C-1-5-9 2-7 8C-5 17 8 16 8 7C8 2 2-7 0-12", 'fill="#62cef3" stroke="#2791c7" stroke-width="1"')}${ellipse(-2, 5, 2, 4, "#c2f4ff")}</g>`;
const hand = (x, y, rotation = 0, scale = 1) => `<g transform="translate(${x} ${y}) rotate(${rotation}) scale(${scale})">${path("M-10 5V-12Q-10-18-6-15L-3-3V-17Q-1-23 2-16L4-3L7-14Q10-18 12-11L10 2Q20-1 18 5L10 15Q-2 24-10 5", 'fill="url(#hand)" stroke="#ce481e" stroke-width="2"')}</g>`;
function eye(x, type, right = false) {
  if (["heart", "star", "dollar"].includes(type)) return type === "heart" ? heart(x, 65, .9) : type === "star" ? star(x, 58, 12) : `<text x="${x}" y="68" font-family="sans-serif" font-size="25" font-weight="900" text-anchor="middle" fill="${ink}">$</text>`;
  if (type === "closed") return line(`M${x - 8} 61Q${x} 66 ${x + 8} 61`);
  if (type === "smile" || (type === "wink" && !right)) return line(`M${x - 9} 64Q${x} 50 ${x + 9} 62`);
  if (type === "squint") return line(right ? `M${x + 7} 52L${x - 4} 60L${x + 7} 66` : `M${x - 7} 52L${x + 4} 60L${x - 7} 66`);
  if (type === "cross") return line(`M${x - 7} 53L${x + 7} 67M${x + 7} 53L${x - 7} 67`);
  if (type === "spiral") return line(`M${x} 61C${x + 8} 68 ${x + 11} 50 ${x} 50C${x - 16} 50 ${x - 13} 74 ${x + 4} 72`);
  if (type === "half") return ellipse(x, 63, 7, 5, ink) + line(`M${x - 9} 58H${x + 9}`);
  if (type === "roll") return ellipse(x, 60, 10, 12, "#fff8e4") + ellipse(x, 53, 5, 5, ink);
  if (type === "robot") return `<rect x="${x - 10}" y="50" width="20" height="20" rx="4" fill="${ink}"/>` + `<rect x="${x - 5}" y="54" width="7" height="9" rx="2" fill="#8fefc5"/>`;
  if (type === "skull") return ellipse(x, 61, 10, 12, ink);
  if (type === "alien") return `<g transform="rotate(${right ? 22 : -22} ${x} 61)">${ellipse(x, 61, 9, 14, ink)}</g>`;
  const big = ["big", "wide", "plead", "zany"].includes(type), rx = big ? 9 : type === "small" ? 4 : 7;
  const ry = type === "zany" ? right ? 7 : 13 : type === "small" ? 5 : big ? 13 : 10;
  return ellipse(x, 61, rx, ry, ink) + circle(x + 2, 57, big ? 3.8 : 2.5, "#fff7e8") + (type === "plead" ? ellipse(x, 67, 6, 3, "#9b6239") + circle(x - 3, 64, 2, "white") : "");
}
function mouth(type) {
  if (type === "absent") return "";
  if (type === "smile") return line("M47 85Q64 98 82 82");
  if (type === "smirk") return line("M52 91Q74 99 88 79M83 79Q90 77 92 83");
  if (type === "frown") return line("M48 94Q64 82 81 93");
  if (type === "deepfrown") return path("M46 96Q64 74 84 96Q65 89 46 96", `fill="${ink}"`);
  if (type === "flat") return line("M49 89H79");
  if (type === "diagonal") return line("M48 94L81 83");
  if (type === "wave") return line("M43 91Q49 82 56 91T69 91T83 91");
  if (type === "kiss") return line("M60 79L68 85L60 91L69 96");
  if (type === "open") return ellipse(65, 90, 8, 11, ink);
  if (type === "scream") return ellipse(65, 92, 12, 17, ink) + ellipse(65, 102, 6, 4, "#ea727a");
  if (type === "zip") return line("M42 88H86", 'stroke-width="3"') + [46, 54, 62, 70, 78].map((x) => line(`M${x} 84V92`, 'stroke-width="2"')).join("") + `<rect x="81" y="87" width="7" height="12" rx="2" fill="#ffe38a" stroke="${ink}" stroke-width="2"/>`;
  if (type === "teeth") return `<rect x="42" y="79" width="45" height="19" rx="7" fill="#fff7de" stroke="${ink}" stroke-width="3"/>` + line("M44 88H85M53 81V96M64 81V96M75 81V96", 'stroke-width="1.5"');
  const huge = type === "huge";
  const open = path(huge ? "M40 79Q65 87 91 77Q91 109 65 110Q42 109 40 79" : "M43 80Q64 92 88 78Q83 104 64 104Q47 103 43 80", `fill="${ink}"`);
  if (type === "tongue") return open + path("M61 91Q70 87 78 92V102Q78 116 65 113Q58 111 61 91", 'fill="#f77c87" stroke="#cd495c" stroke-width="1.5"') + line("M70 97V105", 'stroke="#d85462" stroke-width="1.5"');
  return open + path("M47 82Q65 92 85 81L81 88Q64 96 50 89Z", 'fill="#fff8e1"') + ellipse(66, huge ? 106 : 101, 9, 4, "#ee7c80");
}

function render(face) {
  const spec = specs.get(face.emoji);
  if (!spec) throw new Error("Missing expression: " + face.name);
  const { eyes, mouth: lips, flags: f } = spec;
  const head = "M18 60C18 35 35 24 59 25C73 18 88 24 94 10C105 21 100 32 92 36C106 43 111 58 110 74L111 86C113 109 94 117 64 117C34 118 16 110 17 85Z";
  let back = "", front = "";
  if (f.has("halo")) back += ellipse(64, 24, 35, 7, "none", 'stroke="#74ceec" stroke-width="6"');
  if (f.has("horns")) back += path("M25 42Q10 19 27 16L44 34M86 34L105 16Q118 37 103 48", 'fill="#bc3b20"');
  if (f.has("cat")) back += path("M18 55L18 17L46 33M85 34L111 17L111 61", 'fill="url(#skin)" stroke="#cf481a" stroke-width="2"');
  if (f.has("bones")) back += line("M19 93L108 120M18 119L109 93", 'stroke="#fff0c7" stroke-width="8"');
  let body = ellipse(15, 69, 11, 14, "url(#skin)") + ellipse(113, 69, 11, 14, "url(#skin)")
    + ellipse(15, 69, 5, 7, "#ca481d") + ellipse(113, 69, 5, 7, "#ca481d")
    + path(head, 'fill="url(#skin)" stroke="#d84b1e" stroke-width="1.5"')
    + path("M23 56C26 38 42 30 59 32C74 25 86 30 95 19Q86 39 64 38C45 36 32 43 23 56", 'fill="#ffe0a2" opacity=".4"')
    + path("M108 66L110 86C112 106 94 115 65 115Q38 116 25 103C55 113 99 109 108 66", 'fill="#b93110" opacity=".23"');
  const cheeks = f.has("blush") || f.has("hearts") || f.has("clown");
  body += ellipse(31, 78, cheeks ? 11 : 8, 6, cheeks ? "#f66b67" : "#ffa459", 'opacity=".8"') + ellipse(96, 78, cheeks ? 11 : 8, 6, cheeks ? "#f66b67" : "#ffa459", 'opacity=".8"');
  if (f.has("angry")) body += line("M31 43L53 50M78 50L99 41", 'stroke-width="5"');
  else if (f.has("worried") || f.has("fear")) body += line("M32 46Q45 48 52 39M77 39Q84 48 98 46");
  else if (f.has("raised")) body += line("M30 43Q40 30 53 37M78 45L98 44");
  else if (!["smile", "closed", "squint", "sunglasses", "robot"].includes(eyes)) body += line("M32 43Q43 38 51 43M78 43Q88 37 98 41", 'stroke-width="3"');
  if (["glasses", "monocle", "sunglasses"].includes(eyes)) {
    body += eye(43, "open") + eye(85, "open", true);
    if (eyes === "sunglasses") body += path("M25 50L57 53L55 69Q45 78 31 69ZM71 53L103 50L99 69Q84 79 74 69Z", `fill="${ink}"`) + line("M56 56Q64 52 73 56") + line("M34 54L42 57M80 57L90 54", 'stroke="#b5a3a0" stroke-width="3"');
    else {
      body += circle(85, 61, 15, "none", `stroke="${ink}" stroke-width="3"`);
      if (eyes === "glasses") body += circle(43, 61, 15, "none", `stroke="${ink}" stroke-width="3"`) + line("M58 60H70");
      else body += line("M100 67L106 98", 'stroke-width="2"');
    }
  } else body += eye(43, eyes) + eye(85, eyes, true);
  body += mouth(lips);
  if (f.has("sweat")) front += drop(102, 42, .8);
  if (f.has("tear") || f.has("teary")) front += drop(91, 82, .6);
  if (f.has("tears")) front += drop(25, 82, .75) + drop(104, 79, .75);
  if (f.has("waterfalls")) front += path("M31 66H45L49 109H31ZM79 66H93L99 109H79Z", 'fill="#62cef3" opacity=".9"') + line("M37 73L39 108M85 73L88 108", 'stroke="#c6f5ff" stroke-width="3"');
  if (f.has("hearts")) front += heart(19, 39, .7) + heart(108, 38, .7) + heart(103, 105, .6);
  if (f.has("kissheart")) front += heart(91, 91, .7);
  if (f.has("money")) front += `<text x="69" y="108" font-family="sans-serif" font-size="17" font-weight="bold" text-anchor="middle" fill="#2a7c43">$</text>`;
  if (f.has("hug")) front += hand(22, 99, -50, .8) + hand(108, 99, 50, .8);
  if (f.has("cover") || f.has("speak")) front += hand(65, 91, -80, .95);
  if (f.has("peek") || f.has("see")) front += hand(38, 63, -10, .95) + (f.has("see") ? hand(88, 63, 10, .95) : hand(90, 78, 40, .65));
  if (f.has("hear")) front += hand(13, 69, -25, .9) + hand(116, 69, 25, .9);
  if (f.has("think")) front += hand(77, 102, 60, .75);
  if (f.has("salute")) front += hand(102, 45, -65, .8);
  if (f.has("shush")) front += `<rect x="61" y="75" width="9" height="35" rx="4.5" fill="url(#hand)" stroke="#ce481e" stroke-width="2"/>`;
  if (f.has("yawn")) front += hand(79, 100, -25, .8);
  if (f.has("nose")) front += path("M61 71Q102 61 101 70Q100 77 65 78", 'fill="url(#hand)" stroke="#c7481c" stroke-width="2"');
  if (f.has("bags")) front += line("M33 72Q43 77 52 72M76 72Q86 78 96 72", 'stroke="#c24d27" stroke-width="3"');
  if (f.has("sleep") || f.has("sleepy")) front += `<text x="91" y="33" font-size="23" font-family="sans-serif" font-weight="900" fill="#794b99">Z</text><text x="106" y="21" font-size="14" font-family="sans-serif" font-weight="900" fill="#794b99">z</text>`;
  if (f.has("sleepy")) front += drop(69, 89, .6);
  if (f.has("drool")) front += path("M76 90Q86 90 83 108Q78 119 74 109Z", 'fill="#6bd0ee"');
  if (f.has("mask")) front += line("M21 73L41 82M88 82L108 73", 'stroke="#e9f9ff"') + `<rect x="35" y="75" width="59" height="29" rx="9" fill="#e9f9ff" stroke="#9fc6da" stroke-width="2"/>` + line("M44 85H85M44 94H85", 'stroke="#b2d8e6" stroke-width="2"');
  if (f.has("thermometer")) front += `<g transform="rotate(28 84 94)"><rect x="76" y="79" width="9" height="36" rx="4" fill="white" stroke="#8eb9d1" stroke-width="2"/><rect x="79" y="94" width="3" height="17" fill="#e85554"/></g>`;
  if (f.has("bandage")) front += `<g transform="rotate(-19 64 37)"><rect x="27" y="24" width="76" height="19" rx="7" fill="#fff3d4"/><rect x="53" y="24" width="22" height="19" rx="3" fill="#e7c797"/></g>`;
  if (f.has("nausea") || f.has("vomit")) front += ellipse(32, 78, 10, 7, "#bcc36b", 'opacity=".75"') + ellipse(96, 78, 10, 7, "#bcc36b", 'opacity=".75"');
  if (f.has("vomit")) front += path("M53 90Q64 84 77 90L82 113Q77 120 70 115Q59 123 55 114Q45 119 48 111Z", 'fill="#9ec957" stroke="#64923c" stroke-width="2"');
  if (f.has("tissue")) front += path("M41 78L68 83L94 78L89 106L65 117L38 102Z", 'fill="#fff8eb" stroke="#d6dbe0" stroke-width="2"') + hand(96, 103, 40, .65);
  if (f.has("cold")) front += line("M29 77V87M41 78V87M88 78V87M99 77V88", 'stroke="#a9e3f7" stroke-width="5"') + star(14, 33, 8) + line("M111 28V44M103 36H119M106 30L116 42M106 42L116 30", 'stroke="#a9e3f7" stroke-width="2"');
  if (f.has("hot") || f.has("rage")) front += ellipse(30, 78, 12, 7, "#e0482d", 'opacity=".7"') + ellipse(98, 78, 12, 7, "#e0482d", 'opacity=".7"');
  if (f.has("steam") || f.has("exhale")) front += path("M43 83Q33 78 26 84Q10 78 10 92Q4 105 21 107Q33 115 42 104Q55 100 43 83", 'fill="#fff8df" opacity=".95"') + (f.has("steam") ? path("M85 83Q95 78 102 84Q118 78 118 92Q124 105 107 107Q95 115 86 104Q73 100 85 83", 'fill="#fff8df"') : "");
  if (f.has("clouds")) front += [ [23, 86, 21], [45, 99, 21], [77, 101, 23], [104, 88, 21] ].map(([x,y,r]) => circle(x,y,r,"#f6eadb",'opacity=".95"')).join("");
  if (f.has("dotted")) front += path(head, 'fill="#fff1d2" opacity=".35" stroke="#8f5c34" stroke-width="3" stroke-dasharray="3 6"');
  if (f.has("crack")) front += line("M65 32L58 45L68 53L59 69L69 80L64 98", 'stroke="#bc3918" stroke-width="3"');
  if (f.has("melt")) front += path("M17 92Q30 100 43 97L48 114Q55 127 61 114L65 102L86 104L92 116Q100 122 103 108L111 91Q101 114 66 117Q31 118 17 92", 'fill="url(#skin)"');
  if (f.has("explode")) front += path("M29 41L18 21L39 24L41 7L56 22L66 2L76 23L95 8L94 28L114 27L102 45", 'fill="#ffd35c" stroke="#de5a28" stroke-width="3"') + star(16, 13, 5) + star(114, 13, 5);
  if (f.has("cowboy")) front += path("M24 36Q20 9 44 23L64 16L83 23Q105 9 101 38Q120 28 118 42Q66 61 12 42Q8 29 24 36", 'fill="#a05a2c" stroke="#643519" stroke-width="3"') + line("M27 37Q64 48 100 37", 'stroke="#f7c665" stroke-width="5"');
  if (f.has("party")) front += path("M76 36L87 2L111 33Z", 'fill="#7d79d5" stroke="#55409a" stroke-width="2"') + line("M79 24L105 24", 'stroke="#f5cb6b"') + path("M72 91L110 94L110 103L73 97", 'fill="#f3d170"') + line("M11 30L18 35M17 16L22 23M112 52L121 49", 'stroke="#eb6c94"');
  if (f.has("disguise")) front += line("M25 43H55M73 43H104", 'stroke-width="7"') + ellipse(64, 76, 11, 15, "#d95d25") + path("M64 88Q52 72 42 92Q51 104 64 94Q78 105 87 92Q75 73 64 88", `fill="${ink}"`);
  if (f.has("swear")) front += `<rect x="37" y="76" width="55" height="26" rx="6" fill="${ink}"/><text x="64" y="95" font-family="sans-serif" font-weight="900" font-size="17" text-anchor="middle" fill="#fff0cd">#@!*</text>`;
  if (f.has("skull")) front += path("M60 75L68 75L65 82Z", `fill="${ink}"`) + line("M45 99H84M51 94V105M64 94V106M77 94V105", 'stroke-width="2"');
  if (f.has("swirl")) front += path("M38 31Q39 18 60 23Q78 27 83 10Q98 25 80 37Q65 43 47 38", 'fill="url(#skin)" stroke="#c1441b" stroke-width="2"');
  if (f.has("clown")) front += circle(64, 76, 9, "#f24b47") + circle(17, 47, 10, "#f9643d") + circle(110, 47, 10, "#f9643d");
  if (f.has("ogre")) front += path("M37 99L44 82L50 99M79 99L87 82L92 98", 'fill="#fff1c6"');
  if (f.has("goblin")) front += path("M46 26L56 16L66 25L75 16L88 28", 'fill="#782e1c"');
  if (f.has("ghost")) front += path("M24 52Q28 26 52 24L64 15L76 24Q104 28 108 52L99 62Q85 35 64 38Q41 35 30 62Z", 'fill="#fff4da"');
  if (f.has("alien")) front += line("M62 43L64 33L66 43", 'stroke="#c5471f" stroke-width="2"');
  if (f.has("invader")) front += path("M27 39H39V27H49V40H79V27H89V39H102V52H92V44H37V52H27Z", `fill="${ink}"`);
  if (f.has("robot")) front += line("M65 26V15", 'stroke="#82472b"') + circle(65, 12, 5, "#b3e8c0") + circle(25, 92, 4, "#fff1c5") + circle(103, 92, 4, "#fff1c5");
  if (f.has("cat")) front += line("M18 75L34 79M15 87L32 86M95 79L111 75M96 86L115 87", 'stroke-width="2"') + path("M59 76Q64 71 69 76L64 81Z", 'fill="#c25039"');
  if (f.has("shake") || f.has("shakehorizontal")) front += line("M9 35Q0 57 7 82M119 35Q128 57 121 82", 'stroke="#d68038" stroke-width="3"');
  if (f.has("shakevertical")) front += line("M39 10Q64 1 87 9M39 122Q64 127 87 122", 'stroke="#d68038" stroke-width="3"');
  const rotation = f.has("upside") ? 180 : f.has("roll") ? -22 : f.has("woozy") ? -9 : 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128" role="img"><title>OUTKAST — ${face.name}</title><defs><radialGradient id="skin" cx="32%" cy="26%" r="85%"><stop stop-color="#ffb653"/><stop offset=".38" stop-color="#ff7c37"/><stop offset=".76" stop-color="#f26325"/><stop offset="1" stop-color="#c23d17"/></radialGradient><linearGradient id="hand" x2=".8" y2="1"><stop stop-color="#ffba69"/><stop offset="1" stop-color="#f57232"/></linearGradient></defs>${back}<g transform="rotate(${rotation} 64 64)">${body}${front}</g></svg>`;
}
mkdirSync("public/emoji/outkast", { recursive: true });
const seen = new Set();
const manifest = faces.map((face) => {
  let short = "outkast_" + face.name.replace(/face|with |smiling |and /g, "").trim().replace(/[^a-z0-9]+/g, "_").slice(0, 24).replace(/_$/, "");
  if (seen.has(short)) short = "outkast_" + face.code.replace(/-/g, "_");
  seen.add(short);
  writeFileSync(`public/emoji/outkast/${face.code}.svg`, render(face));
  return { ...face, shortcode: short, path: `/emoji/outkast/${face.code}.png` };
});
writeFileSync("src/ui/outkast-emoji.json", JSON.stringify(manifest) + "\n");
writeFileSync("public/emoji/outkast/pack.json", JSON.stringify({ kind: 30030, content: "OUTKAST — 132 original mascot expressions", tags: [["d", "outkast-faces"], ["title", "OUTKAST faces"], ...manifest.map((e) => ["emoji", e.shortcode, "https://outkast.app" + e.path])] }, null, 2) + "\n");
console.log(`Built ${manifest.length} original mascot faces. Export PNGs with scripts/render-outkast-emoji.mjs.`);
