import { createContext, useContext } from "react";

/** What the user filled in on the "New project" screen. */
export interface NewProjectForm {
  /** As the user typed it, so it can be empty. */
  folder?: string;
  /** Null for no profile, and undefined if the user didn't pick. */
  profile?: string | null | undefined;
}

/** The screens of the main window. */
export type Route =
  /** The first screen that makes sense: setup, no projects yet, or a project. */
  | { screen: "home" }
  | { screen: "welcome" }
  | ({ screen: "new-project" } & NewProjectForm)
  | { screen: "project"; id: string }
  | { screen: "launch"; id: string; folder: string }
  | { screen: "ask" }
  | { screen: "library" }
  /**
   * `forProject` is there if the "New project" screen asked for a profile. The
   * app goes back to that form afterwards.
   */
  | { screen: "add-resource"; path?: string; forProject?: NewProjectForm }
  | { screen: "profiles" }
  /** Without a name, a new profile. */
  | { screen: "profile"; name?: string; forProject?: NewProjectForm }
  | { screen: "models" }
  /** `model` is the only one to tick, if there is one. */
  | { screen: "add-server"; url?: string; model?: string }
  | { screen: "sandboxes" }
  | { screen: "check" };

const RouteContext = createContext<(route: Route) => void>(() => {});
export const RouteProvider = RouteContext.Provider;

/** Open another screen. */
export const useOpen = () => useContext(RouteContext);
