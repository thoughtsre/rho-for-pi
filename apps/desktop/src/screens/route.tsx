import { createContext, useContext } from "react";

/** The screens of the main window. */
export type Route =
  /** The first screen that makes sense: setup, no projects yet, or a project. */
  | { screen: "home" }
  | { screen: "welcome" }
  | { screen: "new-project"; folder?: string; profile?: string }
  | { screen: "project"; id: string }
  | { screen: "launch"; id: string; folder: string }
  | { screen: "ask" }
  | { screen: "library" }
  /**
   * `forProject` is the folder on the "New project" screen that asked for a
   * profile. It can be empty. The app goes back there afterwards.
   */
  | { screen: "add-resource"; path?: string; forProject?: string }
  | { screen: "profiles" }
  /** Without a name, a new profile. */
  | { screen: "profile"; name?: string; forProject?: string }
  | { screen: "models" }
  /** `model` is the only one to tick, if there is one. */
  | { screen: "add-server"; url?: string; model?: string }
  | { screen: "sandboxes" }
  | { screen: "check" };

const RouteContext = createContext<(route: Route) => void>(() => {});
export const RouteProvider = RouteContext.Provider;

/** Open another screen. */
export const useOpen = () => useContext(RouteContext);
