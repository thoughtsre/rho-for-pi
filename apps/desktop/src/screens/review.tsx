import { useState } from "react";
import { Button, Dialog, Sheet, TableCheck } from "../design/index.ts";
import type { WizardReview } from "../rho/client.ts";
import { useLoaded, useRho, useShortPath, useTask } from "../rho/context.tsx";
import { capital, count, resourceName } from "../rho/text.ts";
import { DraftKept } from "./ask-pi.tsx";
import { Problem } from "./parts.tsx";
import { useOpen } from "./route.tsx";

type FileDiff = WizardReview["files"][number];

/** A change to look at, with the files that show it. */
interface Item {
  key: string;
  group: "server" | "code" | "other";
  name: string;
  note: string;
  action: string;
  files: FileDiff[];
}

const GROUPS = [
  {
    id: "server",
    title: "Check what Pi can use",
    note: "Servers that get your prompts and code, and what profiles let Pi use.",
  },
  {
    id: "code",
    title: "Check this code",
    note: "It will run in the sandboxes of projects that use it.",
  },
  {
    id: "other",
    title: "Other changes",
    note: "Instructions and settings for Pi.",
  },
] as const;

export function ReviewChanges({
  onEnd,
}: {
  onEnd: (how: "saved" | "discarded") => void;
}) {
  const rho = useRho();
  const { data: review, error } = useLoaded("review", rho.wizardReview);
  if (error?.code === "bad-draft")
    return <DraftKept status={{ draft: null }} reason={error.message} />;
  if (!review || error) {
    return (
      <Sheet title="Check Pi’s changes">
        <Problem error={error} />
        {!error && <p className="mid">Reading the changes…</p>}
      </Sheet>
    );
  }
  if (review.conflict) {
    const reason = `You changed ${shownPath(review.conflict)} while Pi was working, and so did Pi. rho kept yours.`;
    return <DraftKept status={review} reason={reason} />;
  }
  return <Changes key={review.id} review={review} onEnd={onEnd} />;
}

