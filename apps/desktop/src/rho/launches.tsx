import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import type { LaunchEvent, LaunchTarget, RhoError } from "./client.ts";
import { toRhoError, useRefresh, useRho } from "./context.tsx";

export const STEPS = ["folder", "sandbox", "copy", "network", "open"] as const;
export type Step = (typeof STEPS)[number];
type Plan = Extract<LaunchEvent, { type: "plan" }>;

/** One launch, from the click until Pi's terminal is open. */
export interface Launch {
  id: string;
  target: LaunchTarget;
  /** The folder that Pi will see. */
  folder: string;
  /** Continue the latest session. */
  latest: boolean;
  phase: "working" | "open" | "failed";
  /** The step that is going on, or that failed. */
  step: Step;
  plan?: Plan;
  /** What the sandbox was before. */
  was?: "missing" | "stopped" | "running" | undefined;
  error?: RhoError;
}

interface Launches {
  all: Launch[];
  /** The last launch of this folder, unless it was cancelled or dismissed. */
  find: (folder: string) => Launch | undefined;
  start: (
    target: LaunchTarget,
    folder: string,
    latest?: boolean,
  ) => Promise<"open" | "failed" | "cancelled">;
  cancel: (folder: string) => void;
  /** Forget a launch that failed. */
  dismiss: (folder: string) => void;
}

const LaunchContext = createContext<Launches | undefined>(undefined);

/** Keeps launches going while the user looks at another screen. */
export function LaunchProvider({ children }: { children: ReactNode }) {
  const rho = useRho();
  const refresh = useRefresh();
  const [all, setAll] = useState<Launch[]>([]);
  const current = useRef(new Map<string, string>());

  const start = useCallback<Launches["start"]>(
    async (target, folder, latest = false) => {
      if (current.current.has(folder)) return "cancelled";
      const id = crypto.randomUUID();
      current.current.set(folder, id);
      const isCurrent = () => current.current.get(folder) === id;
      const change = (update: Partial<Launch>) => {
        if (isCurrent())
          setAll((launches) =>
            launches.map((launch) =>
              launch.id === id ? { ...launch, ...update } : launch,
            ),
          );
      };
      const first: Launch = {
        id,
        target,
        folder,
        latest,
        phase: "working",
        step: "folder",
      };
      setAll((launches) => [
        ...launches.filter((launch) => launch.folder !== folder),
        first,
      ]);
      try {
        await rho.prepareLaunch(id, target, (event) => {
          if (event.type === "plan") change({ plan: event });
          else if (event.type === "started") change({ step: event.step });
          else if (event.type === "done" && event.step === "sandbox")
            change({ was: event.was });
        });
        if (!isCurrent()) return "cancelled";
        change({ step: "open" });
        await rho.openPi(target, latest);
        change({ phase: "open" });
        return "open";
      } catch (error) {
        if (!isCurrent()) return "cancelled";
        change({ phase: "failed", error: toRhoError(error) });
        return "failed";
      } finally {
        if (isCurrent()) current.current.delete(folder);
        refresh();
      }
    },
    [rho, refresh],
  );

  const forget = useCallback((folder: string) => {
    setAll((launches) => launches.filter((launch) => launch.folder !== folder));
  }, []);

  const cancel = useCallback(
    (folder: string) => {
      const id = current.current.get(folder);
      current.current.delete(folder);
      forget(folder);
      if (id) rho.cancel(id).catch(console.error);
    },
    [rho, forget],
  );

  const launches = useMemo<Launches>(
    () => ({
      all,
      find: (folder) => all.find((launch) => launch.folder === folder),
      start,
      cancel,
      dismiss: forget,
    }),
    [all, start, cancel, forget],
  );
  return <LaunchContext value={launches}>{children}</LaunchContext>;
}

export function useLaunches(): Launches {
  const launches = useContext(LaunchContext);
  if (!launches) throw new Error("This needs a LaunchProvider around it.");
  return launches;
}
