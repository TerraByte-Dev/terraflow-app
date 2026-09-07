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

// Settings deliberately is NOT here — it lives in the titlebar next to the
// window controls (see TitleBar.tsx), which is where this app keeps it.
const BOTTOM: NavDef[] = [{ key: "help", label: "Help", icon: "help" }];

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
      {/* No wordmark here — the titlebar owns identity, and it also reports the
          active cleanup engine. Two copies of the name in one window is one
          copy too many. */}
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
