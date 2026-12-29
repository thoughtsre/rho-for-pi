import { type ReactNode, useState } from "react";
import {
  Button,
  Menu,
  type MenuItem,
  Notice,
  Table,
  Tag,
} from "../design/index.ts";
import type { ListedProvider, ModelRef } from "../rho/client.ts";
import { useProfiles, useRho, useTask } from "../rho/context.tsx";
import { list } from "../rho/text.ts";
import { AddModel } from "./add-model.tsx";
import { DeleteKey, RemoveModel, RemoveServer } from "./delete-dialogs.tsx";
import { useEnterKey } from "./enter-key.tsx";
import { KeyNote } from "./key-users.tsx";
import { WhyListed } from "./parts.tsx";
import { useOpen } from "./route.tsx";

type Model = ListedProvider["models"][number];

/** The address as the user knows it. In a sandbox, this Mac has another name. */
export function shownUrl(baseUrl: string): string {
  return baseUrl.replace("//host.docker.internal", "//localhost");
}

type Asked =
  | { is: "model"; server: ListedProvider; id: string }
  | { is: "server" | "key" | "add"; server: ListedProvider };

/** What the user can do with a server and its models. Show `dialogs` as well. */
export function useServerActions(reload: () => void) {
  const rho = useRho();
  const task = useTask();
  const enterKey = useEnterKey();
  const open = useOpen();
  const [asked, setAsked] = useState<Asked>();
  const close = () => setAsked(undefined);
  const done = () => {
    close();
    reload();
  };
  let dialogs: ReactNode;
  if (asked) {
    const props = { server: asked.server, onClose: close, onDone: done };
    dialogs =
      asked.is === "model" ? (
        <RemoveModel {...props} id={asked.id} />
      ) : asked.is === "server" ? (
        <RemoveServer {...props} />
      ) : asked.is === "add" ? (
        <AddModel {...props} />
      ) : (
        <DeleteKey {...props} />
      );
  }
  return {
    busy: task.running,
    error: task.error,
    dialogs,
    /** How to add models. Undefined if the user has all that the server offers. */
    adding: (server: ListedProvider): MenuItem | undefined => {
      const { provider, models } = server;
      if (models.some(({ added }) => !added))
        return {
          label: "Add models…",
          onSelect: () => open({ screen: "add-models", provider }),
        };
      if (models.some(({ offered }) => offered !== null)) return undefined;
      return {
        label: "Add a model…",
        onSelect: () => setAsked({ is: "add", server }),
      };
    },
    startWith: (model: ModelRef) =>
      task.run(() => rho.startWith(model)).then(reload),
    /** Enter the server's key, or another one if it has one. */
    enterKey: ({ provider, keyStored }: ListedProvider) =>
      task.run(() =>
        enterKey(
          (server) => server.provider === provider,
          keyStored ? { replaces: true } : {},
        ),
      ),
    removeModel: (server: ListedProvider, id: string) =>
      setAsked({ is: "model", server, id }),
    removeServer: (server: ListedProvider) =>
      setAsked({ is: "server", server }),
    deleteKey: (server: ListedProvider) => setAsked({ is: "key", server }),
  };
}

export type ServerActions = ReturnType<typeof useServerActions>;

/** Which profiles list a model of this server. Undefined until rho has read them. */
export function useUsers(
  provider: string,
): ((id: string) => string[]) | undefined {
  const { data: profiles } = useProfiles();
  return (
    profiles &&
    ((id) =>
      profiles
        .filter(({ models }) => models?.includes(`${provider}/${id}`))
        .map(({ name }) => name))
  );
}

/** Whether a server has its key, but no profile lists any of its models. */
export function useIsUnused({
  provider,
  models,
  keyStored,
}: ListedProvider): boolean {
  const usersOf = useUsers(provider);
  if (!usersOf || !keyStored) return false;
  return models.every(({ id, added }) => !added || usersOf(id).length === 0);
}

const number = (value: number | undefined) =>
  value === undefined ? "Not set" : value.toLocaleString("en-GB");

