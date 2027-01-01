#!/usr/bin/env -S deno run -A
import { defineMatrix, expr, job, workflow } from "gagen";

const pluginName = "dprint-plugin-ktfmt";
const npmPackageName = "@dprint/ktfmt";

interface ProfileData {
  os: string;
  target: string;
}

const profiles: ProfileData[] = [
  { os: "ubuntu-latest", target: "x86_64-unknown-linux-gnu" },
  { os: "ubuntu-24.04-arm", target: "aarch64-unknown-linux-gnu" },
  { os: "macos-latest", target: "aarch64-apple-darwin" },
  { os: "windows-latest", target: "x86_64-pc-windows-msvc" },
];

// set when the release workflow (publish.ts) calls this workflow to build and
// test the release commit before anything is tagged or published
const isRelease = expr("inputs.release").equals(true);
const isNotRelease = isRelease.not();
// the commit to build, which for a release is the version bump commit pushed
// after the release workflow started. Empty otherwise, which checks out the
// commit that triggered the run.
const checkoutRef = expr("inputs.ref");
const releaseVersion = expr("inputs.version");

const matrix = defineMatrix({
  include: profiles.map((profile) => ({
    os: profile.os,
    target: profile.target,
  })),
});

const isMac = matrix.os.equals("macos-latest");

const hygieneJob = job("hygiene", {
  name: "hygiene",
  runsOn: "ubuntu-latest",
  timeoutMinutes: 30,
  permissions: { contents: "read" },
  steps: [
    {
      name: "Checkout",
      uses: "actions/checkout@v6",
      with: { ref: checkoutRef, "persist-credentials": false },
    },
    {
      uses: "jdx/mise-action@v5",
      with: { cache: true, install: true },
    },
    { uses: "denoland/setup-deno@v2" },
    {
      name: "Check formatting and lints",
      run: "mise run check",
    },
    {
      name: "Lint workflow generation",
      run: [
        "./.github/workflows/ci.ts --lint",
        "./.github/workflows/publish.ts --lint",
        "./.github/workflows/release.ts --lint",
      ],
    },
  ],
});

const jvmJob = job("jvm", {
  name: "jvm",
  runsOn: "ubuntu-latest",
  timeoutMinutes: 30,
  permissions: { contents: "read" },
  steps: [
    {
      name: "Checkout",
      uses: "actions/checkout@v6",
      with: { ref: checkoutRef, "persist-credentials": false },
    },
    {
      uses: "jdx/mise-action@v5",
      with: { cache: true, install: true },
    },
    {
      name: "Build and unit test",
      run: "mise run build",
    },
  ],
});

const buildJob = job("build", {
  name: `native (${matrix.target})`,
  runsOn: matrix.os,
  timeoutMinutes: 45,
  permissions: { contents: "read" },
  strategy: { matrix, failFast: false },
  steps: [
    {
      name: "Checkout",
      uses: "actions/checkout@v6",
      with: { ref: checkoutRef, "persist-credentials": false },
    },
    {
      // native-image compiles and links with MSVC on Windows
      if: "runner.os == 'Windows'",
      uses: "ilammy/msvc-dev-cmd@v1",
    },
    {
      uses: "jdx/mise-action@v5",
      with: { cache: true, install: true },
    },
    {
      // default shell on purpose: under Git Bash, its link.exe shadows MSVC's
      name: "Build native executable",
      run: "mise run native",
    },
    {
      name: "Sign and notarize (macOS)",
      if: isMac.and(isRelease),
      shell: "bash",
      env: {
        APPLE_CERTIFICATE_BASE64: expr("secrets.APPLE_CERTIFICATE_BASE64"),
        APPLE_CERTIFICATE_PASSWORD: expr("secrets.APPLE_CERTIFICATE_PASSWORD"),
        APPLE_API_KEY_BASE64: expr("secrets.APPLE_API_KEY_BASE64"),
        APPLE_API_KEY_ID: expr("secrets.APPLE_API_KEY_ID"),
        APPLE_API_ISSUER_ID: expr("secrets.APPLE_API_ISSUER_ID"),
      },
      run:
        `./.github/scripts/sign_and_notarize_macos.sh build/native/nativeCompile/${pluginName}`,
    },
    {
      // exercise macOS hardened runtime on PR and main builds too
      name: "Ad-hoc sign for hardened runtime test (macOS)",
      if: isMac.and(isNotRelease),
      shell: "bash",
      run:
        `codesign --force --options runtime --sign - build/native/nativeCompile/${pluginName}`,
    },
    {
      // not `mise run package`: its native dependency would rerun Gradle under Git Bash
      name: "Package",
      shell: "bash",
      env: { TARGET: matrix.target },
      run: [
        "scripts/package.sh",
        `test -f "dist/${pluginName}-$TARGET.zip"`,
      ],
    },
    {
      name: "Integration tests",
      if: "runner.os != 'Windows'",
      run: "bats tests",
    },
    {
      name: "Parity with the ktfmt CLI on okhttp",
      if: matrix.target.equals("x86_64-unknown-linux-gnu"),
      run: "scripts/parity-okhttp.sh",
    },
    {
      name: "Smoke test",
      if: "runner.os == 'Windows'",
      shell: "bash",
      run: "scripts/smoke.sh",
    },
    {
      name: "Upload artifacts",
      uses: "actions/upload-artifact@v7",
      with: {
        name: `${matrix.target}-artifacts`,
        path: `dist/${pluginName}-${matrix.target}.zip`,
        "if-no-files-found": "error",
      },
    },
  ],
});

