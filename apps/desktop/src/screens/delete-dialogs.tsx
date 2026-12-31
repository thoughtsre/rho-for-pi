import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { Plan, PlannedSandbox } from "../../../../src/core/plan.ts";
import { oneLine } from "../../../../src/core/text.ts";
import {
  Button,
  Checkbox,
  Dialog,
  Notice,
  Row,
  Status,
} from "../design/index.ts";
import { useApproval } from "../rho/approval.tsx";
import {
  type ListedProvider,
  type Operation,
  operations,
  type Preview,
  type RhoError,
} from "../rho/client.ts";
import {
  toRhoError,
  useAbout,
  useKeys,
  useMcpServers,
  useModels,
  useProfiles,
  useProjects,
  useRho,
  useShortPath,
  useTask,
} from "../rho/context.tsx";
import {
  changeService,
  listsService,
  type ServiceRef,
  usableNames,
} from "../rho/services.ts";
import {
  count,
  folderName,
  resourceName,
  sandboxStatus,
  serverName,
} from "../rho/text.ts";
import { Changed, DeleteActions, Problem } from "./parts.tsx";
import { TERMINAL_CHECK } from "./terminal-wait.tsx";

interface DialogProps {
  onClose: () => void;
  /** Called when it is done, instead of `onClose`. */
  onDone?: (() => void) | undefined;
}

/** A dialog that shows what an operation deletes, and then does it. */
function DeleteDialog<Kind extends Plan["kind"]>({
  operation,
  title,
  text,
  keep = "Keep it",
  remove,
  meanwhile = "Deleting…",
  children,
  onClose,
  onDone = onClose,
}: DialogProps & {
  operation: Operation<Kind>;
  title: (plan: Extract<Plan, { kind: Kind }> | undefined) => string;
  text: string;
  keep?: string;
  remove: (plan: Extract<Plan, { kind: Kind }> | undefined) => string;
  meanwhile?: string;
  children?: (plan: Extract<Plan, { kind: Kind }>) => ReactNode;
}) {
  const { plan, error, changed, working, approve } = useApproval(operation);
  const go = async () => {
    if (await approve()) onDone();
  };
  return (
    <Dialog
      title={title(plan)}
      text={text}
      onClose={onClose}
      actions={
        <DeleteActions
          keep={keep}
          remove={remove(plan)}
          ready={Boolean(plan)}
          working={working && meanwhile}
          onClose={onClose}
          onDelete={go}
        />
      }
    >
      <Changed show={changed} />
      <Problem error={error} />
      {plan && children?.(plan)}
    </Dialog>
  );
}

function SandboxRow({
  sandbox,
  words,
}: {
  sandbox: PlannedSandbox;
  words?: boolean;
}) {
  const short = useShortPath();
  const path = oneLine(short(sandbox.workspace));
  return (
    <Row
      leading={<Status status={sandboxStatus(sandbox)} ringOnly />}
      title={
        words ? (
          `${folderName(sandbox.workspace)} sandbox and its sessions`
        ) : (
          <span className="mono">{path}</span>
        )
      }
      note={
        sandbox.inUse && (
          <span className="warn-text">In use now. Pi will be stopped.</span>
        )
      }
    />
  );
}

export function DeleteProject({
  id,
  name,
  ...rest
}: DialogProps & { id: string; name: string }) {
  const short = useShortPath();
  return (
    <DeleteDialog
      {...rest}
      operation={operations.deleteProject(id)}
      title={() => `Delete ${name} from rho?`}
      text="You can’t undo this."
      remove={() => "Delete project"}
    >
      {(plan) => (
        <>
          <div className="lines">
            <h3 className="t-label">These go</h3>
            <ul>
              <Row title="The project’s resources, settings and their history" />
              {plan.sandboxes.map((sandbox) => (
                <SandboxRow key={sandbox.name} sandbox={sandbox} words />
              ))}
            </ul>
          </div>
          <div className="lines">
            <h3 className="t-label">This stays</h3>
            {plan.folderExists ? (
              <p className="reads">
                <span className="mono">{short(plan.folder)}</span>, including
                its <span className="mono">.pi</span> folder
              </p>
            ) : (
              <p>Your library, profiles and models</p>
            )}
          </div>
        </>
      )}
    </DeleteDialog>
  );
}

