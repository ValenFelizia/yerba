#!/usr/bin/env node
// Applies the features in this repo to an official T3 Code release and builds a desktop frontend.
// Node only, no dependencies. See README.md.
import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const REPO = import.meta.dirname;
const UPSTREAM = "https://github.com/pingdotgg/t3code.git";
const T3_HOME = process.env.T3CODE_HOME || path.join(os.homedir(), ".t3");
const HOME = process.env.YERBA_HOME || path.join(T3_HOME, "yerba");
const SOURCE = path.join(HOME, "source");
const OUTPUT = path.join(HOME, "current");
const WEB = path.join(SOURCE, "apps/web");
const LOCAL_CONFIG = "apps/web/src/yerba/localConfig.ts";
const WINDOWS = process.platform === "win32";

// Commits in the managed source only, never in this repo. The message goes last.
const COMMIT = [
  ...["-c", "user.name=yerba", "-c", "user.email=yerba@localhost", "-c", "commit.gpgsign=false"],
  ...["commit", "-q", "--no-verify", "-m"],
];

// Running `.cmd` launchers through the shell is deliberate, see `run`.
process.noDeprecation = true;

class Stop extends Error {}
const say = (text) => console.log(`\n==> ${text}`);
const tagOf = (version) => `v${version}`;
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

function git(args, { cwd = SOURCE, allowFailure = false } = {}) {
  const run = spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 1 << 28 });
  if (run.error) throw new Stop(`Falta git: ${run.error.message}`);
  if (run.status !== 0 && !allowFailure) throw new Stop(`git ${args[0]}: ${run.stderr.trim()}`);
  return { ok: run.status === 0, out: run.stdout, err: run.stderr };
}

/** Runs a tool, keeps its output in a log and prints only the end of a failure. */
function run(name, command, args, { cwd = SOURCE, env = {} } = {}) {
  const log = path.join(HOME, "logs", `${name}.log`);
  fs.mkdirSync(path.dirname(log), { recursive: true });
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const out = fs.openSync(log, "w");
    // `.cmd` launchers need a shell on Windows. Arguments are paths from this repo or T3 Code.
    const child = spawn(WINDOWS ? `"${command}"` : command, WINDOWS ? args.map((arg) => `"${arg}"`) : args, {
      cwd,
      env: { ...process.env, ...env },
      shell: WINDOWS,
      stdio: ["ignore", out, out],
    });
    child.on("error", (error) => reject(new Stop(`No pude ejecutar ${command}: ${error.message}`)));
    child.on("close", (code) => {
      fs.closeSync(out);
      const seconds = Math.round((Date.now() - started) / 1000);
      console.log(`    ${code === 0 ? "ok   " : "FALLÓ"} ${name} (${seconds}s)`);
      if (code !== 0) console.log(fs.readFileSync(log, "utf8").trimEnd().split("\n").slice(-25).join("\n"));
      resolve(code === 0);
    });
  });
}

function installedVersion() {
  const userdata = path.join(T3_HOME, "userdata");
  for (const read of [
    // The desktop file can lag one release behind, so the running server's own report goes first.
    () => readJson(path.join(userdata, "server-runtime.json")).serverVersion,
    () => fs.readFileSync(path.join(userdata, "desktop-last-started-version"), "utf8"),
  ]) {
    try {
      const version = /\d+\.\d+\.\d+(?:-[\w.]+)?/.exec(read())?.[0];
      if (version) return version;
    } catch {
      // Try the next place.
    }
  }
  throw new Stop("No encontré la versión instalada de T3 Code. Indicala con --version 0.1.17.");
}

async function latestVersion() {
  const response = await fetch("https://api.github.com/repos/pingdotgg/t3code/releases/latest", {
    headers: process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {},
  });
  if (!response.ok) throw new Stop(`GitHub respondió ${response.status} al buscar la última versión.`);
  return (await response.json()).tag_name.replace(/^v/, "");
}

function listFiles(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs
    .readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(directory, path.join(entry.parentPath, entry.name)).replaceAll("\\", "/"));
}

function loadConfig() {
  const file = path.join(REPO, "config.local.json");
  return fs.existsSync(file) ? readJson(file) : {};
}

