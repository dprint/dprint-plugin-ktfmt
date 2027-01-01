import { $, getChecksum, processPlugin } from "automation";

const pluginName = "dprint-plugin-ktfmt";
const mainPackageName = "@dprint/ktfmt";
const outDir = "npm-dist";
// where the platform zips are extracted before being repacked as npm sub-packages.
const extractDir = "npm-binaries";

const platforms: processPlugin.Platform[] = [
  "darwin-aarch64",
  "linux-aarch64",
  "linux-x86_64",
  "windows-x86_64",
];

const zipsDirArg = parseZipsDir(Deno.args);
const rootDir = $.path(import.meta.dirname!).parentOrThrow();
const zipsRoot = zipsDirArg != null ? $.path(zipsDirArg).resolve() : rootDir;
const outRoot = rootDir.join(outDir);
const extractRoot = rootDir.join(extractDir);
const version = rootDir.join("VERSION").readTextSync().trim();

await removeIfExists(outRoot.toString());
await removeIfExists(extractRoot.toString());
extractRoot.mkdirSync({ recursive: true });

const licensePath = rootDir.join("LICENSE");
const upstreamLicensePath = rootDir.join("src/main/resources/KTFMT_LICENSE");

const platformInputs = await Promise.all(platforms.map(async (platform) => {
  const zipPath = zipsRoot.join(
    processPlugin.getStandardZipFileName(pluginName, platform),
  );
  const platformDir = extractRoot.join(platform);
  platformDir.mkdirSync({ recursive: true });
  await $`unzip -o ${zipPath.toString()} -d ${platformDir.toString()}`.quiet();
  await Deno.copyFile(
    licensePath.toString(),
    platformDir.join("LICENSE").toString(),
  );
  await Deno.copyFile(
    upstreamLicensePath.toString(),
    platformDir.join("KTFMT_LICENSE").toString(),
  );
  const binaryName = platform.startsWith("windows-")
    ? `${pluginName}.exe`
    : pluginName;
  return {
    platform,
    binaryPath: platformDir.join(binaryName).toString(),
    packageContents: platformDir.toString(),
  };
}));

const result = await processPlugin.createDprintOrgNpmPackages({
  pluginName,
  mainPackageName,
  version,
  outDir: outRoot.toString(),
  platforms: platformInputs,
  packageJsonExtra: {
    description: "Kotlin code formatter plugin for dprint wrapping ktfmt.",
    license: "MIT OR Apache-2.0",
    author: "Sargun Vohra",
    keywords: ["kotlin", "ktfmt", "code", "formatter", "dprint"],
    repository: {
      type: "git",
      url: "git+https://github.com/dprint/dprint-plugin-ktfmt.git",
    },
    bugs: {
      url: "https://github.com/dprint/dprint-plugin-ktfmt/issues",
    },
    homepage: "https://github.com/dprint/dprint-plugin-ktfmt",
  },
});

// hash the main tarball so callers can inspect the exact bytes dprint verifies
const mainPackageChecksum = await getChecksum(
  await Deno.readFile(result.mainPackageTarball),
);

// store filenames relative to npm-dist so the manifest stays portable across
// jobs and runners when npm-dist is passed via workflow artifacts
const subPackages = await Promise.all(
  result.subPackageDirs.map(async (dir, i) => {
    const pkgJson = JSON.parse(
      await Deno.readTextFile(`${dir}/package.json`),
    ) as {
      name: string;
    };
    return {
      name: pkgJson.name,
      tarball: $.path(result.subPackageTarballs[i]).basename(),
    };
  }),
);
const mainPackage = {
  name: mainPackageName,
  tarball: $.path(result.mainPackageTarball).basename(),
};

// emit a manifest so publish_npm_packages.ts knows the order, package names,
// and tarballs to publish without having to re-derive them from the directory.
await Deno.writeTextFile(
  outRoot.join("publish-manifest.json").toString(),
  JSON.stringify(
    {
      mainPackageName,
      version,
      subPackages,
      mainPackage,
      mainPackageChecksum,
    },
    undefined,
    2,
  ) + "\n",
);

console.log("Main package tarball:", result.mainPackageTarball);
console.log("Sub-package tarballs:");
for (const tgz of result.subPackageTarballs) {
  console.log("  " + tgz);
}

function parseZipsDir(args: string[]): string | undefined {
  let zipsDir: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--zips-dir") {
      const value = args[++i];
      if (value == null) {
        throw new Error("Expected a directory path after --zips-dir.");
      }
      zipsDir = value;
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }
  return zipsDir;
}

async function removeIfExists(path: string) {
  try {
    await Deno.remove(path, { recursive: true });
  } catch (err) {
    if (!(err instanceof Deno.errors.NotFound)) {
      throw err;
    }
  }
}