export function ResetSandbox({
  name,
  folder,
  ...rest
}: DialogProps & { name: string; folder: string }) {
  return (
    <DeleteDialog
      {...rest}
      operation={operations.resetSandbox(name)}
      title={() => `Reset the sandbox of ${folderName(folder)}?`}
      text="rho deletes this sandbox and makes a new one. Its sessions go, with anything installed in it. Your folder stays as it is."
      remove={() => "Reset sandbox"}
      meanwhile="Making a new one…"
    >
      {(plan) => (
        <ul>
          {plan.sandboxes.map((sandbox) => (
            <SandboxRow key={sandbox.name} sandbox={sandbox} />
          ))}
        </ul>
      )}
    </DeleteDialog>
  );
}

export function DeleteSandbox({
  name,
  folder,
  ...rest
}: DialogProps & { name: string; folder: string }) {
  return (
    <DeleteDialog
      {...rest}
      operation={operations.deleteSandbox(name)}
      title={() => `Delete the sandbox of ${folderName(folder)}?`}
      text="Its sessions go too, with anything installed in it. Your folder stays as it is, and the next launch makes a new sandbox."
      remove={() => "Delete sandbox"}
    >
      {(plan) => (
        <ul>
          {plan.sandboxes.map((sandbox) => (
            <SandboxRow key={sandbox.name} sandbox={sandbox} />
          ))}
        </ul>
      )}
    </DeleteDialog>
  );
}

export function CleanUp(props: DialogProps) {
  const sandboxes = (plan: { sandboxes: PlannedSandbox[] } | undefined) =>
    count(plan?.sandboxes.length ?? 0, "sandbox", "sandboxes");
  return (
    <DeleteDialog
      {...props}
      operation={operations.cleanUp()}
      title={(plan) =>
        plan
          ? `Delete ${sandboxes(plan)} that ${plan.sandboxes.length === 1 ? "was" : "were"} left behind?`
          : "Clean up"
      }
      text="Their folders no longer exist. Their sessions go too, with anything installed in them."
      keep="Keep them"
      remove={(plan) => (plan ? `Delete ${sandboxes(plan)}` : "Delete")}
    >
      {(plan) => (
        <>
          <ul>
            {plan.sandboxes.map((sandbox) => (
              <SandboxRow key={sandbox.name} sandbox={sandbox} />
            ))}
          </ul>
          <Notice tone="warn">
            A folder on a drive that isn’t connected looks missing too. Check
            the list first.
          </Notice>
        </>
      )}
    </DeleteDialog>
  );
}

export function RemoveResource({ id, ...rest }: DialogProps & { id: string }) {
  return (
    <DeleteDialog
      {...rest}
      operation={operations.removeResource(id)}
      title={() => `Remove ${resourceName(id)} from the library?`}
      text="Projects that already have it keep their copies. The library’s Git history has it too."
      remove={() => "Remove from library"}
      meanwhile="Removing…"
    />
  );
}

export function RemoveProfile({
  name,
  ...rest
}: DialogProps & { name: string }) {
  return (
    <DeleteDialog
      {...rest}
      operation={operations.removeProfile(name)}
      title={() => `Remove the ${name} profile?`}
      text="Projects that use it keep their copies. Its resources stay in the library."
      remove={() => "Remove profile"}
      meanwhile="Removing…"
    />
  );
}

