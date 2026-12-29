import type { ReactNode } from "react";
import type { Plan, PlannedSandbox } from "../../../../src/core/plan.ts";
import { oneLine } from "../../../../src/core/text.ts";
import { Dialog, Notice, Row, Status } from "../design/index.ts";
import { useApproval } from "../rho/approval.tsx";
import { type ModelRef, type Operation, operations } from "../rho/client.ts";
import { useShortPath } from "../rho/context.tsx";
import { count, folderName, resourceName, sandboxStatus } from "../rho/text.ts";
import { Changed, DeleteActions, Problem } from "./parts.tsx";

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

export function RemoveModel({
  model,
  ...rest
}: DialogProps & { model: ModelRef }) {
  return (
    <DeleteDialog
      {...rest}
      operation={operations.removeModel(model)}
      title={() => `Remove ${model.id}?`}
      text="Pi can’t use it from the next launch. The model stays on its server."
      remove={() => "Remove model"}
      meanwhile="Removing…"
    >
      {(plan) => (
        <div className="lines">
          {plan.removesProvider && (
            <p>
              {plan.provider} has no other models, so rho forgets this server
              too.
            </p>
          )}
          {plan.start ? (
            <p>
              Pi then starts with <span className="mono">{plan.start.id}</span>.
            </p>
          ) : (
            <p>
              This is the last model, so Pi can’t start until you add another.
            </p>
          )}
          {plan.unusedHost && (
            <p className="mid">
              Existing sandboxes can still reach{" "}
              <span className="mono">{plan.unusedHost}</span> until you reset
              them.
            </p>
          )}
        </div>
      )}
    </DeleteDialog>
  );
}
