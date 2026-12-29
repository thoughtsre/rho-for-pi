import {
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { classes } from "./attributes.ts";
import { Button } from "./controls.tsx";
import { Icon, type IconName } from "./icons.tsx";
import { Mark } from "./status.tsx";

export interface NoticeProps {
  tone?: "info" | "warn" | "error";
  icon?: IconName;
  title?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
}

export function Notice({
  tone = "info",
  icon,
  title,
  action,
  children,
}: NoticeProps) {
  return (
    <div
      className={classes("rho-notice", tone !== "info" && `is-${tone}`)}
      role={tone === "error" ? "alert" : undefined}
    >
      <Icon name={icon ?? (tone === "info" ? "info" : "warning")} />
      <div className="rho-grow">
        {title && <strong>{title}</strong>}
        {typeof children === "string" ? <p>{children}</p> : children}
      </div>
      {action}
    </div>
  );
}

export interface DialogProps {
  title: ReactNode;
  text?: ReactNode;
  actions: ReactNode;
  /** Called for Escape. */
  onClose: () => void;
  children?: ReactNode;
}

/** A question over the window. The rest can't be used until it is answered. */
export function Dialog({
  title,
  text,
  actions,
  onClose,
  children,
}: DialogProps) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement;
    const app = document.getElementById("root");
    app?.setAttribute("inert", "");
    // Start on the way out, not on the button that changes something.
    box.current
      ?.querySelector<HTMLElement>("select, input, .rho-acts button")
      ?.focus();
    const listen = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
    };
    document.addEventListener("keydown", listen);
    return () => {
      document.removeEventListener("keydown", listen);
      app?.removeAttribute("inert");
      if (before instanceof HTMLElement) before.focus();
    };
  }, []);
  return createPortal(
    <div className="rho scrim">
      <div
        ref={box}
        className="rho-dialog"
        role="dialog"
        aria-modal
        aria-labelledby={id}
      >
        <div className="rho-sheet-name">
          <h2 id={id} className="t-head">
            {title}
          </h2>
          {text && <p className="mid">{text}</p>}
        </div>
        {children}
        <div className="rho-acts">{actions}</div>
      </div>
    </div>,
    document.body,
  );
}

export interface EmptyStateProps {
  title: ReactNode;
  children: ReactNode;
  action?: ReactNode;
  picture?: ReactNode;
  outlined?: boolean;
}

export function EmptyState({
  title,
  children,
  action,
  picture,
  outlined,
}: EmptyStateProps) {
  return (
    <div className={classes("rho-empty", outlined && "is-outlined")}>
      {picture ?? <Mark size={56} />}
      <div>
        <h2 className="t-head">{title}</h2>
        <p>{children}</p>
      </div>
      {action}
    </div>
  );
}

export interface MenuItem {
  label: string;
  /** Show it in red, because it deletes something. */
  deletes?: boolean;
  onSelect: () => void;
}

/** The space between a menu and its button, in pixels. */
const MENU_GAP = 6;

/** A button with a list of actions. It opens upwards if there is no room below. */
export function Menu({ label, items }: { label: string; items: MenuItem[] }) {
  const [place, setPlace] = useState<{
    top?: number;
    bottom?: number;
    right: number;
  }>();
  const button = useRef<HTMLSpanElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const open = place !== undefined;

  useLayoutEffect(() => {
    const from = button.current?.getBoundingClientRect();
    const box = list.current?.getBoundingClientRect();
    if (!open || !from || !box) return;
    const { clientHeight } = document.documentElement;
    const fitsAbove = from.top - MENU_GAP - box.height >= 0;
    if (box.bottom > clientHeight && fitsAbove)
      setPlace(({ right } = { right: 0 }) => ({
        bottom: clientHeight - from.top + MENU_GAP,
        right,
      }));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const options = () => [...(list.current?.querySelectorAll("button") ?? [])];
    options()[0]?.focus();
    const close = (event: Event) => {
      if (event.target instanceof Node && list.current?.contains(event.target))
        return;
      setPlace(undefined);
    };
    const press = (event: KeyboardEvent) => {
      const all = options();
      const at = all.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === "ArrowDown") all[(at + 1) % all.length]?.focus();
      else if (event.key === "ArrowUp") all.at(at - 1)?.focus();
      else if (event.key === "Escape" || event.key === "Tab") {
        setPlace(undefined);
        button.current?.querySelector("button")?.focus();
      } else return;
      event.preventDefault();
    };
    document.addEventListener("pointerdown", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    document.addEventListener("keydown", press);
    return () => {
      document.removeEventListener("pointerdown", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      document.removeEventListener("keydown", press);
    };
  }, [open]);

  const show = () => {
    const box = button.current?.getBoundingClientRect();
    if (box)
      setPlace({
        top: box.bottom + MENU_GAP,
        right: document.documentElement.clientWidth - box.right,
      });
  };
  return (
    <span ref={button} className="menu-button">
      <Button
        size="sm"
        kind="quiet"
        icon="more"
        label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={show}
      />
      {place &&
        createPortal(
          <div
            ref={list}
            className="rho rho-menu"
            role="menu"
            aria-label={label}
            style={place}
          >
            {items.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className={item.deletes ? "is-deleting" : undefined}
                onClick={() => {
                  setPlace(undefined);
                  item.onSelect();
                }}
              >
                {item.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </span>
  );
}

/** A picture of what Pi can open: one folder, with a ring around it. */
export function Boundary({ folder }: { folder: string }) {
  return (
    <div className="rho-boundary">
      <svg width="280" height="280" viewBox="0 0 280 280" aria-hidden>
        <circle className="boundary-ring" cx="140" cy="140" r="136" />
      </svg>
      <div className="rho-boundary-in">
        <svg width="52" height="44" viewBox="0 0 52 44" aria-hidden>
          <path
            className="boundary-folder"
            d="M2 7a4 4 0 0 1 4-4h12l6 7h22a4 4 0 0 1 4 4v23a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z"
          />
        </svg>
        <div className="t-head rho-cut">{folder}</div>
        <div className="t-cap">Pi can read and change this</div>
      </div>
    </div>
  );
}
