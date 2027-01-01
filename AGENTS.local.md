# herdr-mods (`AGENTS.local.md`)

Windows/WSL configuration, custom layouts, themes, GPUI mods, sounds, and launch helpers for Herdr (`C:\Users\Andrej\.config\herdr-app`).

## Canonical Project Context
- Read `memory-bank/` for full project context before making structural changes:
  - `memory-bank/projectbrief.md`, `memory-bank/productContext.md`
  - `memory-bank/systemPatterns.md`, `memory-bank/techContext.md`
  - `memory-bank/activeContext.md`, `memory-bank/progress.md`
- Project skill: `.agents/skills/herdr-mod-dev/SKILL.md`.

## Architecture & Sync Notes
- **Shipped vs. custom assets:** Shipped layouts (`main`, `terminals`, `win98`) and shipped mods (`spaces`, `agents`, `tabs`, `pane`, `files`, `changes`, `menu`, `toast`, etc.) are overwritten by `herdr-app.exe` on startup (edits are moved to `<name>-edited`). Always clone first (`herdr-app do layout.clone` / `herdr-app do mod.clone`) or keep custom UI in user-owned mods (`mods/agy-status/`, `mods/personal-chrome/`, `mods/personal-spaces/`, `mods/personal-menu/`, `mods/file-viewer/`, `mods/sound-library/`).
- **Why `AGENTS.local.md` (and `AGENTS.md` in `.gitignore`):** On startup, `herdr-app.exe` overwrites `C:\Users\Andrej\.config\herdr-app\AGENTS.md` with its built-in manual and leaves `AGENTS.local.md` untouched while instructing agents to read it. Keep `AGENTS.md` ignored in `.gitignore` and store lasting project notes here.

## Verified Invariants
- **`gpui-base` `SliderState` initialization:** Initialize `SliderState.new(...)` unconditionally inside `init()` before `props()` or `window()` may be populated on cold app restarts, and pair with deferred `cx.timer.after` sync timers (see `mods/personal-chrome/main.js`).
- **Async `cx` safety:** Never store `cx` across async boundaries; always use the `cx` passed to each callback (`cx.spawn`, `cx.timer.*`, event handlers). Guard startup `exec`/`hc`/write side effects with `checking()` from `"herdr"`.
- **Windows `System32\hc.exe` shadowing trap:** Never place `hc.exe` in `C:\Windows\System32`. It shadows `C:\Users\Andrej\AppData\Local\Programs\herdr-core\hc.exe` on `PATH` and breaks `herdr-app` self-updates with `Access is denied (os error 5)`. `setup-ssh.ps1` removes stale `System32\hc.exe` and adds `herdr-core` to Machine `PATH`.
- **`LeafLauncher.cs` URI normalization:** `ToLinuxPath` must strip all leading slashes (`//wsl.localhost/...` -> `wsl.localhost/...`) and match `wsl.localhost/<distro>/...` and `wsl$/<distro>/...` generically so `file://wsl.localhost/<distro>/...` links open `leaf` in a WSL Herdr tab cleanly. A drive letter counts only when `/` follows the colon (`a:b.md` is a name), a bare `file://wsl.localhost/<distro>` is `/`, and `#fragment` stripping plus `Uri.UnescapeDataString` run only on `file://` URIs (splitting `#` before unescaping so `%23` stays a literal `#` while Explorer paths like `C# guide.md` stay intact). Arguments passed via `ProcessStartInfo.Arguments` must be JSON-encoded (for `--argv`) and quoted for Windows `CommandLineToArgvW`.
- **PowerShell helpers:** Invoke `powershell.exe` with `-NoProfile -ExecutionPolicy Bypass -File ...` (add `-STA` when using Windows file dialogs) and strip any leading UTF-8 BOM (`stdout.replace(/^\uFEFF/, "").trim()`) before `JSON.parse(...)`.
- **Relative sound library paths:** Store alert paths in `settings.json` relative to `appHome()` (e.g., `sounds\library\...`) and keep `.mp3` assets under `sounds/` rather than `mods/` so audio changes never trigger mod hot-reload and configs stay portable across machines.
- **Terminal link handlers (`link_handlers` / `link.js`):** A mod declares `"link_handlers": [{ "kind": "file", "pattern": "(?i)\\.(rs|md|...)$" }]` in `mod.json` (Rust regex over the decoded `file:` path) and the layout root lists it in `"link_handlers": ["<mod>"]`. `link.js` exports `handleLink({ link, source })` (may be async; 30 s budget) and returns `"handled"` or `"pass"`. `link.raw` keeps the original text, `link.path` is a local path (a Linux path for verified WSL guest files) for verified local files and `file:` URIs with an empty or `localhost` host, and `null` for remote terminals, unresolved paths, and `file:` URIs with other hosts (such as `file://wsl.localhost/<distro>/...` and `file://wsl$/<distro>/...`), `link.line`/`link.column` come from a plain path's `:line:column` suffix, and `#L10-L20` / `#L5-12` ranges must be parsed from `raw`. Derive the target path from `link.raw` (and `source.cwd` for relative plain paths) when `link.path` is `null`, wrap `readTextFile(path, { on: source.machine })` in `try/catch`, key open tabs and jumps by `[machine, path]`, and open the view with `run("tab.new", { space: source.space, mod, props })` (a handler starts without a view and has no `cx`). `herdr-app check` validates the rules and the `handleLink` export. See `mods/file-viewer/`.

## Local Validation Before Syncing to `C:\Users\Andrej\.config\herdr-app`
1. Syntax-check modified JS: `node --check mods/<name>/main.js` (and helper modules such as `link.js`).
2. Run mod unit tests on any node: `node mods/agy-status/test.cjs`, `node mods/file-viewer/test.cjs`, `node mods/personal-chrome/test.cjs`, `node mods/personal-spaces/test.cjs`, and `node mods/sound-library/test.cjs` (its pure-JS checks run on WSL/Linux too; only its PowerShell block needs Windows `node` plus `powershell.exe` and is skipped elsewhere).
3. Validate mods in Herdr (from WSL, single-quoted UNC paths work; always redirect stdin so the Windows `.exe` cannot hang a hook on a TTY):
   `/mnt/c/Users/Andrej/AppData/Local/Programs/herdr-app/herdr-app.exe check '\\wsl.localhost\Ubuntu\<worktree>\mods\<name>' < /dev/null`
   Expect exit 0 and **zero `WARN` lines**: a warning about stranded tasks or `hc` running for real means a startup side effect is missing its `checking()` guard.
4. After `LeafLauncher.cs` edits, compile with `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /target:winexe` into a temp path (exit 0).
5. After syncing to `C:\Users\Andrej\.config\herdr-app`, verify no `*.error` files (`layout.error`, `keys.error`, `settings.error`, `programs.error`) appear and `herdr-app status` reports no mod errors.
