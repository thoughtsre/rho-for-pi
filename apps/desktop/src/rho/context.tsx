import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { type Rho, RhoError } from "./client.ts";
import type { About } from "./host.ts";

interface Shared {
  rho: Rho;
  about: About;
  results: Results;
  /** Goes up when everything on screen should be read again. */
  version: number;
  refresh: () => void;
}

/** The last results, so that a screen shows something at once, and all of it agrees. */
class Results {
  private readonly found = new Map<string, unknown>();
  private readonly reading = new Map<
    string,
    { version: number; result: Promise<unknown> }
  >();
  private readonly listeners = new Set<() => void>();

  get = (key: string) => this.found.get(key);

  listen = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Several screens that read the same thing at once share one command. */
  async read(
    key: string,
    version: number,
    load: () => Promise<unknown>,
    again: boolean,
  ): Promise<void> {
    const running = this.reading.get(key);
    if (running && running.version === version && !again) {
      await running.result;
      return;
    }
    const result = load();
    const mine = { version, result };
    this.reading.set(key, mine);
    try {
      const data = await result;
      // A later read has newer data.
      if (this.reading.get(key) !== mine) return;
      this.found.set(key, data);
      for (const listener of this.listeners) listener();
    } finally {
      if (this.reading.get(key) === mine) this.reading.delete(key);
    }
  }
}

const RhoContext = createContext<Shared | undefined>(undefined);

const UNKNOWN: About = {
  home: "",
  terminal: "Terminal",
  hasCommand: false,
  reduceTransparency: false,
};

