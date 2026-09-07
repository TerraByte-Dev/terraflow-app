import { font } from "../tokens/values";
import { theme } from "./theme";
import { Icon, type IconName } from "./icons";

export type Page =
  | "home"
  | "insights"
  | "dictionary"
  | "snippets"
  | "style"
  | "transforms"
  | "scratchpad"
  | "settings"
  | "help";

type NavDef = { key: Page; label: string; icon: IconName };

const MAIN: NavDef[] = [
  { key: "home", label: "Home", icon: "home" },
  { key: "insights", label: "Insights", icon: "insights" },
  { key: "dictionary", label: "Dictionary", icon: "dictionary" },
  { key: "snippets", label: "Snippets", icon: "snippets" },
  { key: "style", label: "Style", icon: "style" },
  { key: "transforms", label: "Transforms", icon: "transforms" },
  { key: "scratchpad", label: "Scratchpad", icon: "scratchpad" },
];

const BOTTOM: NavDef[] = [
  { key: "settings", label: "Settings", icon: "settings" },
  { key: "help", label: "Help", icon: "help" },
];

function NavItem({ item, active, onClick }: { item: NavDef; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={active ? "phosphor-glow" : undefined}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 11,
        width: "100%",
        textAlign: "left",
        border: "none",
        borderLeft: `2px solid ${active ? theme.accent : "transparent"}`,
        cursor: "pointer",
        padding: "8px 11px",
        borderRadius: 0,
        fontSize: 14,
        fontFamily: font.lcd,
        letterSpacing: "0.05em",
        textTransform: "uppercase",
        color: active ? theme.accent : theme.textBody,
        background: active ? theme.accentSoft : "transparent",
        transition: "background 120ms ease, color 120ms ease, border-color 120ms ease",
      }}
    >
      <Icon name={item.icon} size={17} style={{ color: active ? theme.accent : theme.textMuted }} />
      {item.label}
    </button>
  );
}

export function Sidebar({ page, setPage }: { page: Page; setPage: (p: Page) => void }) {
  return (
    <aside
      className="term-grid"
      style={{
        width: 230,
        flex: "0 0 230px",
        borderRight: `1px solid ${theme.borderStrong}`,
        display: "flex",
        flexDirection: "column",
        padding: "20px 14px 16px",
      }}
    >
      {/* Wordmark + Local badge */}
      <div style={{ display: "flex", alignItems: "center", gap: 9, padding: "0 8px 20px" }}>
        <span
          className="phosphor-glow"
          style={{
            fontFamily: font.display,
            fontSize: 26,
            lineHeight: 1,
            letterSpacing: "0.02em",
            color: theme.accent,
          }}
        >
          TerraFlow
          <span className="term-caret" style={{ marginLeft: 2 }}>
            _
          </span>
        </span>
        <span
          style={{
            fontFamily: font.lcd,
            fontSize: 10,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
            color: theme.accentBright,
            background: theme.accentSoft,
            border: `1px solid ${theme.accentSoftBorder}`,
            borderRadius: 3,
            padding: "2px 6px",
          }}
        >
          Local
        </span>
      </div>

      <nav style={{ display: "flex", flexDirection: "column", gap: 3 }}>
        {MAIN.map((n) => (
          <NavItem key={n.key} item={n} active={page === n.key} onClick={() => setPage(n.key)} />
        ))}
      </nav>

      <div style={{ flex: 1 }} />

      <nav style={{ display: "flex", flexDirection: "column", gap: 3, paddingTop: 12, borderTop: `1px solid ${theme.border}` }}>
        {BOTTOM.map((n) => (
          <NavItem key={n.key} item={n} active={page === n.key} onClick={() => setPage(n.key)} />
        ))}
      </nav>
    </aside>
  );
}
