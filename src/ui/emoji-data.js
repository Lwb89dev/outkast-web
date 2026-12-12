// The emoji picker's catalogue: plain Unicode, grouped, with a short list of the ones used last.
const words = (value) => value.trim().split(/\s+/);
export const EMOJI_GROUPS = Object.freeze([
  { id: "faces", label: "Facce", icon: "😀", items: words("😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😋 😛 😜 🤪 😝 🤗 🤭 🤫 🤔 🫡 🤐 😐 😑 😶 😏 😒 🙄 😬 😮‍💨 🤥 😌 😔 😪 😴 😷 🤒 🤕 🤢 🤮 🥵 🥶 🥴 😵 🤯 🤠 🥳 😎 🤓 🧐 😕 😟 🙁 😮 😯 😲 😳 🥺 🥹 😦 😧 😨 😰 😥 😢 😭 😱 😖 😣 😞 😓 😩 😫 🥱 😤 😡 😠 🤬 😈 👿 💀 💩 🤡 👻 👽 🤖") },
  { id: "people", label: "Persone e gesti", icon: "👍", items: words("👍 👎 👌 🤌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ ✋ 🤚 🖐️ 🖖 👋 🤝 🙏 ✍️ 💪 🦾 👏 🙌 🫶 👐 🤲 🫵 🫰 🧠 👀 👁️ 👅 👄 🫂 🙋 🙆 🙅 🤷 🤦 💁 🙇 🧑‍💻 👨‍🚀 🦸 🧙 🧛 🧟") },
  { id: "hearts", label: "Cuori e simboli", icon: "❤️", items: words("❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❤️‍🔥 💕 💞 💓 💗 💖 💘 💝 💯 ✨ ⭐ 🌟 💫 ⚡ 🔥 💥 💢 💤 💬 🗯️ ♾️ ✅ ❌ ❓ ❗ ⚠️ 🚫 🔔 🔒 🔓 🔑 ➕ ➖ ➡️ ⬅️ ⬆️ ⬇️ 🔄 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪") },
  { id: "nature", label: "Natura e animali", icon: "🌿", items: words("🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🙈 🙉 🙊 🐔 🐧 🐦 🦅 🦉 🦇 🐺 🐗 🐴 🦄 🐝 🦋 🐌 🐞 🐢 🐍 🦎 🐙 🦑 🦀 🐠 🐬 🐳 🦈 🐘 🦒 🦓 🦘 🐕 🐈 🌵 🌲 🌳 🌴 🌱 🌿 🍀 🍁 🍄 🌸 🌹 🌻 🌞 🌝 🌙 ⭐ ☁️ ⛅ 🌧️ ⛈️ ❄️ 🌈 🌊 🔥") },
  { id: "food", label: "Cibo e bevande", icon: "🍕", items: words("🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🥑 🥦 🥕 🌽 🌶️ 🥔 🍞 🥐 🥖 🧀 🥚 🍳 🥓 🥩 🍗 🍔 🍟 🍕 🌭 🥪 🌮 🌯 🥗 🍝 🍜 🍣 🍱 🍤 🍙 🍚 🍦 🍩 🍪 🎂 🍰 🍫 🍬 🍿 ☕ 🍵 🥤 🍺 🍻 🥂 🍷 🥃 🍸 🍹 🍾") },
  { id: "activity", label: "Attività e viaggi", icon: "🎮", items: words("⚽ 🏀 🏈 ⚾ 🎾 🏐 🏉 🎱 🏓 🏸 🥊 🥋 ⛳ 🏹 🎣 🎿 🛹 🏄 🏊 🚴 🏋️ 🧗 🎯 🎮 🕹️ 🎲 🧩 🎨 🎬 🎤 🎧 🎸 🎹 🥁 🎺 🎻 🚗 🚕 🚌 🏎️ 🚲 🛵 ✈️ 🚀 🛸 🚁 ⛵ 🚢 🏠 🏔️ 🏖️ 🌋 🗺️ 🧭 ⛺ 🎡 🎢 🎪") },
  { id: "objects", label: "Oggetti", icon: "💡", items: words("💡 🔦 🕯️ 💰 💸 💳 💎 🪙 ⚖️ 🔧 🔨 🛠️ ⚙️ 🧰 🔬 🔭 📡 💻 🖥️ ⌨️ 🖱️ 📱 ☎️ 📷 📹 🎥 📺 📻 🔋 🔌 📦 📬 📝 ✏️ 🖊️ 📚 📖 📰 🔖 🏷️ 📌 📎 ✂️ 🗑️ 🛡️ ⏰ ⌛ 🧭 🪫 🎁 🎉 🎊 🏆 🥇 🥈 🥉 🏅 🎖️") },
  { id: "flags", label: "Bandiere", icon: "🏴", items: words("🏳️ 🏴 🏁 🚩 🏴‍☠️ 🇮🇹 🇪🇺 🇺🇸 🇬🇧 🇫🇷 🇩🇪 🇪🇸 🇵🇹 🇨🇭 🇦🇹 🇧🇪 🇳🇱 🇸🇪 🇳🇴 🇫🇮 🇩🇰 🇮🇪 🇬🇷 🇵🇱 🇨🇿 🇭🇺 🇷🇴 🇧🇬 🇭🇷 🇺🇦 🇨🇦 🇲🇽 🇧🇷 🇦🇷 🇨🇱 🇨🇴 🇯🇵 🇰🇷 🇨🇳 🇮🇳 🇦🇺 🇳🇿 🇿🇦 🇸🇻 🇵🇦") },
]);

export const RECENT_EMOJI_KEY = "outkast-recent-emoji";
const MAX_RECENT = 16;
const ALL = new Set(EMOJI_GROUPS.flatMap((group) => group.items));

export function recentEmoji(storage = globalThis.localStorage) {
  try {
    const list = JSON.parse(storage.getItem(RECENT_EMOJI_KEY));
    return (Array.isArray(list) ? list : []).filter((e) => ALL.has(e)).slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}
export function rememberEmoji(emoji, storage = globalThis.localStorage) {
  if (!ALL.has(emoji)) return recentEmoji(storage);
  const next = [emoji, ...recentEmoji(storage).filter((e) => e !== emoji)].slice(0, MAX_RECENT);
  try {
    storage.setItem(RECENT_EMOJI_KEY, JSON.stringify(next));
  } catch {}
  return next;
}