function loadFeatures(config) {
  const all = fs
    .readdirSync(path.join(REPO, "features"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => {
      const directory = path.join(REPO, "features", name);
      return {
        name,
        directory,
        patch: path.join(directory, "upstream.patch"),
        files: listFiles(path.join(directory, "files")),
        ...readJson(path.join(directory, "feature.json")),
      };
    });
  const owners = new Map();
  for (const feature of all) {
    for (const file of [...feature.edits, ...feature.files]) {
      if (owners.has(file)) throw new Stop(`${feature.name} y ${owners.get(file)} tocan ${file}.`);
      owners.set(file, feature.name);
    }
  }
  if (!config.features) return all;
  return config.features.map((name) => {
    const feature = all.find((candidate) => candidate.name === name);
    if (!feature) throw new Stop(`config.local.json pide "${name}", que no existe en features/.`);
    return feature;
  });
}

function writeLocalConfig(config) {
  const types = { ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg" };
  const spaces = config.spaces ?? [];
  const logos = {};
  for (const space of spaces) {
    if (!space.logo) continue;
    const type = types[path.extname(space.logo).toLowerCase()];
    if (!type) throw new Stop(`El logo de ${space.name} tiene que ser SVG, PNG, WebP o JPG.`);
    const bytes = fs.readFileSync(path.resolve(REPO, space.logo));
    logos[space.id] = `data:${type};base64,${bytes.toString("base64")}`;
  }
  const file = path.join(SOURCE, LOCAL_CONFIG);
  const source = fs.readFileSync(file, "utf8");
  const values = {
    LOCAL_SPACES: spaces.map(({ id, name, projects }) => ({ id, name, projectNames: projects })),
    LOCAL_SPACE_LOGOS: logos,
  };
  fs.writeFileSync(
    file,
    source.replace(/^(export const (\w+):.*? = ).*;$/gm, (_, head, name) => `${head}${JSON.stringify(values[name])};`),
  );
}

function fetchTags(versions) {
  if (!fs.existsSync(path.join(SOURCE, ".git"))) {
    fs.mkdirSync(SOURCE, { recursive: true });
    git(["init", "-q"]);
    git(["remote", "add", "origin", UPSTREAM]);
    git(["config", "core.autocrlf", "false"]);
    git(["config", "core.longpaths", "true"]);
  }
  // Each patch's base release is needed too, so git can merge a patch whose surroundings moved.
  for (const tag of new Set(versions.map(tagOf))) {
    if (git(["rev-parse", "-q", "--verify", `refs/tags/${tag}`], { allowFailure: true }).ok) continue;
    if (!git(["fetch", "-q", "--depth", "1", "origin", "tag", tag], { allowFailure: true }).ok) {
      throw new Stop(`T3 Code no publicó la versión ${tag}.`);
    }
  }
}

function assertNoUnsavedWork() {
  const dirty = git(["status", "--porcelain", "--untracked-files=all"], { allowFailure: true })
    .out.split("\n")
    .filter((line) => line && !line.endsWith(LOCAL_CONFIG) && !line.endsWith("pnpm-lock.yaml"));
  if (dirty.length > 0) {
    throw new Stop(
      `Hay cambios sin exportar en ${SOURCE}:\n${dirty.join("\n")}\nGuardalos con "export" o descartalos con --discard.`,
    );
  }
}

function resetSource(version) {
  git(["reset", "-q", "--hard"]);
  git(["clean", "-fdq"]);
  git(["checkout", "-q", "--detach", tagOf(version)]);
}

/** Applies one feature as a commit, or leaves the source untouched and returns the reason. */
function applyFeature(feature) {
  const taken = feature.files.find((file) => fs.existsSync(path.join(SOURCE, file)));
  if (taken) return `T3 Code ahora trae su propio ${taken}`;
  if (fs.existsSync(feature.patch)) {
    const applied = git(["apply", "--3way", "--whitespace=nowarn", feature.patch], { allowFailure: true });
    if (!applied.ok) {
      git(["reset", "-q", "--hard"]);
      git(["clean", "-fdq"]);
      return `el parche choca: ${applied.err.trim().split("\n").at(-1)}`;
    }
  }
  if (feature.files.length > 0) {
    fs.cpSync(path.join(feature.directory, "files"), SOURCE, { recursive: true });
  }
  git(["add", "-A"]);
  git([...COMMIT, feature.name]);
  return null;
}

function applyAll(version, features, config) {
  resetSource(version);
  const applied = [];
  const skipped = [];
  // The shared defaults come first: any feature may read them.
  const shared = path.join(REPO, "shared");
  fs.cpSync(shared, SOURCE, { recursive: true });
  git(["add", "-A"]);
  git([...COMMIT, "shared"]);
  for (const feature of features) {
    const reason = applyFeature(feature);
    console.log(`    ${reason ? "OMITIDA" : "ok     "} ${feature.name}${reason ? `: ${reason}` : ""}`);
    if (reason) skipped.push({ name: feature.name, reason });
    else applied.push(feature);
  }
  writeLocalConfig(config);
  return { applied, skipped };
}

async function install(version) {
  const stamp = path.join(SOURCE, ".git", "yerba-installed");
  if (fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8") === version) return;
  say("Instalando dependencias (sólo la primera vez por versión, tarda unos minutos)");
  if (!(await run("install", "vp", ["i"]))) throw new Stop("Falló la instalación de dependencias.");
  git(["checkout", "-q", "--", "pnpm-lock.yaml"]);
  const playwright = path.join(WEB, "node_modules/playwright/cli.js");
  if (!(await run("chromium", "node", [playwright, "install", "--only-shell", "chromium"]))) {
    throw new Stop("No pude instalar el Chromium de las pruebas.");
  }
  fs.writeFileSync(stamp, version);
}

async function verify(features, label) {
  const tests = features.flatMap((feature) => feature.files.filter((file) => /\.test\.tsx?$/.test(file)));
  const sources = features
    .flatMap((feature) => [...feature.files, ...feature.edits])
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file));
  const relative = (files) => files.map((file) => path.posix.relative("apps/web", file));
  const browser = tests.filter((file) => file.includes(".browser.test."));
  const unit = tests.filter((file) => !file.includes(".browser.test."));
  const checker = path.join(SOURCE, "node_modules/.bin", WINDOWS ? "effect-tsgo.cmd" : "effect-tsgo");
  const results = await Promise.all([
    run(`tipos-${label}`, checker, ["vp", "check", "--no-fmt", ...sources]),
    unit.length === 0 || run(`tests-${label}`, "vp", ["test", "run", ...relative(unit), "--project", "unit"], { cwd: WEB }),
    browser.length === 0 ||
      run(`navegador-${label}`, "vp", ["test", "run", ...relative(browser), "--project", "browser"], { cwd: WEB }),
  ]);
  return results.every(Boolean);
}

/** Copies the build in place. index.html goes last, because T3 Code reloads when it changes. */
function publish(version, applied, skipped) {
  const dist = path.join(WEB, "dist");
  const guard = fs
    .readFileSync(path.join(REPO, "guard.js"), "utf8")
    .replace("__BUILT_VERSION__", version);
  const html = fs.readFileSync(path.join(dist, "index.html"), "utf8");
  const guarded = html.replace("<head>", '<head>\n    <script src="/yerba-guard.js"></script>');
  if (guarded === html) throw new Stop("El index.html de T3 Code cambió y no pude agregar el guard.");
  fs.writeFileSync(path.join(dist, "yerba-guard.js"), guard);
  const report = { version, features: applied.map((feature) => feature.name), skipped };
  fs.writeFileSync(path.join(dist, "yerba.json"), `${JSON.stringify(report, null, 2)}\n`);

  fs.cpSync(dist, OUTPUT, {
    recursive: true,
    filter: (source) => path.relative(dist, source) !== "index.html",
  });
  fs.writeFileSync(path.join(OUTPUT, "index.html.next"), guarded);
  fs.renameSync(path.join(OUTPUT, "index.html.next"), path.join(OUTPUT, "index.html"));
  const built = new Set(listFiles(dist));
  for (const file of listFiles(OUTPUT)) if (!built.has(file)) fs.rmSync(path.join(OUTPUT, file));
}

async function build(options) {
  const config = loadConfig();
  const version = options.version;
  say(`T3 Code ${version}`);
  const wanted = loadFeatures(config);
  fetchTags([version, ...wanted.map((feature) => feature.base)]);
  if (!options.discard) assertNoUnsavedWork();
  let { applied, skipped } = applyAll(version, wanted, config);
  if (options.command === "check") return finish(skipped, options, applied);
  if (applied.length === 0) throw new Stop("Ninguna feature se pudo aplicar.");
  await install(version);

  say("Verificando");
  if (!(await verify(applied, "todo"))) {
    say("Algo falló. Busco qué feature es para dejarla afuera");
    const healthy = [];
    for (const feature of applied) {
      if (await verify([feature], feature.name)) healthy.push(feature);
      else skipped.push({ name: feature.name, reason: "fallaron sus pruebas o sus tipos" });
    }
    if (healthy.length === applied.length) throw new Stop("Las features fallan juntas, pero no por separado.");
    if (healthy.length === 0) throw new Stop("Ninguna feature pasó la verificación.");
    const again = applyAll(version, healthy, config);
    skipped.push(...again.skipped);
    applied = again.applied;
    if (!(await verify(applied, "resto"))) throw new Stop("El resto de las features tampoco pasó.");
  }

  say("Compilando");
  if (!(await run("build", "vp", ["build"], { cwd: WEB, env: { APP_VERSION: version } }))) {
    throw new Stop("Falló la compilación.");
  }
  if (options.publish) {
    publish(version, applied, skipped);
    say(`Listo: ${OUTPUT}`);
    console.log("    La primera vez, o si T3 volvió al frontend oficial: View > Use Custom Frontend… y pegá esa ruta.");
  }
  finish(skipped, options, applied);
}

function finish(skipped, options, applied) {
  say(`Activas: ${applied.map((feature) => feature.name).join(", ") || "ninguna"}`);
  for (const { name, reason } of skipped) console.log(`    Omitida ${name}: ${reason}`);
  if (skipped.length > 0 && options.strict) process.exitCode = 1;
}

/** Writes the source checkout back into features/, on the release it is based on. */
function exportFeatures() {
  const base = git(["describe", "--tags", "--abbrev=0"]).out.trim().replace(/^v/, "");
  for (const feature of loadFeatures({})) {
    if (![...feature.files, ...feature.edits].some((file) => fs.existsSync(path.join(SOURCE, file)))) continue;
    // Files a feature adds live in its own folder, so new ones there are picked up.
    const own = `apps/web/src/yerba/${feature.name}`;
    const files = new Set([...feature.files, ...listFiles(path.join(SOURCE, own)).map((file) => `${own}/${file}`)]);
    if (![...files].some((file) => fs.existsSync(path.join(SOURCE, file))) && files.size > 0) {
      console.log(`    ${feature.name}: no está aplicada, no la toco`);
      continue;
    }
    const patch = git(["diff", "--full-index", "--binary", tagOf(base), "--", ...feature.edits]).out;
    if (files.size === 0 && patch === "") {
      console.log(`    ${feature.name}: no está aplicada, no la toco`);
      continue;
    }
    for (const file of files) {
      const target = path.join(feature.directory, "files", file);
      const source = path.join(SOURCE, file);
      if (!fs.existsSync(source)) fs.rmSync(target, { force: true });
      else {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.copyFileSync(source, target);
      }
    }
    if (patch) fs.writeFileSync(feature.patch, patch);
    const manifest = path.join(feature.directory, "feature.json");
    fs.writeFileSync(manifest, `${JSON.stringify({ ...readJson(manifest), base }, null, 2)}\n`);
    // Exported work is safe, so commit it: a build only refuses to discard what is still dirty.
    for (const file of [...files, ...feature.edits]) git(["add", "-A", "--", file], { allowFailure: true });
    git([...COMMIT, feature.name], { allowFailure: true });
    console.log(`    ${feature.name}: exportada sobre ${base}`);
  }
}

function pull() {
  if (!git(["remote", "get-url", "origin"], { cwd: REPO, allowFailure: true }).ok) return;
  const before = git(["rev-parse", "HEAD"], { cwd: REPO }).out.trim();
  if (!git(["pull", "-q", "--ff-only"], { cwd: REPO, allowFailure: true }).ok) {
    console.log("    No pude bajar cambios del repo. Sigo con lo que hay en esta máquina.");
    return;
  }
  const news = git(["log", "--format=    %an: %s", `${before}..HEAD`], { cwd: REPO }).out;
  if (news) console.log(`Cambios nuevos:\n${news}`);
}

const HELP = `node yerba.mjs <comando>

  update   baja los cambios de este repo y hace build
  build    aplica las features a tu versión de T3 Code, prueba, compila y publica
  check    sólo comprueba si las features se aplican
  export   guarda en features/ lo que editaste en ${SOURCE}

  --version <x.y.z|latest>   por defecto, la versión instalada
  --no-publish               compila sin actualizar el frontend en uso
  --strict                   termina con error si se omitió alguna feature
  --discard                  descarta cambios sin exportar
`;

async function main() {
  const [command = "help", ...rest] = process.argv.slice(2);
  const flag = rest.indexOf("--version");
  const requested = flag === -1 ? null : rest[flag + 1];
  if (command === "export") return exportFeatures();
  if (!["update", "build", "check"].includes(command)) return console.log(HELP);
  if (command === "update") pull();
  await build({
    command,
    version: requested === "latest" ? await latestVersion() : (requested ?? installedVersion()),
    publish: !rest.includes("--no-publish"),
    strict: rest.includes("--strict"),
    discard: rest.includes("--discard"),
  });
}

main().catch((error) => {
  console.error(`\nERROR: ${error instanceof Stop ? error.message : error.stack}`);
  console.error("No cambié el frontend en uso. T3 Code oficial sigue disponible en View > Restore Bundled Frontend.");
  process.exitCode = 1;
});