// GraalVM can't build for Windows on ARM. There, dprint falls back to the
// x86_64 build, which Windows runs under emulation; this checks that it works
// with a native ARM64 dprint.
const windowsArmJob = job("windows_arm", {
  name: "windows-arm (x86_64 under emulation)",
  needs: [buildJob],
  runsOn: "windows-11-arm",
  timeoutMinutes: 15,
  permissions: { contents: "read" },
  steps: [
    {
      name: "Checkout",
      uses: "actions/checkout@v6",
      with: { ref: checkoutRef, "persist-credentials": false },
    },
    {
      uses: "jdx/mise-action@v5",
      with: { cache: true, install_args: "aqua:dprint/dprint" },
    },
    {
      uses: "actions/download-artifact@v8",
      with: { name: "x86_64-pc-windows-msvc-artifacts", path: "dist" },
    },
    {
      name: "Smoke test",
      shell: "bash",
      run: "scripts/smoke.sh x86_64-pc-windows-msvc",
    },
  ],
});

const draftReleaseJob = job("draft_release", {
  name: "draft_release",
  if: isRelease,
  needs: [hygieneJob, jvmJob, buildJob, windowsArmJob],
  runsOn: "ubuntu-latest",
  timeoutMinutes: 15,
  permissions: { contents: "write" },
  steps: [
    {
      // full history so the release notes script can reach the previous tag
      name: "Checkout",
      uses: "actions/checkout@v6",
      with: {
        ref: checkoutRef,
        "fetch-depth": 0,
        "persist-credentials": false,
      },
    },
    {
      name: "Download artifacts",
      uses: "actions/download-artifact@v8",
      with: { pattern: "*-artifacts", path: ".", "merge-multiple": true },
    },
    { uses: "denoland/setup-deno@v2" },
    {
      name: "Create plugin file",
      run:
        "deno run --allow-read=. --allow-write=. scripts/create_plugin_file.ts",
    },
    {
      name: "Update Config Schema",
      run: [
        "# set the version of the config schema and add the overview of the plugin's page on dprint.dev",
        `deno run -A --minimum-dependency-age=0 jsr:@dprint/automation@0.17.0/tasks/release-schema deployment/schema.json ${releaseVersion} --npm ${npmPackageName}`,
      ],
    },
    {
      name: "Create release notes",
      run:
        "deno run -A ./scripts/generate_release_notes.ts > ${{ github.workspace }}-CHANGELOG.txt",
    },
    {
      // a draft left over from an earlier attempt at releasing this version
      // would otherwise stick around next to the new one
      name: "Delete previous draft release",
      env: {
        GH_TOKEN: expr("secrets.GITHUB_TOKEN"),
        VERSION: releaseVersion,
      },
      run: [
        `is_draft="$(gh release view "$VERSION" --repo "$GITHUB_REPOSITORY" --json isDraft --jq .isDraft 2>/dev/null || true)"`,
        `if [ "$is_draft" = "true" ]; then`,
        `  gh release delete "$VERSION" --repo "$GITHUB_REPOSITORY" --yes`,
        `fi`,
      ],
    },
    {
      // the tag doesn't exist yet. Publishing the draft at the end of the
      // release workflow creates it on this commit, and uploading to a draft
      // first is also what immutable releases require.
      name: "Draft release",
      env: {
        GH_TOKEN: expr("secrets.GITHUB_TOKEN"),
        VERSION: releaseVersion,
        RELEASE_SHA: checkoutRef,
      },
      run: [
        `gh release create "$VERSION" --repo "$GITHUB_REPOSITORY" --draft --target "$RELEASE_SHA" --title "$VERSION"`,
        "--notes-file ${{ github.workspace }}-CHANGELOG.txt",
        ...profiles.map((profile) => `${pluginName}-${profile.target}.zip`),
        "plugin.json",
        "deployment/schema.json",
      ].join(" \\\n  "),
    },
  ],
});

workflow({
  name: "CI",
  on: {
    pull_request: { branches: ["main"] },
    push: { branches: ["main"] },
    // called by the release workflow (publish.ts)
    workflow_call: {
      inputs: {
        release: {
          type: "boolean",
          description:
            "Build the release artifacts and draft the GitHub release",
          default: false,
        },
        ref: { type: "string", description: "Commit to build", default: "" },
        version: {
          type: "string",
          description: "Version being released",
          default: "",
        },
      },
      secrets: {
        APPLE_CERTIFICATE_BASE64: {
          description:
            "Base64-encoded Developer ID Application .p12 certificate",
          required: true,
        },
        APPLE_CERTIFICATE_PASSWORD: {
          description:
            "Password for the Developer ID Application .p12 certificate",
          required: true,
        },
        APPLE_API_KEY_BASE64: {
          description: "Base64-encoded App Store Connect API .p8 private key",
          required: true,
        },
        APPLE_API_KEY_ID: {
          description: "App Store Connect API key ID",
          required: true,
        },
        APPLE_API_ISSUER_ID: {
          description: "App Store Connect API issuer ID",
          required: true,
        },
      },
    },
  },
  permissions: {},
  concurrency: {
    group:
      "${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}",
    cancelInProgress: true,
  },
  jobs: [hygieneJob, jvmJob, buildJob, windowsArmJob, draftReleaseJob],
}).writeOrLint({
  filePath: new URL("./ci.generated.yml", import.meta.url),
  header: "# GENERATED BY ./ci.ts -- DO NOT DIRECTLY EDIT",
  pinDeps: true,
});