/** Let `sbx` delete a server's key in the terminal, and wait until it is gone. */
function useKeyRemoval(provider: string) {
  const rho = useRho();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<RhoError>();
  const { data: servers, loading } = useModels({
    every: asking ? TERMINAL_CHECK : undefined,
  });
  const server = servers?.find((item) => item.provider === provider);
  const ask = async () => {
    setError(undefined);
    setAsking(true);
    try {
      await rho.removeKey(provider);
    } catch (caught) {
      setError(toRhoError(caught));
      setAsking(false);
    }
  };
  return {
    asking,
    error,
    ask,
    stop: useCallback(() => setAsking(false), []),
    /** False as well if `sbx` doesn't say. */
    gone: !loading && server?.keyStored === false,
  };
}

/** rho can't see a no in the terminal, so the user has to say it here too. */
function KeyQuestion({
  asking,
  question = "whether to delete the key",
}: {
  asking: boolean;
  question?: string;
}) {
  const rho = useRho();
  const { terminal } = useAbout();
  if (!asking) return null;
  return (
    <Notice
      icon="key"
      action={
        <Button
          size="sm"
          onClick={() => rho.host.showTerminal().catch(console.error)}
        >
          Show {terminal}
        </Button>
      }
    >
      sbx is asking in {terminal} {question}. If you say no there, choose Keep
      it here.
    </Notice>
  );
}

export function DeleteKey({
  server,
  onClose,
  onDone = onClose,
}: DialogProps & { server: ListedProvider }) {
  const { terminal } = useAbout();
  const { asking, error, ask, gone } = useKeyRemoval(server.provider);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (asking && gone) done.current();
  }, [asking, gone]);
  return (
    <Dialog
      title={`Delete the API key of ${server.provider}?`}
      text={`Pi can’t use its models until you enter one again. sbx asks you to confirm in ${terminal}.`}
      onClose={onClose}
      actions={
        <DeleteActions
          keep="Keep it"
          remove="Delete key"
          ready
          working={asking && `Waiting for ${terminal}…`}
          onClose={onClose}
          onDelete={ask}
        />
      }
    >
      <Problem error={error} title={`rho couldn’t open ${terminal}`} />
      <KeyQuestion asking={asking} />
    </Dialog>
  );
}

/**
 * Let rho remove an API key or a remote MCP server in the terminal. The profiles
 * change only once it is gone, because the user can still say no there.
 */
