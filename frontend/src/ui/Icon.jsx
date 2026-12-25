import {
  AlignLeft, Archive, ArrowBigUpDash, ArrowDown, WrapText, Braces, FileText, Layers, Share2, Users, ArrowUp, Check, ChevronDown, ChevronsUpDown, CircleAlert, Eye, EyeOff, Copy, Download, Ellipsis, Keyboard, LogOut, Monitor, Moon,
  Maximize2, Minimize2, Scan, ZoomIn, ZoomOut, PanelLeft, PanelRight, Pencil, Pin, PinOff, Plus, RotateCw, Search, Settings2, Square, Sun, ThumbsDown, ThumbsUp, Trash2, X,
  ArrowLeft, Camera, Info, Minus, Palette, ShieldCheck, User, WifiOff, Paperclip, File as FileIcon, Mic, Volume2,
  MessageSquare, Cpu, Send, Save, Clock,
  Command, ArrowBigUp, Option, Sparkles, Code, Map, Lightbulb, BookOpen, ChartColumn, Calendar, PenLine, CircleHelp, Eraser, Wrench,
} from "lucide-react";

// ONE icon wrapper so size, stroke and colour stay consistent. Lucide only.
// Defaults: 16px in dense UI, 18px in top bars, strokeWidth 1.5, colour = currentColor.
const ICONS = {
  mic: Mic,
  volume: Volume2,
  paperclip: Paperclip,
  file: FileIcon,
  info: Info,
  user: User,
  palette: Palette,
  shield: ShieldCheck,
  arrowLeft: ArrowLeft,
  camera: Camera,
  minus: Minus,
  wifiOff: WifiOff,
  pin: Pin,
  unpin: PinOff,
  archive: Archive,
  delete: Trash2,
  menu: PanelLeft,
  export: Download,
  memory: PanelRight,
  search: Search,
  send: ArrowUp,
  stop: Square, // always filled
  copy: Copy,
  check: Check,
  regenerate: RotateCw,
  thumbUp: ThumbsUp,
  thumbDown: ThumbsDown,
  more: Ellipsis,
  settings: Settings2,
  sun: Sun,
  moon: Moon,
  monitor: Monitor,
  logout: LogOut,
  plus: Plus,
  close: X,
  eye: Eye,
  eyeOff: EyeOff,
  alert: CircleAlert,
  capsLock: ArrowBigUpDash,
  rename: Pencil,
  chevronDown: ChevronDown,
  chevronsUpDown: ChevronsUpDown,
  keyboard: Keyboard,
  layers: Layers,
  wrap: WrapText,
  arrowDown: ArrowDown,
  edit: Pencil,
  alignLeft: AlignLeft,
  users: Users,
  share: Share2,
  fileText: FileText,
  braces: Braces,
  fit: Scan,
  zoomIn: ZoomIn,
  zoomOut: ZoomOut,
  maximize: Maximize2,
  minimize: Minimize2,
  stepMessage: MessageSquare,
  stepReason: Cpu,
  stepStream: Send,
  stepRemember: Save,
  clock: Clock,
  keyCmd: Command,
  keyShift: ArrowBigUp,
  keyOpt: Option,
  sparkles: Sparkles,
  code: Code,
  map: Map,
  lightbulb: Lightbulb,
  book: BookOpen,
  chart: ChartColumn,
  calendar: Calendar,
  penLine: PenLine,
  quiz: CircleHelp,
  eraser: Eraser,
  wrench: Wrench,
};
export const ICON_NAMES = Object.keys(ICONS);
export const ICON_SIZES = { dense: 16, bar: 18 };

// size: "dense" (16) | "bar" (18) | a number
export function Icon({ name, size = "dense", strokeWidth = 1.5, className = "", ...rest }) {
  const Cmp = ICONS[name];
  if (!Cmp) return null;
  const px = typeof size === "number" ? size : ICON_SIZES[size];
  return (
    <Cmp
      className={["icon", className].filter(Boolean).join(" ")}
      width={px}
      height={px}
      strokeWidth={strokeWidth}
      color="currentColor"
      fill={name === "stop" ? "currentColor" : "none"}
      aria-hidden="true"
      focusable="false"
      {...rest}
    />
  );
}

// Toggling icons: crossfade (140ms) plus a 4px translate / small rotate (Copy <-> Check, Sun <-> Moon).
// `names` = all states, `active` = the one to show. Reduced motion: opacity only.
export function IconSwap({ names, active, size = "dense", strokeWidth, variant }) {
  const px = typeof size === "number" ? size : ICON_SIZES[size];
  return (
    <span className={["icon-swap", variant && `icon-swap--${variant}`].filter(Boolean).join(" ")} style={{ width: px, height: px }}>
      {names.map((n) => (
        <span key={n} className="icon-swap__item" data-active={n === active}>
          <Icon name={n} size={px} strokeWidth={strokeWidth} />
        </span>
      ))}
    </span>
  );
}
