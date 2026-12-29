import { type ReactNode, useDeferredValue, useEffect, useState } from "react";
import {
  Boundary,
  Button,
  Notice,
  Radio,
  Sheet,
  TextField,
} from "../design/index.ts";
import { useApproval } from "../rho/approval.tsx";
import { type ListedProfile, operations } from "../rho/client.ts";
import {
  useAbout,
  useModels,
  useProfiles,
  useProjects,
  useRho,
  useShortPath,
} from "../rho/context.tsx";
import {
  firstModel,
  folderName,
  hasModels,
  modelLabel,
  needsList,
  resourceName,
} from "../rho/text.ts";
import { resourceCount } from "./apply-profile.tsx";
import {
  Changed,
  mustAnswer,
  Names,
  OverwriteQuestion,
  Problem,
  useOverwrites,
  WhyListed,
} from "./parts.tsx";
import { useOpen } from "./route.tsx";

export function NewProject({
  folder: given,
  profile: before,
}: {
  folder?: string | undefined;
  /** The one that the user picked before, or just made for this project. */
  profile?: string | null | undefined;
}) {
  const rho = useRho();
  const open = useOpen();
  const short = useShortPath();
  const { home } = useAbout();
  const [text, setText] = useState(given ? short(given) : "");
  const [picked, setPicked] = useState<string | null | undefined>(before);
  const { data: profiles } = useProfiles();
  const { data: providers } = useModels();
  const { data: projects } = useProjects();
  const overwrites = useOverwrites();
  const folder = useSettled(text.trim().replace(/^~(?=$|\/)/, home));
  // Then only some profiles give Pi a model, and having none never does.
  const mustList = needsList(providers);
  const canStart = (models: string[] | undefined) =>
    firstModel(models, providers) !== undefined;
  // Start with a profile if there is one, as the design does.
  const usual = mustList
    ? profiles?.find(({ models }) => canStart(models))?.name
    : profiles && (profiles[0]?.name ?? null);
  /** Null for no profile, and undefined if the user has to pick. */
  const profile = picked === undefined ? usual : picked;
  const applied = profiles?.find(({ name }) => name === profile);
  const lacksModel =
    hasModels(providers) &&
    (applied || profile === null) &&
    !canStart(applied?.models);

  const choose = async () => {
    const chosen = await rho.host.choose(
      "folder",
      "Choose a folder for Pi to work in",
    );
    if (!chosen) return;
    setText(short(chosen));
    overwrites.reset();
  };
  const created = async (at: string) => {
    const found = (await rho.projects()).find(
      (project) => project.folder === at,
    );
    open(found ? { screen: "project", id: found.id } : { screen: "library" });
  };
  const existing = projects?.find((project) => project.folder === folder);
  const isPath = folder.startsWith("/");

  return (
    <Sheet title="New project">
      <div className="columns new-project">
        <section className="stack-5 new-project-form">
          <TextField
            label="Folder"
            mono
            placeholder="~/code/my-app"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              overwrites.reset();
            }}
            hint="A Git repo or a plain folder. In a repo, one project covers all its worktrees."
            action={<Button onClick={choose}>Choose…</Button>}
          />
          <div className="rho-field">
            <span className="t-label" id="start-from">
              Start from a profile
            </span>
            <div role="radiogroup" aria-labelledby="start-from">
              {profiles?.map((item) => (
                <ProfileChoice
                  key={item.name}
                  name={item.name}
                  note={<ProfileNote profile={item} />}
                  checked={profile === item.name}
                  onPick={() => {
                    setPicked(item.name);
                    overwrites.reset();
                  }}
                />
              ))}
              <ProfileChoice
                name="No profile"
                note={
                  mustList
                    ? "No model, because all of yours need an API key"
                    : "Any model that needs no API key"
                }
                checked={profile === null}
                onPick={() => {
                  setPicked(null);
                  overwrites.reset();
                }}
              />
            </div>
            <div className="section">
              {mustList && (
                <Notice icon="lock" title="Use a profile that lists models">
                  <WhyListed />
                </Notice>
              )}
              <div className="line">
                <Button
                  size="sm"
                  onClick={() =>
                    open({
                      screen: "profile",
                      ...(mustList && { choose: true }),
                      forProject: { folder: text.trim(), profile: picked },
                    })
                  }
                >
                  Create a profile
                </Button>
                <span className="t-cap">You’ll come back here afterwards.</span>
              </div>
            </div>
          </div>
          {lacksModel && !existing && (
            <Notice tone="warn" title="Pi can’t start in this project yet">
              {`${applied ? `The ${applied.name} profile gives it no model to use.` : "Without a profile, it has no model to use."} You can still create it, and apply a profile that lists models later.`}
            </Notice>
          )}
          {existing ? (
            <Notice
              action={
                <Button
                  size="sm"
                  onClick={() => open({ screen: "project", id: existing.id })}
                >
                  Open it
                </Button>
              }
            >
              This folder is a project already.
            </Notice>
          ) : isPath && profile !== undefined ? (
            <Create
              folder={folder}
              profile={profile ?? undefined}
              overwrites={overwrites}
              onCreated={created}
            />
          ) : (
            <Actions />
          )}
        </section>
        <section className="boundary-side">
          <Boundary folder={text.trim() ? folderName(text) : "No folder yet"} />
          <p className="mid balance">
            Pi runs in a sandbox. This is the only folder on your Mac that it
            can open.
          </p>
        </section>
      </div>
    </Sheet>
  );
}