export function RemoveService({
  service,
  onClose,
  onDone = onClose,
}: DialogProps & { service: ServiceRef }) {
  const rho = useRho();
  const { terminal } = useAbout();
  const { type } = service;
  const isKey = type === "key";
  const name = oneLine(service.name);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<RhoError>();
  const saving = useTask();
  const [removed, setRemoved] = useState(false);
  const every = asking && !removed ? TERMINAL_CHECK : undefined;
  const keys = useKeys(isKey ? { every } : {});
  const servers = useMcpServers(isKey ? {} : { every });
  const { data: profiles } = useProfiles();
  const { data: projects } = useProjects();
  // Those that listed it when the dialog opened.
  const users = (profiles ?? []).filter((item) => listsService(item, service));
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const ticked = users.filter((profile) => !kept.has(profile.name));

  const usable = usableNames(type, keys.data, servers.data);
  const isLoading = isKey ? keys.loading : servers.loading;
  const isListed = isKey
    ? keys.data?.some(({ variable }) => variable === service.name)
    : servers.data?.some((server) => server.name === service.name);
  const gone = asking && !isLoading && isListed === false;

  const ask = async () => {
    setError(undefined);
    setAsking(true);
    try {
      await (isKey
        ? rho.removeKey(service.name)
        : rho.removeMcpServer(service.name));
    } catch (caught) {
      setError(toRhoError(caught));
      setAsking(false);
    }
  };
  const finish = async () => {
    const saved = await saving.run(async () => {
      for (const profile of ticked) {
        const changes = changeService(profile, service, false, usable ?? []);
        await rho.saveProfile("edit", profile.name, changes);
      }
    });
    if (saved) onDone();
  };
  const latest = useRef(finish);
  latest.current = finish;
  useEffect(() => {
    if (gone) setRemoved(true);
  }, [gone]);
  useEffect(() => {
    if (removed) latest.current();
  }, [removed]);

  const applied = (projects ?? []).filter(({ profile }) =>
    users.some((user) => user.name === profile),
  ).length;
  return (
    <Dialog
      title={`Remove ${name}?`}
      text={
        isKey
          ? `rho forgets it, and sbx asks you in ${terminal} to confirm deleting the key.`
          : `sbx asks you to confirm in ${terminal}. Then it forgets the server, with your login or key. Nothing changes in ${name} itself.`
      }
      onClose={onClose}
      actions={
        removed && saving.error ? (
          <Button onClick={onClose}>Close</Button>
        ) : (
          <DeleteActions
            keep="Keep it"
            remove={isKey ? "Remove key" : "Remove server"}
            ready={profiles !== undefined && usable !== undefined}
            working={
              saving.running
                ? "Changing profiles…"
                : asking && `Waiting for ${terminal}…`
            }
            onClose={onClose}
            onDelete={ask}
          />
        )
      }
    >
      <Problem error={error} title={`rho couldn’t open ${terminal}`} />
      <Problem
        error={saving.error}
        title={`${name} is gone, but rho couldn’t change every profile`}
      />
      {users.length > 0 && (
        <div className="stack-2">
          {users.map((profile) => {
            const uses = (projects ?? []).filter(
              (project) => project.profile === profile.name,
            ).length;
            return (
              <Checkbox
                key={profile.name}
                className="is-top"
                checked={!kept.has(profile.name)}
                disabled={asking}
                onChange={(event) => {
                  const after = new Set(kept);
                  if (event.target.checked) after.delete(profile.name);
                  else after.add(profile.name);
                  setKept(after);
                }}
                note={
                  uses > 0
                    ? `${profile.name} was last applied to ${count(uses, "project")}.`
                    : "No project uses it yet."
                }
              >
                <span className="step-title">
                  Take it out of the {profile.name} profile too
                </span>
              </Checkbox>
            );
          })}
        </div>
      )}
      <Notice tone={applied > 0 ? "warn" : "info"}>
        <p>
          Projects that got it from a profile can’t launch until you apply a
          profile without it, with Reset.
        </p>
        {!isKey && <p>A sandbox that has it keeps it until its next launch.</p>}
      </Notice>
      <KeyQuestion
        asking={asking && !removed}
        question={
          isKey ? "whether to delete the key" : `whether to remove ${name}`
        }
      />
    </Dialog>
  );
}

type Removal = "removeModel" | "removeProvider";

/**
 * Remove a model, or a server with all its models. If the server goes, its API
 * key can go too, and has to go first: rho finds the key through the server, and
 * stops blocking the server once it is gone.
 */
