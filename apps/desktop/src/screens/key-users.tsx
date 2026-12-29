import { Button, Notice, Row, Sheet } from "../design/index.ts";
import { useModels, useProfiles, useProjects } from "../rho/context.tsx";
import { count, serverName, serverOf } from "../rho/text.ts";
import { Problem, WhyListed } from "./parts.tsx";
import { useOpen } from "./route.tsx";

/** Which profiles can use a server that has its API key. */
export function KeyUsers({ provider }: { provider: string }) {
  const open = useOpen();
  const { data: servers } = useModels();
  const { data: profiles, error } = useProfiles();
  const { data: projects } = useProjects();
  const server = servers?.find((item) => item.provider === provider);
  const name = server ? serverName(server) : provider;
  const back = { screen: "key-users", provider } as const;
  const rows = profiles?.map((profile) => ({
    name: profile.name,
    lists:
      profile.models?.filter(
        (model) => serverOf(model, servers)?.provider === provider,
      ).length ?? 0,
    projects:
      projects?.filter((project) => project.profile === profile.name).length ??
      0,
  }));
  const isUsed = rows?.some(({ lists }) => lists > 0);
  const isFirst = rows?.length === 0;
  const create = () => open({ screen: "profile", choose: true, back });
  return (
    <Sheet
      title={`Who can use ${name}?`}
      parent={{ label: "Models", open: () => open({ screen: "models" }) }}
      about={
        isUsed
          ? "sbx has your key. Only projects whose profile lists a model can use it."
          : "sbx has your key. Every project is still blocked, until its profile lists a model."
      }
    >
      <section className="stack-5 narrow">
        <Problem error={error} />
        {server?.keyNote && <KeyNote>{server.keyNote}</KeyNote>}
        {rows && !isUsed && server && (
          <Notice icon="lock">
            <WhyListed server={server} />
          </Notice>
        )}
        <div className="lines">
          <h2 className="t-head">Profiles</h2>
          {isFirst && (
            <p className="mid">
              You have none yet. Create one that lists the models to use. It
              doesn’t need any resources.
            </p>
          )}
          <ul>
            {rows?.map(({ name: profile, lists, projects }) => (
              <Row
                key={profile}
                title={<strong>{profile}</strong>}
                note={[
                  projects > 0
                    ? `Last applied to ${count(projects, "project")}`
                    : "No project uses it yet",
                  lists > 0 && `Lists ${count(lists, `${name} model`)}`,
                ]
                  .filter(Boolean)
                  .join(". ")}
                action={
                  <Button
                    size="sm"
                    label={`Choose models for ${profile}`}
                    onClick={() =>
                      open({
                        screen: "profile",
                        name: profile,
                        choose: true,
                        back,
                      })
                    }
                  >
                    Choose models
                  </Button>
                }
              />
            ))}
          </ul>
          {!isFirst && (
            <div className="welcome-actions">
              <Button size="sm" icon="plus" onClick={create}>
                New profile
              </Button>
            </div>
          )}
        </div>
        {!isFirst && (
          <Notice>
            Projects keep their own copies. After you change a profile, apply it
            again to each project that should use {name}.
          </Notice>
        )}
        <div className="line">
          {isFirst && (
            <Button kind="main" onClick={create}>
              Create a profile
            </Button>
          )}
          <Button
            kind={isFirst ? "quiet" : "main"}
            onClick={() =>
              open({ screen: projects?.length === 0 ? "home" : "models" })
            }
          >
            {isFirst ? "Later" : "Done"}
          </Button>
        </div>
      </section>
    </Sheet>
  );
}

/** What else a server on this Mac needs, in rho's own words. */
export function KeyNote({ children }: { children: string }) {
  return (
    <Notice tone="warn">
      <p className="reads selectable">{children}</p>
    </Notice>
  );
}
