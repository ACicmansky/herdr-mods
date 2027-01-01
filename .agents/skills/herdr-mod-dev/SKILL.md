---
name: herdr-mod-dev
description: Create, edit, and verify Herdr desktop mods, layouts, themes, Windows PowerShell helpers, and LeafLauncher in herdr-mods. Use when modifying mods/*, layouts/*, themes/*, tools/leaf-launcher/*, or setup scripts.
---

# Herdr Mod & Config Development

Use this skill when building or updating custom mods, layouts, themes, Windows PowerShell helpers, or `LeafLauncher` in `herdr-mods`.

## 1. Repository & Mod Layout

Each mod lives in `mods/<name>/`:
- `mod.json`: Placement and overlay defaults (`{ "place": "none" | "left" | "right" | "top" | "bottom", "size"?: number, "title"?: string, "overlay"?: { "width": number, "height": number }, "focusable"?: true, "palette"?: [...], "link_handlers"?: [...] }`).
- `jsconfig.json`: ES2022 + `bundler` resolution + `checkJs: true` + `strictNullChecks: false` (do not turn on `strictNullChecks` or add browser `lib`s; they collide with `gpui-kit.d.ts`).
- `main.js`: Default-exports a class extending `View`.
- Optional modules & assets: `*.js` (imported via `./helper.js`), `link.js` (the terminal link handler, see §2), `*.svg` (referenced from `appHome()`, e.g., `mods/<name>/icon.svg`), and `test.cjs` for Node unit tests.

### Shipped vs. Custom Assets
- Shipped layouts (`main`, `terminals`, `win98`) and shipped mods (`spaces`, `agents`, `tabs`, `pane`, `files`, `changes`, `menu`, `toast`, `workspace-chrome`, `workspace-status`, etc.) are overwritten by `herdr-app.exe` at startup (edits get moved to `<name>-edited`).
- Always clone before modifying shipped assets (`herdr-app do layout.clone` / `herdr-app do mod.clone`) or keep changes inside custom mods (`mods/agy-status/`, `mods/personal-chrome/`, `mods/personal-spaces/`, `mods/personal-menu/`, `mods/file-viewer/`, `mods/sound-library/`).

## 2. `gpui-kit` / `gpui-base` / `herdr` API Discipline

- **Verify APIs against the generated `.d.ts` files** (`C:\Users\Andrej\.config\herdr-app\herdr.d.ts` and `gpui-kit.d.ts`) before calling any function or reading any field. Never guess exports (for example, tabs live on `spaces()[i].tabs`; there is no `tabs()` export).
- **Initialize state in `init(_props, cx)`:**
  - Initialize `gpui-base` state objects (`SliderState.new(...)`, `InputState.new(...)`, `ScrollHandle.new()`) unconditionally in `init()` before `props()` or `window()` may be populated on cold starts.
  - Pair deferred startup reads with `cx.timer.after(...)` when `props()` arrives late.
  - Guard startup `exec`, `hc`, or file-write side effects with `if (checking()) return;` (`checking` from `"herdr"`).
- **Never store `cx` across async boundaries:** Always pass and use the `cx` argument provided to each callback (`on_click((_e, cx) => ...)`, `cx.spawn(async (cx) => ...)`, `cx.timer.every(ms, (cx) => ...)`).
- **Terminal link handlers (`link_handlers` / `link.js`):** Declare `"link_handlers": [{ "kind": "file", "pattern": "(?i)\\.(rs|md|json)$" }]` in `mod.json` (Rust regex over the decoded `file:` path) and list the mod in the layout root's `"link_handlers": ["<mod>"]`. Export `async function handleLink({ link, source })` from `link.js`; return `"handled"` or `"pass"` within 30 s. `link.raw` keeps the original text (parse `#L10-L20` / `#L5-12` ranges from it), `link.path` is a local path (a Linux path for verified WSL guest files) for verified local files and `file:` URIs with an empty or `localhost` host, and `null` for remote terminals, unresolved paths, and `file:` URIs with other hosts (such as `file://wsl.localhost/<distro>/...` and `file://wsl$/<distro>/...`), `link.line`/`link.column` come from a plain path's `:line:column` suffix, and `source` names the clicked terminal, machine, cwd, pane, tab and space. Derive the target path from `link.raw` (and `source.cwd` for relative plain paths) when `link.path` is `null`, wrap `readTextFile(path, { on: source.machine })` in `try/catch`, key open tabs and jumps by `[machine, path]`, open the view with `run("tab.new", { space: source.space, mod, props })`, and keep cross-click state in `shared(...)`. A handler starts without a view and has no `cx`. `herdr-app check` validates the rules and the `handleLink` export. Reference: `mods/file-viewer/`.
- **Runtime constraints:**
  - No HTML, CSS, DOM, Node `setTimeout`/`setInterval` (use `cx.timer`), or top-level `await`.
  - Do not poll `spaces()`, `agents()`, `panes()`, `terminals()`, `focused()`, `theme()`, or `shared()`; Herdr automatically re-renders mods when live data changes.
  - Use native animations (`.frames()`, `.spin()`, `.loop()`, `.transition()`) instead of fast `cx.notify()` timers.
  - Use `theme()` color tokens (`background`, `surface`, `chrome`, `border`, `foreground`, `muted`, `dim`, `accent`, `working`, `blocked`, `done`, etc.) so UI works in both light and dark themes.

## 3. Windows PowerShell & `LeafLauncher` Conventions

- **PowerShell invocations from JS mods:**
  - Use `exec("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ...])` (use `-STA` when opening native Windows pickers).
  - Strip any leading UTF-8 BOM before JSON parsing: `stdout.replace(/^\uFEFF/, "").trim()`.
- **Sound assets:** Store `.mp3` files under `sounds/` (never `mods/`) and write `appHome()`-relative paths (`sounds\library\...`) into `settings.json` using optimistic concurrency (`writeTextFile(path, next, previous)`).
- **`hc.exe` PATH invariant:** Never copy `hc.exe` to `C:\Windows\System32`; it shadows `AppData\Local\Programs\herdr-core\hc.exe` and breaks `herdr-app` self-updates.
- **`LeafLauncher.cs`:** Keep leading-slash normalization in `ToLinuxPath` (`//wsl.localhost/...` -> `wsl.localhost/...`) and generic `wsl.localhost/<distro>/...` / `wsl$/<distro>/...` handling; a drive letter needs `/` after the colon, a bare distro is `/`, `#fragment` stripping and `Uri.UnescapeDataString` run only on `file://` URIs (splitting `#` before unescaping), and arguments passed via `ProcessStartInfo.Arguments` must be JSON-encoded (for `--argv`) and quoted for Windows `CommandLineToArgvW`. After edits, compile with `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /target:winexe` (C# 5 only: no interpolation) into a temp path.

## 4. Verification Checklist

Run before finishing any mod/layout/config change:
1. Syntax-check every modified JS file:
   ```sh
   node --check mods/<name>/main.js
   ```
2. Run Node unit tests (any node; `sound-library`'s PowerShell block runs only on Windows):
   ```sh
   node mods/agy-status/test.cjs
   node mods/file-viewer/test.cjs
   node mods/personal-chrome/test.cjs
   node mods/personal-spaces/test.cjs
   node mods/sound-library/test.cjs  # PowerShell checks need Windows node + powershell.exe; skipped elsewhere
   ```
3. Validate the mod with Herdr (UNC paths work from WSL; `< /dev/null` keeps the `.exe` from holding a hook's TTY). Expect exit 0 and **zero `WARN` lines**:
   ```sh
   /mnt/c/Users/Andrej/AppData/Local/Programs/herdr-app/herdr-app.exe check '\\wsl.localhost\Ubuntu\<repo>\mods\<name>' < /dev/null
   ```
4. After syncing to `C:\Users\Andrej\.config\herdr-app`:
   - Confirm no `*.error` files exist (`layout.error`, `keys.error`, `settings.error`, `programs.error`).
   - Run `herdr-app status` to confirm zero runtime/mod errors.
5. After `tools/leaf-launcher/LeafLauncher.cs` edits, compile into a temp path with `csc.exe /target:winexe` (exit 0).

## 5. Documentation Rule

After completing any feature or fix, concisely update `memory-bank/activeContext.md` and `memory-bank/progress.md` to reflect the current state and verified checks.
