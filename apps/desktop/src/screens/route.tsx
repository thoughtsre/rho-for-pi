import { createContext, useContext } from "react";
import type { ServiceRef } from "../rho/services.ts";
import type { Ask } from "./enter-service.tsx";
import type { LocalServerForm } from "./local-server.tsx";
import type { Draft } from "./profile-draft.ts";

export type { ServiceRef };

/** What the user filled in on the "New project" screen. */
export interface NewProjectForm {
  /** As the user typed it, so it can be empty. */
  folder?: string;
  /** Null for no profile, and undefined if the user didn't pick. */
  profile?: string | null | undefined;
}

/** What the user changed in a profile, and hasn't saved. */
export interface UnsavedProfile {
  /** As the user typed it, for a new profile. */
  name: string;
  draft: Draft;
}

/** The screens of the main window. */
export type Route =
  /** The first screen that makes sense: setup, no projects yet, or a project. */
  | { screen: "home" }
  | { screen: "welcome" }
  | ({ screen: "new-project" } & NewProjectForm)
  /** `apply` opens the dialog that applies a profile. */
  | { screen: "project"; id: string; apply?: true }
  | { screen: "launch"; id: string; folder: string }
  | { screen: "ask" }
  /** Without a use-case, a card for each of them. */
  | { screen: "library"; useCase?: string | undefined }
  /**
   * `useCase` is the one whose page the user came from. `forProject` is there if
   * the "New project" screen asked for a profile. The app goes back to that page
   * or form afterwards. `server` starts with an MCP server.
   */
  | {
      screen: "add-resource";
      useCase?: string | undefined;
      forProject?: NewProjectForm | undefined;
      server?: LocalServerForm;
    }
  | { screen: "profiles" }
  /**
   * Without a name, a new profile. `choose` opens the dialog that chooses its
   * models or services. The app goes to `back` afterwards. `unsaved` is there if
   * the user left the profile to add something for it.
   */
  | {
      screen: "profile";
      name?: string;
      forProject?: NewProjectForm;
      choose?: true | "services";
      back?: Route | undefined;
      unsaved?: UnsavedProfile;
    }
  | { screen: "models" }
  /** All of one server's models. */
  | { screen: "server-models"; provider: string }
  /** The models that a server offers. `model` is the only one to tick. */
  | { screen: "add-models"; provider: string; model?: string }
  /** `openai` starts with OpenAI's API instead of the user's own server. */
  | { screen: "add-server"; url?: string; openai?: true }
  /** Waits for `sbx` in the terminal. Open it with `useEnterKey`. */
  | {
      screen: "enter-key";
      provider: string;
      /** The server has a key already. */
      replaces?: true;
      /** Settles when the terminal is open, or didn't open. */
      terminal?: Promise<void>;
    }
  /** Which profiles can use a server that needs an API key. */
  | { screen: "key-users"; provider: string }
  | { screen: "services" }
  /** `back` is where to go afterwards, instead of choosing who can use the key. */
  | { screen: "add-service-key"; name?: string; back?: Route | undefined }
  /** `name` is there if a project lists the server already. */
  | { screen: "add-mcp"; name?: string; back?: Route | undefined }
  /** Waits for `sbx` in the terminal. Open it with `useEnterService`. */
  | {
      screen: "enter-service";
      ask: Ask;
      back?: Route | undefined;
      /** Settles when the terminal is open, or didn't open. */
      terminal?: Promise<void>;
    }
  /** Which profiles list a key or a remote MCP server. */
  | { screen: "service-users"; service: ServiceRef; signedIn?: true }
  | { screen: "sandboxes" }
  | { screen: "check" };

const RouteContext = createContext<(route: Route) => void>(() => {});
export const RouteProvider = RouteContext.Provider;

/** Open another screen. */
export const useOpen = () => useContext(RouteContext);
