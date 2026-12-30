import {
  type CSSProperties,
  Fragment,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { classes } from "./attributes.ts";
import { Button } from "./controls.tsx";
import { Icon, type IconName } from "./icons.tsx";
import { type SandboxStatus, Status } from "./status.tsx";

export interface SheetProps {
  title?: ReactNode;
  about?: ReactNode;
  /** The screen that this one belongs to. */
  parent?: { label: string; open: () => void } | undefined;
  actions?: ReactNode;
  /** Put the content in the middle. For a screen with only a message. */
  centred?: boolean;
  /** The space between sections. */
  gap?: 20 | 24 | 28 | 32;
  children?: ReactNode;
}

/** The white sheet that holds one screen. */
export function Sheet({
  title,
  about,
  parent,
  actions,
  centred,
  gap = 32,
  children,
}: SheetProps) {
  return (
    <main
      className={classes("rho-sheet", centred && "is-centred")}
      style={{ gap }}
    >
      {title && (
        <header className="rho-sheet-top" data-tauri-drag-region>
          <div className="rho-sheet-name">
            {parent && (
              <button type="button" className="crumb" onClick={parent.open}>
                {parent.label}
              </button>
            )}
            <h1 className="t-title">{title}</h1>
            {about && <div className="mid">{about}</div>}
          </div>
          {actions && <div className="rho-acts">{actions}</div>}
        </header>
      )}
      {children}
    </main>
  );
}

export interface SidebarItem {
  id: string;
  label: string;
  status?: SandboxStatus;
  icon?: IconName;
}

export interface SidebarProps {
  sections: { title: string; items: SidebarItem[] }[];
  current?: string | undefined;
  onSelect: (id: string) => void;
  footer?: ReactNode;
}

export function Sidebar({ sections, current, onSelect, footer }: SidebarProps) {
  return (
    <aside className="rho-sidebar" data-tauri-drag-region>
      {sections.map((section) => (
        <nav key={section.title} className="rho-nav" aria-label={section.title}>
          <p className="rho-nav-title">{section.title}</p>
          {section.items.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={item.id === current ? "page" : undefined}
              onClick={() => onSelect(item.id)}
            >
              {item.status && <Status status={item.status} ringOnly />}
              {item.icon && <Icon name={item.icon} />}
              <span className="rho-cut">{item.label}</span>
            </button>
          ))}
        </nav>
      ))}
      {footer && <div className="rho-sidebar-foot">{footer}</div>}
    </aside>
  );
}

export interface Column {
  key: string;
  title?: ReactNode;
  width?: string;
  /** Put its content at the right edge. For actions. */
  end?: boolean;
}

export interface TableProps {
  label: string;
  columns: Column[];
  /** Each row has an `id`, and the content of each column by its key. */
  rows: ({ id: string } & Record<string, ReactNode>)[];
  snug?: boolean;
  minWidth?: number;
  /** Hide the column titles, but not from a screen reader. */
  untitled?: boolean;
  /**
   * Take the height that is left on the sheet and scroll in it, while the column
   * titles stay in place. For the last thing on a sheet.
   */
  scrolls?: boolean;
  /** What to say below the column titles if there are no rows. */
  empty?: string;
}

export function Table({
  label,
  columns,
  rows,
  snug,
  minWidth,
  untitled,
  scrolls,
  empty,
}: TableProps) {
  const content = (
    <>
      <table
        className={classes(
          "rho-table",
          snug && "is-snug",
          untitled && "is-untitled",
        )}
        style={{ minWidth }}
        aria-label={label}
      >
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" style={{ width: column.width }}>
                {column.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              {columns.map((column, index) =>
                index === 0 ? (
                  <th key={column.key} scope="row">
                    {row[column.key]}
                  </th>
                ) : (
                  <td
                    key={column.key}
                    className={column.end ? "is-end" : undefined}
                  >
                    {column.end ? (
                      <div>{row[column.key]}</div>
                    ) : (
                      row[column.key]
                    )}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && empty && <p className="mid table-empty">{empty}</p>}
    </>
  );
  if (!scrolls) return <div className="rho-tablebox">{content}</div>;
  return (
    <section
      className="rho-tablebox is-scrolling"
      aria-label={label}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, so the keyboard must reach it
      tabIndex={0}
    >
      {content}
    </section>
  );
}

export interface RowProps {
  title: ReactNode;
  note?: ReactNode;
  leading?: ReactNode;
  action?: ReactNode;
}

/** One line of a list. Put rows in a `<ul>`. */
export function Row({ title, note, leading, action }: RowProps) {
  return (
    <li className="rho-row">
      {leading}
      <div className="rho-grow">
        <div className="rho-cut">{title}</div>
        {note && <div className="t-cap rho-cut">{note}</div>}
      </div>
      {action}
    </li>
  );
}

/** Holds cards, in as many columns as fit. */
export function CardGrid({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <ul className="rho-cards" aria-label={label}>
      {children}
    </ul>
  );
}

export interface CardProps {
  title: string;
  /** How much is inside. Leave out zeros, and keep the same order on every card. */
  counts: { count: number; label: string }[];
  onClick: () => void;
}

/** A group that opens its own page. Put cards in a `CardGrid`. */
export function Card({ title, counts, onClick }: CardProps) {
  // The spaces keep the words apart in the button's name.
  return (
    <li>
      <button type="button" className="rho-card" onClick={onClick}>
        <span className="t-head">{title}</span>{" "}
        <span className="rho-card-counts">
          {counts.map(({ count, label }) => (
            <Fragment key={label}>
              <span>
                <b>{count}</b> {label}
              </span>{" "}
            </Fragment>
          ))}
        </span>
      </button>
    </li>
  );
}

export function Tag({
  tone,
  children,
}: {
  tone?: "live" | "warn";
  children: ReactNode;
}) {
  return (
    <span className={classes("rho-tag", tone && `is-${tone}`)}>{children}</span>
  );
}

/** Copy text, and say so for a moment. */
export function CopyButton({
  text,
  quiet,
  label,
}: {
  text: string;
  quiet?: boolean;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1600);
  };
  return (
    <Button
      size="sm"
      kind={quiet ? "quiet" : "standard"}
      label={copied ? undefined : label}
      onClick={copy}
    >
      {copied ? "Copied" : "Copy"}
    </Button>
  );
}

/** Something to paste into a terminal, or a path. */
export function Command({
  children,
  action,
}: {
  children: string;
  action?: ReactNode;
}) {
  return (
    <div className="rho-command">
      <code className="mono rho-grow rho-cut">{children}</code>
      {action ?? <CopyButton text={children} />}
    </div>
  );
}

/** The app's window. */
export function Window({
  sidebar,
  children,
  style,
}: {
  sidebar?: ReactNode;
  children: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <div
      className={classes("rho-window is-clear", !sidebar && "is-alone")}
      style={style}
    >
      {sidebar}
      {children}
    </div>
  );
}
