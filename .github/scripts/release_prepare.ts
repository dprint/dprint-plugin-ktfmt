#!/usr/bin/env -S deno run -A
// Used by the Release workflow (release.ts). Bumps the version in VERSION and
// pushes the bump commit to main, unless the current version has no tag yet,
// which means an earlier attempt to release it didn't finish (ex. verification
// failed and the fix was merged afterwards). In that case main is released
// as-is so the version isn't skipped.
//
// The tag isn't created here. It's created when the release is published at
// the end of the "Release build and publish" workflow (publish.ts), after
// everything has been verified.
//
// Usage: ./release_prepare.ts <patch|minor>
import { $, semver } from "automation";

const kind = Deno.args[0];
if (kind !== "patch" && kind !== "minor") {
  throw new Error(`Expected "patch" or "minor", but got: ${kind}`);
}

const rootDir = $.path(import.meta.url).parentOrThrow().parentOrThrow()
  .parentOrThrow();
const versionPath = rootDir.join("VERSION");
const currentVersion = versionPath.readTextSync().trim();

if (await tagExists(currentVersion)) {
  const newVersion = semver.format(
    semver.increment(semver.parse(currentVersion), kind),
  );
  $.logStep(`Bumping ${currentVersion} to ${newVersion}...`);
  versionPath.writeTextSync(newVersion + "\n");
  await $`git add VERSION`.cwd(rootDir);
  await $`git commit -m ${newVersion}`.cwd(rootDir);
  await $`git push origin HEAD:main`.cwd(rootDir);
} else {
  $.logWarn(
    `Version ${currentVersion} was never tagged, so releasing it without a ${kind} bump.`,
  );
}

$.logStep(`Releasing ${versionPath.readTextSync().trim()}`);

async function tagExists(tag: string) {
  const output = await $`git ls-remote --tags origin refs/tags/${tag}`.cwd(
    rootDir,
  ).text();
  return output.trim().length > 0;
}
