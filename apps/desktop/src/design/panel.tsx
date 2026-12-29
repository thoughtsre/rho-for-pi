import type { ReactNode } from "react";
import { type SandboxStatus, Status } from "./status.tsx";

/** Opens from the rho in the menu bar. */
export function MenuBarPanel({ children }: { children: ReactNode }) {
  return <main className="rho-panel">{children}</main>;
}

export interface PanelSectionProps {
  title?: string;
  /** Space around free content. Rows and items have their own. */
  pad?: boolean;
  children: ReactNode;
}

export function PanelSection({ title, pad, children }: PanelSectionProps) {
  return (
    <section className="rho-panel-section" aria-label={title}>
      {title && <h2 className="rho-panel-title">{title}</h2>}
      {pad ? <div className="rho-panel-pad">{children}</div> : children}
    </section>
  );
}

export interface PanelRowProps {
  status: SandboxStatus;
  title: string;
  note?: string | undefined;
  action?: ReactNode;
}

export function PanelRow({ status, title, note, action }: PanelRowProps) {
  return (
    <div className="rho-panel-row">
      <Status status={status} ringOnly />
      <div className="rho-grow">
        <div className="rho-cut">{title}</div>
        {note && <div className="t-cap rho-cut">{note}</div>}
      </div>
      {action}
    </div>
  );
}

/** A menu command. */
export function PanelItem({
  onSelect,
  children,
}: {
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" className="rho-panel-item" onClick={onSelect}>
      {children}
    </button>
  );
}
