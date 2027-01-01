# dprint-plugin-ktfmt

[![npm version](https://img.shields.io/npm/v/@dprint/ktfmt.svg)](https://www.npmjs.com/package/@dprint/ktfmt)
[![CI](https://github.com/dprint/dprint-plugin-ktfmt/workflows/CI/badge.svg)](https://github.com/dprint/dprint-plugin-ktfmt/actions?query=workflow%3ACI)

Adapter for [ktfmt](https://github.com/Kotlin/ktfmt) for use as a formatting
process plugin in [dprint](https://github.com/dprint/dprint). It formats Kotlin
(`.kt` and `.kts`) files and matches the ktfmt CLI's output.

Originally created by [Sargun Vohra](https://github.com/sargunv).

## Install

[Install](https://dprint.dev/install/) and [setup](https://dprint.dev/setup/)
dprint.

Then in your project's directory with a dprint.json file, run:

```shellsession
dprint add ktfmt
```

Note: This is a process plugin that runs a standalone native executable (not
sandboxed like Wasm plugins). You do not need Java or ktfmt installed on your
machine.

## Configuration

Options go under the `ktfmt` key:

```jsonc
{ "ktfmt": { "style": "google", "lineWidth": 100 } }
```

| Option                 | Values                         | Default                               |
| ---------------------- | ------------------------------ | ------------------------------------- |
| `style`                | `meta`, `google`, `kotlinlang` | `meta`                                |
| `lineWidth`            | integer                        | global `lineWidth`, else 100          |
| `blockIndent`          | integer                        | from `style` (2, 2, 4)                |
| `continuationIndent`   | integer                        | from `style` (4, 2, 4)                |
| `trailingCommas`       | `complete`, `onlyAdd`, `none`  | `onlyAdd` for `meta`, else `complete` |
| `removeUnusedImports`  | boolean                        | `true`                                |
| `preserveLambdaBreaks` | boolean                        | `true`                                |
| `newLineKind`          | `auto`, `lf`, `crlf`, `system` | global `newLineKind`, else `auto`     |

`style` picks one of ktfmt's presets (`--meta-style`, `--google-style`,
`--kotlinlang-style`), and the other options override its settings.

Like other dprint plugins, `lineWidth` and `newLineKind` default to dprint's
global options. If your global `lineWidth` isn't 100, set `"ktfmt": {
"lineWidth": 100 }` to keep ktfmt's default. The global `indentWidth` and
`useTabs` don't apply: each style sets its own indents, and ktfmt only indents
with spaces.

`.editorconfig` files are not read, and range formatting is not supported.

For an overview of the config, see https://dprint.dev/plugins/ktfmt/config/

## Platforms

Linux (x86_64, aarch64), macOS (aarch64), and Windows (x86_64).

## Performance

Formatting okhttp's 617 Kotlin files with `dprint fmt` on a 32-core Linux
machine:

| Setup                                      | Time   |
| ------------------------------------------ | ------ |
| dprint-plugin-exec + ktfmt on the JVM      | 40.6 s |
| dprint-plugin-exec + ktfmt's native binary | 1.11 s |
| dprint-plugin-ktfmt                        | 0.8 s  |

## Versioning

This repo automatically upgrades to the latest version of ktfmt once a day. You
can check which version of ktfmt is being used by looking at
`org.jetbrains.kotlinx:ktfmt` in the `build.gradle.kts` file in this repo:

https://github.com/dprint/dprint-plugin-ktfmt/blob/main/build.gradle.kts

The version of this plugin does not reflect the version of ktfmt. Upgrading the
plugin may change formatting the same way upgrading ktfmt would.

## License

MIT OR Apache-2.0. The plugin bundles ktfmt, which is Apache-2.0 (see
`KTFMT_LICENSE`).