function RemoveModels({
  operation,
  server,
  title,
  text,
  remove,
  onClose,
  onDone = onClose,
}: DialogProps & {
  operation: Operation<Removal>;
  server: ListedProvider;
  title: string;
  text: string;
  remove: string;
}) {
  const { terminal } = useAbout();
  const { plan, error, changed, working, approve } = useApproval(operation);
  const key = useKeyRemoval(server.provider);
  const [withKey, setWithKey] = useState(true);
  const seen = useRef<string>(undefined);
  const { needsKey, keyStored } = server;
  // The plan names a key only if no other server uses it.
  const mayHaveKey = Boolean(plan?.removeKeyCommand) && !key.gone;
  // rho can wait only for a key that sbx says it has.
  const canDeleteKey = mayHaveKey && keyStored === true;

  const finish = async () => {
    if (await approve()) onDone();
  };
  const go = () => {
    if (!canDeleteKey || !withKey) return finish();
    seen.current = plan?.id;
    return key.ask();
  };
  const latest = useRef(finish);
  latest.current = finish;
  const { asking, gone, stop } = key;
  const id = plan?.id;
  useEffect(() => {
    if (!asking || !gone || !id) return;
    stop();
    // With another plan, the user has to look again.
    if (id === seen.current) latest.current();
  }, [asking, gone, id, stop]);

  return (
    <Dialog
      title={title}
      text={text}
      onClose={onClose}
      actions={
        <DeleteActions
          keep="Keep it"
          remove={remove}
          ready={Boolean(plan)}
          working={asking ? `Waiting for ${terminal}…` : working && "Removing…"}
          onClose={onClose}
          onDelete={go}
        />
      }
    >
      <Changed show={changed} />
      <Problem error={error} />
      <Problem error={key.error} title={`rho couldn’t open ${terminal}`} />
      {plan && (
        <div className="lines">
          <Effects plan={plan} needsKey={needsKey ?? false} />
        </div>
      )}
      {canDeleteKey && (
        <Checkbox
          className="is-top"
          checked={withKey}
          disabled={asking}
          onChange={(event) => setWithKey(event.target.checked)}
          note={`sbx asks you to confirm in ${terminal}.`}
        >
          <span className="step-title">Delete its API key too</span>
        </Checkbox>
      )}
      {mayHaveKey && keyStored !== false && !(canDeleteKey && withKey) && (
        <Notice tone="warn">
          {`rho stops blocking ${serverName(server)} once it’s gone from Models. If sbx keeps the key, any sandbox could use it.`}
        </Notice>
      )}
      <KeyQuestion asking={asking} />
    </Dialog>
  );
}

/** What Pi does without the models that go. */
function Effects({
  plan,
  needsKey,
}: {
  plan: Preview<Removal>;
  needsKey: boolean;
}) {
  const { modelsLeft, start, profiles, unusedHost } = plan;
  const isOne = plan.kind === "removeModel";
  return (
    <>
      {isOne && plan.removesProvider && (
        <p>
          {plan.provider} has no other models, so rho forgets this provider too.
        </p>
      )}
      {modelsLeft === 0 ? (
        <p>This is the last model, so Pi can’t start until you add another.</p>
      ) : !start ? (
        <p>
          Every model that is left needs an API key, so Pi will start only in
          projects that list one.
        </p>
      ) : (
        // Pi never starts with these by itself, so that stays as it is.
        !needsKey && (
          <p>
            Pi then starts with <span className="mono">{start.id}</span>.
          </p>
        )
      )}
      {profiles.map((profile) => (
        <p key={profile.name}>
          The {profile.name} profile lists{" "}
          {isOne ? "it" : `${profile.lists} of them`}. Projects with its list{" "}
          {profile.start ? (
            <>
              will start with <span className="mono">{profile.start.id}</span>.
            </>
          ) : (
            "will have no model left, so Pi can’t start in them."
          )}
        </p>
      ))}
      {unusedHost && !needsKey && (
        <p className="mid">
          Existing sandboxes can still reach{" "}
          <span className="mono">{unusedHost}</span> until you reset them.
        </p>
      )}
    </>
  );
}

export function RemoveModel({
  server,
  id,
  ...rest
}: DialogProps & { server: ListedProvider; id: string }) {
  const { provider } = server;
  return (
    <RemoveModels
      {...rest}
      server={server}
      operation={operations.removeModel({ provider, id })}
      title={`Remove ${id}?`}
      text="Pi can’t use it from the next launch. The model stays on its server."
      remove="Remove model"
    />
  );
}

export function RemoveServer({
  server,
  ...rest
}: DialogProps & { server: ListedProvider }) {
  const { provider, models } = server;
  const total = models.filter(({ added }) => added).length;
  return (
    <RemoveModels
      {...rest}
      server={server}
      operation={operations.removeServer(provider)}
      title={`Remove ${provider} and its ${total === 1 ? "model" : count(total, "model")}?`}
      text="Pi can’t use it from the next launch. You can add it again later."
      remove="Remove provider"
    />
  );
}
