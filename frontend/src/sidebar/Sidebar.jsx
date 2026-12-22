import { Lockup } from "../brand/Logo.jsx";
import { useTheme } from "../theme";
import { AiAvatar, Avatar, Button, Icon, IconButton, Kbd, Menu, Segmented } from "../ui";
import { MEMORY_TYPES } from "../memoryTypes.js";
import ConversationList from "./ConversationList.jsx";

const VIEWS = [
  { value: "chats", label: "Chats" },
  { value: "archived", label: "Archived" },
];
const THEMES = [
  { value: "light", label: "Light", icon: "sun" },
  { value: "dark", label: "Dark", icon: "moon" },
  { value: "system", label: "System", icon: "monitor" },
];

// Sidebar content: header, New chat, search trigger, Chats / Archived, grouped list, user menu.
export default function Sidebar({
  user,
  shell,
  keys, // { newChat, search } display strings of the real shortcuts
  personas,
  newPersona,
  newMemory,
  onNewPersona,
  onNewMemory,
  onNewChat,
  onOpenPalette,
  showArchived,
  onViewChange,
  list, // props for <ConversationList>
  onOpenSettings,
  onOpenShortcuts,
  onOpenKnowledge,
  onLogout,
}) {
  const { preference, setPreference } = useTheme();

  const newChatItems = [
    { type: "label", label: "Persona" },
    ...personas.map((p) => ({
      id: `p-${p.id}`,
      label: p.name,
      icon: <AiAvatar name={p.name} size={18} />,
      checked: p.id === newPersona,
      closeOnSelect: false,
      onSelect: () => onNewPersona(p.id),
    })),
    { type: "separator" },
    { type: "label", label: "Memory" },
    ...MEMORY_TYPES.map((m) => ({
      id: `m-${m.id}`,
      label: m.label,
      description: m.hint,
      checked: m.id === newMemory,
      closeOnSelect: false,
      onSelect: () => onNewMemory(m.id),
    })),
  ];

  const userItems = [
    { label: "Settings", icon: "settings", onSelect: onOpenSettings },
    { type: "separator" },
    { type: "label", label: "Theme" },
    ...THEMES.map((t) => ({
      id: `t-${t.value}`,
      label: t.label,
      icon: t.icon,
      checked: preference === t.value,
      closeOnSelect: false,
      onSelect: (el) => setPreference(t.value, el),
    })),
    { type: "separator" },
    { label: "Keyboard shortcuts", icon: "keyboard", onSelect: onOpenShortcuts },
    { label: "Log out", icon: "logout", onSelect: onLogout },
  ];

  return (
    <div className="sb">
      <div className="sb-top">
        <div className="sb-head">
          <Lockup variant="full" live intro />
          <IconButton className="sb-collapse" label="Collapse sidebar" size="sm" onClick={shell.toggleSidebar}>
            <Icon name="menu" size="bar" />
          </IconButton>
          <IconButton className="side-close panel-close" label="Close menu" size="sm" onClick={() => shell.setDrawerOpen(false)}>
            <Icon name="close" size="bar" />
          </IconButton>
        </div>

        <div className="sb-new">
          <Button variant="primary" className="sb-new__main" onClick={onNewChat} aria-keyshortcuts="Control+Shift+O Meta+Shift+O">
            <Icon name="plus" />
            <span>New chat</span>
            <Kbd className="sb-new__kbd" aria-hidden="true">{keys.newChat}</Kbd>
          </Button>
          <Menu
            label="New chat options"
            items={newChatItems}
            align="end"
            trigger={(p) => (
              <IconButton {...p} className="sb-new__more" label="New chat options: persona and memory type" outline>
                <Icon name="chevronDown" />
              </IconButton>
            )}
          />
        </div>

        <button type="button" className="sb-search" onClick={onOpenPalette} aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K">
          <Icon name="search" />
          <span className="sb-search__label">Search chats and commands</span>
          <Kbd aria-hidden="true">{keys.search}</Kbd>
        </button>

        <button type="button" className="sb-knowledge" onClick={onOpenKnowledge} aria-haspopup="dialog">
          <Icon name="book" />
          <span className="sb-search__label">Knowledge base</span>
        </button>

        <Segmented label="Show" size="sm" options={VIEWS} value={showArchived ? "archived" : "chats"} onChange={(v) => onViewChange(v === "archived")} />
      </div>

      <ConversationList {...list} archivedView={showArchived} viewKey={showArchived ? "archived" : "chats"} />

      <div className="sb-foot">
        <Menu
          label="Account"
          items={userItems}
          side="top"
          align="start"
          matchWidth
          trigger={(p) => (
            <button {...p} type="button" className="sb-user" aria-label={`Account menu for ${user.name || user.email}`}>
              <Avatar src={user.avatar_url} name={user.name || user.email} size="md" />
              <span className="sb-user__text">
                <span className="sb-user__name">{user.name || "User"}</span>
                <span className="sb-user__email">{user.email}</span>
              </span>
              <Icon name="chevronsUpDown" className="sb-user__chev" />
            </button>
          )}
        />
      </div>
    </div>
  );
}
