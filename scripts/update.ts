/**
 * Checks for a ktfmt update and, when there is one, bumps the ktfmt version
 * and runs the checks. It doesn't commit or publish anything: the daily
 * maintenance automation runs this locally and does the fixing, review, PR,
 * and release itself.
 *
 * Exits with 1 when the checks fail after a bump.
 */
import { $, semver } from "automation";

const rootDir = $.path(import.meta.dirname!).parentOrThrow();
const gradleDepRegex = /("org\.jetbrains\.kotlinx:ktfmt:)([^"]+)(")/;
const miseToolRegex = /("aqua:facebook\/ktfmt" = ")([^"]+)(")/;

const currentVersion = getPinnedVersion();
$.logLight("Found ktfmt version in build.gradle.kts:", currentVersion);

$.logStep("Getting latest ktfmt version...");
const latestRelease = await getLatestRelease();
if (
  semver.greaterOrEqual(
    parseKtfmtVersion(currentVersion),
    parseKtfmtVersion(latestRelease.version),
  )
) {
  $.log("No new update found. Exiting.");
  Deno.exit(0);
}

$.log(`Found new version: ${latestRelease.version}`);
if (!hasRequiredAssets(latestRelease)) {
  $.log(
    "Reference CLI jar is not attached to the GitHub release yet. Exiting.",
  );
  Deno.exit(0);
}
if (!await isOnMavenCentral(latestRelease.version)) {
  $.log("Artifact is not published on Maven Central yet. Exiting.");
  Deno.exit(0);
}

$.logStep("Updating ktfmt version...");
const isPatchBump = isSameMinor(currentVersion, latestRelease.version);
updateVersion(latestRelease.version);
await $`mise lock`.cwd(rootDir);

$.logStep("Running checks (mise run verify)...");
const checks = await runChecks();
const summary = `Updated ktfmt ${currentVersion} -> ${latestRelease.version} (${
  isPatchBump ? "patch" : "minor"
}).`;
if (!checks.passed) {
  $.log(checks.output);
  $.logError("Error", `${summary} Checks failed.`);
  Deno.exit(1);
}
$.log(`${summary} Checks passed.`);

interface GitHubRelease {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  assets: { name: string }[];
}

interface ParsedRelease {
  version: string;
  assets: string[];
}

function getPinnedVersion(): string {
  const text = rootDir.join("build.gradle.kts").readTextSync();
  const match = text.match(gradleDepRegex);
  if (match == null) {
    throw new Error("Could not find ktfmt version in build.gradle.kts.");
  }
  return match[2];
}

async function getLatestRelease(): Promise<ParsedRelease> {
  const token = Deno.env.get("GITHUB_TOKEN");
  const releases: GitHubRelease[] = await $.request(
    "https://api.github.com/repos/Kotlin/ktfmt/releases?per_page=100",
  )
    .header("accept", "application/vnd.github+json")
    .header(token ? { authorization: `Bearer ${token}` } : {})
    .json();
  const parsed = releases
    .filter((r) => !r.draft && !r.prerelease)
    .map((r) => {
      const version = r.tag_name.match(/^v([0-9]+\.[0-9]+(?:\.[0-9]+)?)$/)?.[1];
      return version == null
        ? undefined
        : { version, assets: r.assets.map((a) => a.name) };
    })
    .filter((r): r is ParsedRelease => r != null);
  parsed.sort((a, b) =>
    semver.compare(parseKtfmtVersion(a.version), parseKtfmtVersion(b.version))
  );
  const latest = parsed.at(-1);
  if (latest == null) {
    throw new Error("Could not find a ktfmt release.");
  }
  $.logLight("Latest ktfmt release:", latest.version);
  return latest;
}

function hasRequiredAssets(release: ParsedRelease): boolean {
  return release.assets.includes(
    `ktfmt-${release.version}-with-dependencies.jar`,
  );
}

async function isOnMavenCentral(version: string): Promise<boolean> {
  const url =
    `https://repo1.maven.org/maven2/org/jetbrains/kotlinx/ktfmt/${version}/ktfmt-${version}.pom`;
  const response = await fetch(url, { method: "HEAD" });
  return response.ok;
}

function updateVersion(to: string) {
  const gradlePath = rootDir.join("build.gradle.kts");
  const gradleText = gradlePath.readTextSync();
  if (!gradleDepRegex.test(gradleText)) {
    throw new Error("Could not find ktfmt dependency in build.gradle.kts.");
  }
  gradlePath.writeTextSync(gradleText.replace(gradleDepRegex, `$1${to}$3`));

  const misePath = rootDir.join("mise.toml");
  const miseText = misePath.readTextSync();
  if (!miseToolRegex.test(miseText)) {
    throw new Error("Could not find ktfmt tool in mise.toml.");
  }
  misePath.writeTextSync(miseText.replace(miseToolRegex, `$1${to}$3`));
}

async function runChecks(): Promise<{ passed: boolean; output: string }> {
  const result = await $`mise run verify`
    .cwd(rootDir)
    .stdout("inheritPiped")
    .stderr("inheritPiped")
    .captureCombined()
    .noThrow();
  return {
    passed: result.code === 0,
    output: result.combined,
  };
}

function parseKtfmtVersion(version: string) {
  return semver.parse(
    version.split(".").length === 2 ? `${version}.0` : version,
  );
}

function isSameMinor(a: string, b: string): boolean {
  const aVersion = parseKtfmtVersion(a);
  const bVersion = parseKtfmtVersion(b);
  return aVersion.major === bVersion.major && aVersion.minor === bVersion.minor;
}
