import { $, processPlugin } from "automation";

const rootDir = $.path(import.meta.dirname!).parentOrThrow();
const version = rootDir.join("VERSION").readTextSync().trim();

await processPlugin.createDprintOrgProcessPlugin({
  pluginName: "dprint-plugin-ktfmt",
  version,
  platforms: [
    "darwin-aarch64",
    "linux-aarch64",
    "linux-x86_64",
    "windows-x86_64",
  ],
  isTest: Deno.args.some((a) => a === "--test"),
});