/** Some of a server's models, with what the user can do with each. */
export function ModelTable({
  server,
  models,
  actions,
  marksUnused,
  scrolls,
  empty,
}: {
  server: ListedProvider;
  models: Model[];
  actions: ServerActions;
  /** Also say it if no profile uses a model that needs a key. */
  marksUnused?: boolean;
  scrolls?: boolean;
  empty?: string;
}) {
  const { provider, needsKey } = server;
  const usersOf = useUsers(provider);
  return (
    <Table
      label={`Models of ${provider}`}
      snug
      minWidth={640}
      {...(scrolls && { scrolls })}
      {...(empty && { empty })}
      columns={[
        { key: "model", title: "Model", width: "38%" },
        { key: "context", title: "Context", width: "16%" },
        { key: "output", title: "Max output", width: "16%" },
        { key: "images", title: "Images", width: "11%" },
        { key: "thinking", title: "Thinking", width: "11%" },
        { key: "more", width: "8%", end: true },
      ]}
      rows={models.map((model) => {
        // Without a list, a profile uses every model that needs no key.
        const users = needsKey ? usersOf?.(model.id) : undefined;
        return {
          id: model.id,
          model: (
            <span className="line">
              <span className="mono reads">{model.id}</span>
              {model.start && <Tag>Pi starts with this</Tag>}
              {users && users.length > 0 && <Tag>Used by {list(users)}</Tag>}
              {marksUnused && users?.length === 0 && (
                <Tag>No profile uses this</Tag>
              )}
              {model.offered === false && (
                <Tag tone="warn">No longer on this server</Tag>
              )}
            </span>
          ),
          context: number(model.contextWindow),
          output: number(model.maxTokens),
          images: model.images ? "Yes" : "No",
          thinking: model.thinking ? "Yes" : "No",
          more: (
            <Menu
              label={`More for ${model.id}`}
              items={[
                // Only a profile can make Pi start with a model that needs a key.
                ...(model.start || needsKey
                  ? []
                  : [
                      {
                        label: "Start Pi with this",
                        onSelect: () =>
                          actions.startWith({ provider, id: model.id }),
                      },
                    ]),
                {
                  label: "Remove model…",
                  deletes: true,
                  onSelect: () => actions.removeModel(server, model.id),
                },
              ]}
            />
          ),
        };
      })}
    />
  );
}

/** For a server that didn't answer. */
export function NoAnswer({
  error,
  checking,
  onCheck,
}: {
  error: string;
  checking: boolean;
  onCheck: () => void;
}) {
  return (
    <Notice
      tone="warn"
      action={
        <Button size="sm" disabled={checking} onClick={onCheck}>
          {checking ? "Checking…" : "Check again"}
        </Button>
      }
    >
      <p>rho can’t reach this server. Start it, then check again.</p>
      <p className="t-cap reads selectable">{error}</p>
    </Notice>
  );
}

/** Whether a server's key is there, and who can use the server. */
export function KeyState({
  server,
  actions,
  changes,
}: {
  server: ListedProvider;
  actions: ServerActions;
  /** Show buttons for a key that is there. */
  changes?: boolean;
}) {
  const { provider, keyCommand, keyStored, keyNote } = server;
  const open = useOpen();
  const isUnused = useIsUnused(server);
  const only =
    "Only projects whose profile lists one of these models can use it.";
  const enter = (
    <Button
      size="sm"
      disabled={actions.busy}
      onClick={() => actions.enterKey(server)}
    >
      {keyStored ? "Replace key…" : "Enter key…"}
    </Button>
  );
  return (
    <>
      {!keyCommand ? (
        // Another server has the same address, and that one has the key.
        <Notice icon="lock">{only}</Notice>
      ) : keyStored ? (
        <Notice
          icon="key"
          action={
            changes && (
              <div className="notice-buttons">
                <Button
                  size="sm"
                  kind="quiet"
                  disabled={actions.busy}
                  onClick={() => actions.deleteKey(server)}
                >
                  Delete key…
                </Button>
                {enter}
              </div>
            )
          }
        >
          <p>
            <strong className="inline">Has an API key.</strong>
            {!isUnused && ` ${only}`}
          </p>
        </Notice>
      ) : keyStored === false ? (
        <Notice
          tone="warn"
          title="This provider’s API key is missing"
          action={enter}
        >
          Pi can’t use its models until you enter one.
        </Notice>
      ) : (
        <Notice
          tone="warn"
          title="rho can’t tell whether this provider has its API key"
          action={enter}
        >
          sbx didn’t say which keys it has.
        </Notice>
      )}
      {isUnused && (
        <Notice tone="warn" title="No profile uses these models yet">
          <WhyListed server={server} />
          <div className="welcome-actions">
            <Button
              size="sm"
              onClick={() => open({ screen: "key-users", provider })}
            >
              Choose who can use them…
            </Button>
          </div>
        </Notice>
      )}
      {keyNote && <KeyNote>{keyNote}</KeyNote>}
    </>
  );
}
