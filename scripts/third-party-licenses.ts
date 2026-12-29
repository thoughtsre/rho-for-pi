// Print the licenses of the open source software in the macOS app.
// scripts/build-app.sh runs this, and puts the result in the app.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

interface Component {
  name: string;
  license: string;
  source: string;
  texts: string[];
}

interface Crate {
  id: string;
  name: string;
  version: string;
  source: string | null;
  license: string | null;
  repository: string | null;
  manifest_path: string;
  targets: { kind: string[] }[];
}

interface CargoMetadata {
  packages: Crate[];
  resolve: {
    root: string;
    nodes: {
      id: string;
      deps: { pkg: string; dep_kinds: { kind: string | null }[] }[];
    }[];
  };
}

const app = resolve(import.meta.dirname, "../apps/desktop");
// License texts for crates that don't contain one, by the name of their repo.
const extraTexts = join(import.meta.dirname, "licenses");
const isLicense = /^(licen[cs]e|copying|copyright|notice|unlicense)/i;

function read(path: string): string {
  return readFileSync(path, "utf8").replaceAll("\r\n", "\n").trim();
}

function licenseTexts(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && isLicense.test(entry.name))
    .map((entry) => entry.name)
    .sort()
    .map((name) => read(join(folder, name)));
}

// The npm packages that Vite puts in the interface.
function npmPackages(): Component[] {
  const { packages } = JSON.parse(read(join(app, "package-lock.json"))) as {
    packages: Record<
      string,
      { version: string; license?: string; dev?: boolean }
    >;
  };
  return Object.entries(packages)
    .filter(([path, { dev }]) => path !== "" && !dev)
    .map(([path, { version, license }]) => {
      const name = path.replace(/^.*node_modules\//, "");
      return {
        name: `${name} ${version}`,
        license: license ?? "",
        source: `https://www.npmjs.com/package/${name}`,
        texts: licenseTexts(join(app, path)),
      };
    });
}

function crateTexts({ manifest_path, repository }: Crate): string[] {
  const texts = licenseTexts(dirname(manifest_path));
  const extra = join(extraTexts, `${repository?.split("/")[4]}.txt`);
  return texts.length === 0 && existsSync(extra) ? [read(extra)] : texts;
}

// The crates that are compiled into the app. Build scripts, macros and tests
// only run while it is built.
function crates(): Component[] {
  const metadata = JSON.parse(
    execFileSync(
      "cargo",
      [
        "metadata",
        "--locked",
        "--format-version=1",
        "--filter-platform=aarch64-apple-darwin",
      ],
      {
        cwd: join(app, "src-tauri"),
        encoding: "utf8",
        maxBuffer: 2 ** 28,
        stdio: ["ignore", "pipe", "inherit"],
      },
    ),
  ) as CargoMetadata;
  const byId = new Map(metadata.packages.map((crate) => [crate.id, crate]));
  const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
  const found = new Set<string>();
  const visit = (id: string) => {
    const macro = byId
      .get(id)
      ?.targets.some(({ kind }) => kind.includes("proc-macro"));
    if (found.has(id) || macro) return;
    found.add(id);
    for (const { pkg, dep_kinds } of nodes.get(id)?.deps ?? []) {
      if (dep_kinds.some(({ kind }) => kind === null)) visit(pkg);
    }
  };
  visit(metadata.resolve.root);

  return metadata.packages
    .filter(({ id, source }) => found.has(id) && source !== null)
    .map((crate) => ({
      name: `${crate.name} ${crate.version}`,
      license: crate.license ?? "",
      source: `https://crates.io/crates/${crate.name}/${crate.version}`,
      texts: crateTexts(crate),
    }));
}

function fonts(): Component[] {
  const folder = join(app, "src/design/fonts");
  return readdirSync(folder)
    .filter((file) => file.endsWith("-OFL.txt"))
    .sort()
    .map((file) => ({
      name: file.replace("-OFL.txt", ""),
      license: "OFL-1.1",
      source: "https://fonts.google.com",
      texts: [read(join(folder, file))],
    }));
}

const components = [...npmPackages(), ...crates(), ...fonts()];
const incomplete = components.filter(
  ({ license, texts }) => license === "" || texts.length === 0,
);
if (incomplete.length > 0) {
  console.error(
    `error: no license text for ${incomplete.map(({ name }) => name).join(", ")}. Add it to scripts/licenses.`,
  );
  process.exit(1);
}

// Many components have the same text, so print each one once.
const users = new Map<string, Component[]>();
for (const component of components) {
  for (const text of component.texts) {
    users.set(text, [...(users.get(text) ?? []), component]);
  }
}

console.log(`rho contains the open source software below. Each part has its own license.

LICENSE-node has the licenses of Node.js, and LICENSE-rust.html has those of
Rust's standard library. The packages that the rho command uses are in
node_modules, with their licenses.`);
for (const [text, parts] of users) {
  const names = parts.map(
    ({ name, license, source }) => `${name} (${license})\n  ${source}`,
  );
  console.log(`\n${"=".repeat(80)}\n\n${names.join("\n")}\n\n${text}`);
}