function Changes({
  review,
  onEnd,
}: {
  review: WizardReview;
  onEnd: (how: "saved" | "discarded") => void;
}) {
  const rho = useRho();
  const task = useTask();
  const items = itemsOf(review);
  const [shown, setShown] = useState(items[0]?.key);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [discarding, setDiscarding] = useState(false);
  const left = items.filter(
    ({ key, group }) => group !== "other" && !checked.has(key),
  ).length;
  const item = items.find(({ key }) => key === shown);

  const tick = (key: string) => {
    setShown(key);
    setChecked((before) => {
      const after = new Set(before);
      if (!after.delete(key)) after.add(key);
      return after;
    });
  };
  // The ID names exactly the changes on this screen. rho refuses any others.
  const finish = (how: "saved" | "discarded") =>
    task.run(async () => {
      await (how === "saved" ? rho.saveWizard(review.id) : rho.discardWizard());
      onEnd(how);
    });

  return (
    <Sheet
      title="Check Pi’s changes"
      about={
        items.length > 0
          ? "Nothing is saved yet. Start with the ones marked to check."
          : "Pi changed nothing."
      }
      gap={24}
      actions={
        <>
          <Button disabled={task.running} onClick={() => setDiscarding(true)}>
            Discard
          </Button>
          {items.length > 0 && (
            <Button
              kind="main"
              disabled={left > 0 || task.running}
              onClick={() => finish("saved")}
            >
              {left > 0
                ? `Save, ${left} left to check`
                : `Save ${count(items.length, "change")}`}
            </Button>
          )}
        </>
      }
    >
      <Problem error={task.error} />
      <div className="columns review">
        <section className="stack-5 review-list">
          {GROUPS.map(({ id, title, note }) => {
            const members = items.filter(({ group }) => group === id);
            if (members.length === 0) return null;
            return (
              <div key={id} className="lines">
                <h2 className="t-head">{title}</h2>
                <p className="mid">{note}</p>
                <div>
                  {members.map((member) => (
                    <div
                      key={member.key}
                      className={
                        member.key === shown ? "change is-shown" : "change"
                      }
                    >
                      {id !== "other" && (
                        <TableCheck
                          label={`I’ve checked ${member.name}`}
                          checked={checked.has(member.key)}
                          onChange={() => tick(member.key)}
                        />
                      )}
                      <button
                        type="button"
                        className="change-button"
                        aria-pressed={member.key === shown}
                        onClick={() => setShown(member.key)}
                      >
                        <span className="rho-grow">
                          <span className="change-name reads">
                            {member.name}
                          </span>
                          <span className="t-cap change-note reads">
                            {member.note}
                          </span>
                        </span>
                        <span className="t-cap">{member.action}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </section>
        {item && (
          <section className="review-files stack">
            {item.files.map((file) => (
              <Diff key={file.path} file={file} draft={review.draft} />
            ))}
          </section>
        )}
      </div>
      {discarding && (
        <Dialog
          title="Discard Pi’s changes?"
          text="You can’t undo this. Your settings stay as they are."
          onClose={() => setDiscarding(false)}
          actions={
            <>
              <Button onClick={() => setDiscarding(false)}>Keep them</Button>
              <Button
                kind="delete"
                disabled={task.running}
                onClick={() => {
                  setDiscarding(false);
                  finish("discarded");
                }}
              >
                Discard changes
              </Button>
            </>
          }
        />
      )}
    </Sheet>
  );
}

function Diff({
  file: { path, lines, omitted, executable },
  draft,
}: {
  file: FileDiff;
  draft: string;
}) {
  const short = useShortPath();
  return (
    <div className="diff">
      <h2 className="t-label diff-file">{shownPath(path)}</h2>
      {executable !== undefined && (
        <p className="diff-note mid">
          {executable
            ? "It can now run as a program."
            : "It can no longer run as a program."}
        </p>
      )}
      <section
        className="diff-lines"
        aria-label={`Changed lines of ${path}`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, so the keyboard must reach it
        tabIndex={0}
      >
        {lines.map((line, index) => {
          const sign = line.charAt(0);
          const look =
            sign === "+" ? "is-added" : sign === "-" ? "is-removed" : "";
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: lines repeat, and never move
            <div key={index} className={`diff-line ${look}`}>
              <span>{sign}</span>
              <span>{line.slice(1) || " "}</span>
            </div>
          );
        })}
      </section>
      {omitted > 0 && (
        <p className="diff-note warn-text">
          {count(omitted, "more line")} {omitted === 1 ? "isn’t" : "aren’t"}{" "}
          shown. The whole file is in {short(draft)}.
        </p>
      )}
    </div>
  );
}

/** Without the folders that every resource is in. */
const shownPath = (path: string) =>
  path.replace(/^library\/(use-cases\/)?/, "");

/** Every change, then every file that no change speaks for. */
function itemsOf({ changes, files }: WizardReview): Item[] {
  const covered = new Set<FileDiff>();
  const items: Item[] = changes.map(({ action, name, path, details, risk }) => {
    const own = files.filter(
      (file) => file.path === path || file.path.startsWith(`${path}/`),
    );
    for (const file of own) covered.add(file);
    // A resource is `skill writing/skills/edit-draft`. Its name is enough, with the rest below.
    const space = name.indexOf(" ");
    const [type, id] = [name.slice(0, space), name.slice(space + 1)];
    const isResource = path === `library/use-cases/${id}`;
    const notes = isResource
      ? [id, ...details]
      : details.length > 0
        ? details
        : [shownPath(path)];
    return {
      key: `${name} ${path}`,
      group: risk ?? "other",
      name: capital(isResource ? `${type} ${resourceName(id)}` : name),
      note: notes.map(capital).join(". "),
      action: capital(action),
      files: own,
    };
  });
  const others = files
    .filter((file) => !covered.has(file))
    .map(
      (file): Item => ({
        key: file.path,
        group: "other",
        name: file.path,
        note: "Another file",
        action: "Changed",
        files: [file],
      }),
    );
  const all = [...items, ...others];
  return GROUPS.flatMap(({ id }) => all.filter(({ group }) => group === id));
}

export function Ended({ how }: { how: "saved" | "discarded" }) {
  const open = useOpen();
  return (
    <Sheet centred>
      <div className="message">
        <div className="stack-2">
          <h1 className="t-title">
            {how === "saved" ? "Saved" : "Changes discarded"}
          </h1>
          <p className="mid balance">
            {how === "saved"
              ? "Projects keep their own copies until you apply a profile to them. New models work from the next launch."
              : "Your settings are as they were."}
          </p>
        </div>
        <Button kind="main" onClick={() => open({ screen: "profiles" })}>
          See profiles
        </Button>
      </div>
    </Sheet>
  );
}
