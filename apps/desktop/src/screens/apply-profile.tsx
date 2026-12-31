import { useState } from "react";
import { oneLine } from "../../../../src/core/text.ts";
import { Button, Dialog, Radio, Select } from "../design/index.ts";
import { useApproval } from "../rho/approval.tsx";
import {
  type ListedProfile,
  operations,
  type Preview,
  type ShownProject,
} from "../rho/client.ts";
import { useModels, useProfiles } from "../rho/context.tsx";
import {
  count,
  firstModel,
  folderName,
  needsList,
  resourceName,
} from "../rho/text.ts";
import {
  Changed,
  Facts,
  mustAnswer,
  OverwriteQuestion,
  Problem,
  useOverwrites,
} from "./parts.tsx";
import { useOpen } from "./route.tsx";

type Mode = "update" | "reset";

export function ApplyProfile({
  project,
  onClose,
}: {
  project: ShownProject;
  onClose: () => void;
}) {
  const open = useOpen();
  const { data: profiles, error } = useProfiles();
  const { data: servers } = useModels();
  const title = `Apply a profile to ${folderName(project.folder)}`;
  if (profiles && profiles.length > 0) {
    return (
      <Choose
        title={title}
        project={project}
        profiles={profiles}
        onClose={onClose}
      />
    );
  }
  return (
    <Dialog
      title={title}
      text={
        profiles &&
        "You have no profiles yet. A profile lists the models, settings and resources that its projects get."
      }
      onClose={onClose}
      actions={
        <>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
          {profiles && (
            <Button
              kind="main"
              onClick={() =>
                open({
                  screen: "profile",
                  ...(needsList(servers) && { choose: true }),
                  back: { screen: "project", id: project.id, apply: true },
                })
              }
            >
              Create a profile
            </Button>
          )}
        </>
      }
    >
      <Problem error={error} />
    </Dialog>
  );
}

function Choose({
  title,
  project,
  profiles,
  onClose,
}: {
  title: string;
  project: ShownProject;
  profiles: ListedProfile[];
  onClose: () => void;
}) {
  const last = profiles.find(({ name }) => name === project.profile);
  const { data: servers } = useModels();
  const [picked, setPicked] = useState<string>();
  // One without a model that Pi can use would be a bad start.
  const usual =
    last ??
    profiles.find(({ models }) => firstModel(models, servers)) ??
    profiles[0];
  const profile = picked ?? usual?.name ?? "";
  const [mode, setMode] = useState<Mode>("update");
  const overwrites = useOverwrites();
  const choice = {
    folder: project.folder,
    profile,
    mode,
    keepExisting: overwrites.kept !== undefined,
  };
  const { plan, error, changed, working, approve } = useApproval(
    operations.applyProfile(choice),
  );
  const go = async () => {
    if (await approve()) onClose();
  };
  return (
    <Dialog
      title={title}
      onClose={onClose}
      actions={
        <>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button
            kind="main"
            disabled={!plan || working || mustAnswer(overwrites, plan)}
            onClick={go}
          >
            {mode === "reset" ? "Reset project" : "Update project"}
          </Button>
        </>
      }
    >
      <Changed show={changed} />
      <Select
        label="Profile"
        value={profile}
        onChange={(event) => {
          setPicked(event.target.value);
          overwrites.reset();
        }}
        options={profiles.map(({ name }) => ({
          value: name,
          label: name === last?.name ? `${name}, applied last` : name,
        }))}
      />
      <div role="radiogroup" aria-label="How to apply it">
        <Radio
          className="is-row"
          name="mode"
          checked={mode === "update"}
          onChange={() => setMode("update")}
          note="Adds and replaces what the profile has. Keeps everything else."
        >
          Update
        </Radio>
        <Radio
          className="is-row"
          name="mode"
          checked={mode === "reset"}
          onChange={() => setMode("reset")}
          note="Leaves only what the profile has."
        >
          Reset
        </Radio>
      </div>
      <Problem error={error} />
      {plan && <PlanFacts plan={plan} />}
      <OverwriteQuestion state={overwrites} plan={plan} />
    </Dialog>
  );
}

function PlanFacts({ plan }: { plan: Preview<"applyProfile"> }) {
  const names = (items: string[]) => items.map(itemName).join(", ");
  const nothing =
    plan.adds.length + plan.replaces.length + plan.removes.length === 0;
  return (
    <Facts
      look="is-boxed"
      facts={[
        ["Changes", nothing && "Nothing. The project has all of this already."],
        ["Adds", names(plan.adds)],
        ["Replaces", names(plan.replaces)],
        ["Removes", names(plan.removes)],
        [
          "Keeps",
          plan.mode === "reset"
            ? "Sandboxes, sessions, and files in the folder’s own .pi"
            : "Everything else in the project, sandboxes and sessions",
        ],
      ]}
    />
  );
}

/** A plan names things such as `skills/commit` and `settings/theme`. */
function itemName(item: string): string {
  if (item === "models") return "the list of models";
  const [kind, name = ""] = item.split("/", 2);
  if (kind === "settings") return `${name} setting`;
  if (kind === "keys") return `${name} key`;
  if (kind === "env") return `${name} variable`;
  if (kind === "mcpServers") return `${oneLine(name)} MCP server`;
  if (kind === "packages") return item.slice("packages/".length);
  return resourceName(item);
}

/** Such as `7 resources`. */
export function resourceCount({
  resources,
  packages,
}: Pick<ListedProfile, "resources" | "packages">): string {
  return count(resources.length + packages.length, "resource");
}
