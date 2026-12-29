import { useCallback, useEffect, useRef, useState } from "react";
import type { Plan } from "../../../../src/core/plan.ts";
import type { Operation, Preview, RhoError } from "./client.ts";
import { toRhoError, useLoaded, useRefresh, useRho } from "./context.tsx";

export interface Approval<Kind extends Plan["kind"]> {
  /** What would happen. Undefined until rho has worked it out. */
  plan: Preview<Kind> | undefined;
  error: RhoError | undefined;
  /** Something changed after the user looked, so this is a new plan. */
  changed: boolean;
  working: boolean;
  /** Do what the plan says. Resolves to whether it is done. */
  approve: () => Promise<boolean>;
}

/** Show what an operation would do, and then do exactly that. */
export function useApproval<Kind extends Plan["kind"]>(
  operation: Operation<Kind>,
): Approval<Kind> {
  const rho = useRho();
  const refresh = useRefresh();
  const key = `preview ${JSON.stringify(operation)}`;
  const { data, error, loading, reload } = useLoaded(key, () =>
    rho.preview(operation),
  );
  const [state, setState] = useState<{
    key: string;
    working?: boolean;
    changed?: boolean;
    error?: RhoError;
  }>({ key });
  const own = state.key === key ? state : undefined;
  // An old plan isn't what would happen now.
  const plan = loading || error ? undefined : data;

  // Reading it again, such as when the window gets the focus, can give a new plan.
  const seen = useRef<{ key: string; id: string }>(undefined);
  const id = plan?.id;
  useEffect(() => {
    if (!id) return;
    if (seen.current?.key === key && seen.current.id !== id)
      setState({ key, changed: true });
    seen.current = { key, id };
  }, [key, id]);

  const approve = useCallback(async () => {
    if (!plan) return false;
    setState({ key, working: true });
    try {
      await rho.approve(operation, plan.id);
      setState({ key });
      return true;
    } catch (caught) {
      const problem = toRhoError(caught);
      // The change is made. Only its new sandbox is missing, and the next
      // launch creates that.
      if (problem.code === "sandbox-not-ready") {
        setState({ key });
        return true;
      }
      if (problem.code === "changed") {
        setState({ key, changed: true });
        reload();
      } else setState({ key, error: problem });
      return false;
    } finally {
      refresh();
    }
  }, [rho, refresh, reload, key, operation, plan]);

  return {
    plan,
    error: own?.error ?? error,
    changed: own?.changed ?? false,
    working: own?.working ?? false,
    approve,
  };
}
