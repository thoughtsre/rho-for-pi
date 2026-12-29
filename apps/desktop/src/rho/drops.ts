import { useEffect, useRef, useState } from "react";
import { useRho } from "./context.tsx";

/** What Tauri sends while files are dragged over the window. */
const EVENTS = {
  enter: "tauri://drag-enter",
  drop: "tauri://drag-drop",
  leave: "tauri://drag-leave",
};

/** Take files that are dropped on the window. Resolves to whether some are over it. */
export function useDrops(onDrop: (paths: string[]) => void): boolean {
  const { host } = useRho();
  const [over, setOver] = useState(false);
  const handle = useRef(onDrop);
  handle.current = onDrop;
  useEffect(() => {
    const listening = [
      host.on(EVENTS.enter, () => setOver(true)),
      host.on(EVENTS.leave, () => setOver(false)),
      host.on(EVENTS.drop, (payload) => {
        setOver(false);
        const paths = (payload as { paths?: string[] }).paths ?? [];
        if (paths.length > 0) handle.current(paths);
      }),
    ];
    return () => {
      for (const each of listening) each.then((stop) => stop(), console.error);
    };
  }, [host]);
  return over;
}