/** Gives every screen the same rho, and reads again when the window gets focus. */
export function RhoProvider({
  rho,
  children,
}: {
  rho: Rho;
  children: ReactNode;
}) {
  const [about, setAbout] = useState(UNKNOWN);
  const [version, setVersion] = useState(0);
  const [results] = useState(() => new Results());
  const refresh = useCallback(() => setVersion((before) => before + 1), []);

  useEffect(() => {
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: read it again with the rest
  useEffect(() => {
    rho.host.about().then((found) => {
      setAbout(found);
      document.documentElement.classList.toggle(
        "is-solid",
        found.reduceTransparency,
      );
    }, console.error);
  }, [rho, version]);

  const shared = useMemo(
    () => ({ rho, about, results, version, refresh }),
    [rho, about, results, version, refresh],
  );
  return <RhoContext value={shared}>{children}</RhoContext>;
}

function useShared(): Shared {
  const shared = useContext(RhoContext);
  if (!shared) throw new Error("This needs a RhoProvider around it.");
  return shared;
}

export const useRho = () => useShared().rho;
export const useAbout = () => useShared().about;
/** Read everything on screen again, such as after a change. */
export const useRefresh = () => useShared().refresh;

/** Such as `~/code/my-app`. */
export function useShortPath(): (path: string) => string {
  const { home } = useAbout();
  return useCallback(
    (path) =>
      home && (path === home || path.startsWith(`${home}/`))
        ? `~${path.slice(home.length)}`
        : path,
    [home],
  );
}

export interface Loaded<Result> {
  /** The last result. Stays while a new one is read. */
  data: Result | undefined;
  error: RhoError | undefined;
  loading: boolean;
  reload: () => void;
}

interface LoadOptions {
  /** Read again with the other things on screen. True by default. */
  refreshes?: boolean;
  /** Also read again this often, in milliseconds. */
  every?: number | undefined;
  /** Use the last result if there is one, until something asks again. */
  reuses?: boolean | undefined;
}

/** Read something from rho. Things with the same key share their last result. */
export function useLoaded<Result>(
  key: string,
  load: () => Promise<Result>,
  { refreshes = true, every, reuses = false }: LoadOptions = {},
): Loaded<Result> {
  const { results, version } = useShared();
  const data = useSyncExternalStore(results.listen, () => results.get(key));
  const [state, setState] = useState<{
    key: string;
    error?: RhoError | undefined;
    loading: boolean;
    turn: number;
  }>({
    key,
    loading: true,
    turn: 0,
  });
  const latest = useRef(load);
  latest.current = load;
  const lastTurn = useRef(0);
  const reload = useCallback(
    () => setState((before) => ({ ...before, turn: before.turn + 1 })),
    [],
  );
  const shownVersion = refreshes ? version : 0;

  useEffect(() => {
    let current = true;
    const again = lastTurn.current !== state.turn;
    lastTurn.current = state.turn;
    const isKnown = reuses && !again && results.get(key) !== undefined;
    setState((before) => ({
      ...before,
      ...(before.key !== key && { key, error: undefined }),
      loading: !isKnown,
    }));
    if (isKnown) return;
    results.read(key, shownVersion, latest.current, again).then(
      () => {
        if (current)
          setState((before) => ({
            ...before,
            key,
            error: undefined,
            loading: false,
          }));
      },
      (error) => {
        if (current)
          setState((before) => ({
            ...before,
            key,
            error: toRhoError(error),
            loading: false,
          }));
      },
    );
    return () => {
      current = false;
    };
  }, [results, key, shownVersion, state.turn, reuses]);

  useEffect(() => {
    if (!every) return;
    const timer = setInterval(reload, every);
    return () => clearInterval(timer);
  }, [every, reload]);

  const isNew = state.key !== key;
  return {
    data: data as Result | undefined,
    error: isNew ? undefined : state.error,
    loading: isNew || state.loading,
    reload,
  };
}

export function toRhoError(error: unknown): RhoError {
  if (error instanceof RhoError) return error;
  return new RhoError(error instanceof Error ? error.message : String(error));
}

export interface Task {
  running: boolean;
  error: RhoError | undefined;
  /** Do something once at a time. Resolves to whether it worked. */
  run: (work: () => Promise<unknown>) => Promise<boolean>;
  clear: () => void;
}

/** Runs a change, and reads everything again afterwards. */
export function useTask(): Task {
  const refresh = useRefresh();
  const [state, setState] = useState<{ running: boolean; error?: RhoError }>({
    running: false,
  });
  const busy = useRef(false);
  const run = useCallback(
    async (work: () => Promise<unknown>) => {
      if (busy.current) return false;
      busy.current = true;
      setState({ running: true });
      try {
        await work();
        setState({ running: false });
        return true;
      } catch (error) {
        setState({ running: false, error: toRhoError(error) });
        return false;
      } finally {
        busy.current = false;
        refresh();
      }
    },
    [refresh],
  );
  const clear = useCallback(() => setState({ running: false }), []);
  return { running: state.running, error: state.error, run, clear };
}

/** The projects, for the sidebar and the lists. */
export function useProjects() {
  const rho = useRho();
  return useLoaded("projects", rho.projects);
}

/** Also read every 30 seconds, because sandboxes stop on their own. */
export function useSandboxes() {
  const rho = useRho();
  return useLoaded("sandboxes", rho.sandboxes, { every: 30_000 });
}

/** The models in the file, and which keys are stored. Doesn't ask the servers. */
export function useModels({ every }: Pick<LoadOptions, "every"> = {}) {
  const rho = useRho();
  return useLoaded("models", () => rho.models(false), { every });
}

/** All API keys: for models, for other services, and what else `sbx` has. */
export function useKeys({ every }: Pick<LoadOptions, "every"> = {}) {
  const rho = useRho();
  return useLoaded("keys", rho.keys, { every });
}

/** The remote MCP servers. `useServers` has those with models. */
export function useMcpServers({ every }: Pick<LoadOptions, "every"> = {}) {
  const rho = useRho();
  return useLoaded("mcp servers", rho.mcpServers, { every });
}

export function useProfiles() {
  const rho = useRho();
  return useLoaded("profiles", rho.profiles);
}

/**
 * What each server offers. Read when the screen opens, and again only when asked.
 * With `reuses`, a screen that opens takes what another one has read.
 */
export function useServers({ reuses }: Pick<LoadOptions, "reuses"> = {}) {
  const rho = useRho();
  return useLoaded("servers", () => rho.models(true), {
    refreshes: false,
    reuses,
  });
}
