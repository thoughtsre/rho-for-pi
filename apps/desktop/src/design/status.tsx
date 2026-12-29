import { classes, named } from "./attributes.ts";

export type SandboxStatus = "running" | "stopped" | "starting" | "missing";

const WORDS: Record<SandboxStatus, string> = {
  running: "Running",
  stopped: "Stopped",
  starting: "Starting",
  missing: "Left behind",
};

export interface StatusProps {
  status: SandboxStatus;
  /** Show only the ring. The word becomes its label. */
  ringOnly?: boolean;
  size?: number;
}

/** Whether a sandbox is on. The ring is the bowl of the rho. */
export function Status({ status, ringOnly, size = 16 }: StatusProps) {
  const word = WORDS[status];
  const ring = (
    // biome-ignore lint/a11y/noSvgWithoutTitle: `named` gives it a label, or hides it
    <svg
      className={`rho-ring is-${status}`}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      {...named(ringOnly ? word : undefined)}
    >
      <circle cx="8" cy="8" r="6" />
      {status === "running" && (
        <circle className="rho-ring-dot" cx="8" cy="8" r="3.2" />
      )}
      {status === "missing" && <path d="M3.8 12.2l8.4-8.4" />}
    </svg>
  );
  if (ringOnly) return ring;
  return (
    <span className={`rho-status is-${status}`}>
      {ring}
      {word}
    </span>
  );
}

export interface MarkProps {
  state?: "idle" | "starting" | "running" | "attention";
  size?: number;
  /** Paint the running dot marigold. Never in the menu bar. */
  live?: boolean;
}

/** The rho. Its bowl is the sandbox, and a dot means that the sandbox is on. */
export function Mark({ state = "idle", size = 18, live }: MarkProps) {
  return (
    <svg
      className="rho-mark"
      width={size}
      height={size}
      viewBox="0 0 18 18"
      aria-hidden
    >
      <path d="M4.4 16.2V7.6" />
      {state === "attention" ? (
        <path d="M13.58 7.2A4.6 4.6 0 1 1 10.19 3.16" />
      ) : (
        <circle
          cx="9"
          cy="7.6"
          r="4.6"
          strokeDasharray={state === "starting" ? "3 2.78" : undefined}
        />
      )}
      {state === "running" && (
        <circle
          className={classes("rho-mark-dot", live && "is-live")}
          cx="9"
          cy="7.6"
          r="2"
        />
      )}
      {state === "attention" && (
        <circle className="rho-mark-dot" cx="13.6" cy="3.2" r="1.7" />
      )}
    </svg>
  );
}
