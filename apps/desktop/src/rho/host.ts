import { Channel, invoke } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";

/** What a command printed. */
export interface Output {
  code: number;
  stdout: string;
  stderr: string;
}

/** What the interface needs to know about this Mac. */
export interface About {
  home: string;
  /** The terminal that Pi opens in. */
  terminal: string;
  /** The user can type `rho` in a terminal. */
  hasCommand: boolean;
  reduceTransparency: boolean;
}

export type TrayState = "idle" | "starting" | "running" | "attention";

export interface RunOptions {
  /** The folder to run it in. The user's home folder by default. */
  cwd?: string | undefined;
  /** What to give it on stdin. */
  input?: string;
}

/** What the app's Rust side does. It has no knowledge of what rho prints. */
export interface Host {
  about(): Promise<About>;
  run(args: string[], options?: RunOptions): Promise<Output>;
  /** Run a command that prints lines while it works. `id` is for `cancel`. */
  runLines(
    id: string,
    args: string[],
    options: RunOptions,
    onLine: (line: string) => void,
  ): Promise<Output>;
  cancel(id: string): Promise<void>;
  openTerminal(args: string[], cwd?: string): Promise<void>;
  showTerminal(): Promise<void>;
  showInFinder(path: string): Promise<void>;
  /** Resolves to null if the user cancels. */
  choose(kind: "file" | "folder", title: string): Promise<string | null>;
  setTray(state: TrayState, running: number): Promise<void>;
  showMain(): Promise<void>;
  hidePanel(): Promise<void>;
  resizePanel(height: number): Promise<void>;
  quit(): Promise<void>;
  /** Tell the other window something. */
  send(
    window: "main" | "panel",
    event: string,
    payload?: unknown,
  ): Promise<void>;
  /** Resolves to a function that stops it. */
  on(event: string, handle: (payload: unknown) => void): Promise<() => void>;
}

/** The app itself. */
export const tauriHost: Host = {
  about: () => invoke("about"),
  run: (args, { cwd, input } = {}) => invoke("rho", { args, cwd, input }),
  runLines: (id, args, { cwd }, onLine) => {
    const lines = new Channel<string>();
    lines.onmessage = onLine;
    return invoke("rho_lines", { id, args, cwd, lines });
  },
  cancel: (id) => invoke("rho_cancel", { id }),
  openTerminal: (args, cwd) => invoke("open_terminal", { args, cwd }),
  showTerminal: () => invoke("show_terminal"),
  showInFinder: (path) => invoke("show_in_finder", { path }),
  choose: (kind, title) => invoke("choose", { kind, title }),
  setTray: (state, running) => invoke("set_tray", { state, running }),
  showMain: () => invoke("show_main"),
  hidePanel: () => invoke("hide_panel"),
  resizePanel: (height) => invoke("resize_panel", { height }),
  quit: () => invoke("quit"),
  send: (window, event, payload) => emitTo(window, event, payload),
  on: (event, handle) => listen(event, ({ payload }) => handle(payload)),
};
