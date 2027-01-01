Wrapper plugin that formats Kotlin code via a native build of
[ktfmt](https://github.com/Kotlin/ktfmt).

Formats `.kt` and `.kts` files on Linux (`x86_64`, `aarch64`), macOS
(`aarch64`), and Windows (`x86_64`).

> **Warning:** This is a process plugin. Using this will cause the CLI to
> download, run, and communicate with a separate process that is not sandboxed
> (unlike Wasm plugins).

## Install and setup

In your project's directory with a dprint.json file, run:

```shellsession
dprint add ktfmt
```

This will update your config file to have an entry for the plugin. Then
optionally specify a `"ktfmt"` property to add configuration:

```jsonc
{
  "ktfmt": {
    // ktfmt's config goes here
  },
  "plugins": [
    // run `dprint add ktfmt` to add the latest plugin reference here
  ]
}
```