/** Such as `7 resources, starts with gpt-6.3-astra`. */
function ProfileNote({ profile }: { profile: ListedProfile }) {
  const { data: providers } = useModels();
  const start = profile.models && firstModel(profile.models, providers);
  return (
    <>
      {resourceCount(profile)}
      {start && (
        <>
          , starts with{" "}
          <span className="mono">{modelLabel(start, providers)}</span>
        </>
      )}
    </>
  );
}

function ProfileChoice({
  name,
  note,
  checked,
  onPick,
}: {
  name: string;
  note: ReactNode;
  checked: boolean;
  onPick: () => void;
}) {
  return (
    <Radio
      className="is-row"
      name="profile"
      checked={checked}
      onChange={onPick}
    >
      <span className="spread">
        {name}
        <span className="t-cap">{note}</span>
      </span>
    </Radio>
  );
}

function Create({
  folder,
  profile,
  overwrites,
  onCreated,
}: {
  folder: string;
  profile: string | undefined;
  overwrites: ReturnType<typeof useOverwrites>;
  onCreated: (folder: string) => void;
}) {
  const choice = {
    folder,
    profile,
    keepExisting: overwrites.kept !== undefined,
  };
  const { plan, error, changed, working, approve } = useApproval(
    operations.applyProfile(choice),
  );
  const create = async () => {
    // The plan has the folder without links, which is how rho saves it.
    if (plan && (await approve())) onCreated(plan.folder);
  };
  const names = plan?.repoLevel.map(resourceName) ?? [];
  return (
    <>
      <Problem error={error} />
      <Changed show={changed} />
      {plan && !plan.git && <NoGit />}
      {names.length > 0 && (
        <Notice icon="folder">
          <p>
            <Names names={names} /> {names.length === 1 ? "is" : "are"} saved in
            this folder’s own <span className="mono">.pi</span>. If a file is
            already there, rho asks before replacing it.
          </p>
        </Notice>
      )}
      <OverwriteQuestion state={overwrites} plan={plan} />
      <Actions
        create={create}
        ready={Boolean(plan) && !working && !mustAnswer(overwrites, plan)}
        working={working}
      />
    </>
  );
}

function Actions({
  create,
  ready,
  working,
}: {
  create?: () => void;
  ready?: boolean;
  working?: boolean;
}) {
  const open = useOpen();
  return (
    <div className="line">
      <Button kind="main" disabled={!ready} onClick={create}>
        {working ? "Creating…" : "Create project"}
      </Button>
      <Button
        kind="quiet"
        disabled={working}
        onClick={() => open({ screen: "home" })}
      >
        Cancel
      </Button>
      {working && (
        <span className="t-cap">This can take a minute the first time.</span>
      )}
    </div>
  );
}

export function NoGit() {
  return (
    <Notice>
      This folder isn’t in Git. rho works without it, but Git lets you undo what
      Pi changes.
    </Notice>
  );
}

/** The value once it stops changing, so that rho doesn't check every letter. */
function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), 300);
    return () => clearTimeout(timer);
  }, [value]);
  return useDeferredValue(settled);
}
