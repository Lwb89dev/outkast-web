import {
  createElement,
  House,
  Users,
  Compass,
  BookOpen,
  ChartNoAxesColumn,
  Bell,
  MessageCircle,
  Bookmark,
  Zap,
  UserRound,
  Settings2,
  Radio,
  Plus,
  Search,
  KeyRound,
  Sun,
  Moon,
  Orbit,
  X,
  ArrowUpRight,
  Heart,
  Repeat2,
  Quote,
  Trash2,
  UserPlus,
  UserCheck,
  VolumeX,
  Ellipsis,
  Send,
  ImagePlus,
  Check,
  ShieldCheck,
  RefreshCw,
  LogIn,
  LogOut,
  ChevronLeft,
  Copy,
  Pencil,
  LockKeyhole,
} from "lucide";
const icons = {
  home: House,
  users: Users,
  discover: Compass,
  articles: BookOpen,
  polls: ChartNoAxesColumn,
  notifications: Bell,
  messages: MessageCircle,
  bookmarks: Bookmark,
  zap: Zap,
  profile: UserRound,
  settings: Settings2,
  relays: Radio,
  plus: Plus,
  search: Search,
  key: KeyRound,
  sun: Sun,
  moon: Moon,
  orbit: Orbit,
  close: X,
  external: ArrowUpRight,
  like: Heart,
  repost: Repeat2,
  quote: Quote,
  delete: Trash2,
  follow: UserPlus,
  following: UserCheck,
  mute: VolumeX,
  more: Ellipsis,
  send: Send,
  media: ImagePlus,
  check: Check,
  shield: ShieldCheck,
  refresh: RefreshCw,
  login: LogIn,
  logout: LogOut,
  back: ChevronLeft,
  copy: Copy,
  pencil: Pencil,
  lock: LockKeyhole,
};
// Only application-owned names reach this helper. SVGs never contain event content.
const markup = new Map();
export function icon(name, size = 20) {
  const key = name + ":" + size;
  if (markup.has(key)) return markup.get(key);
  const svg = createElement(icons[name] || icons.orbit, {
    width: size,
    height: size,
    "stroke-width": 1.8,
    "aria-hidden": "true",
    focusable: "false",
    class: "icon",
  }).outerHTML;
  markup.set(key, svg);
  return svg;
}
export function labelButton(button, name, label) {
  if (
    button.dataset.uiLabel === name + ":" + label &&
    button.querySelector("svg")
  )
    return;
  button.dataset.uiLabel = name + ":" + label;
  const text = document.createElement("span");
  text.className = "button-label";
  text.textContent = label;
  button.innerHTML = icon(name);
  button.append(text);
}
