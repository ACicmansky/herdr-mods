# herdr-mods

My personal configuration for [Herdr](https://herdr.dev) on a Windows + WSL desktop: custom
mods, two layouts, themes, alert sounds, keybindings, and a small C# launcher. It is a
config repo that happens to be public — read it for ideas, copy what you like. There is no
installer, and `settings.json` / `keys.json` are mine.

## What's here

| Path | What it does |
|---|---|
| `mods/agy-status/` | Status bar: machine, branch, agent counts, a WORKER pill for the focused pane, Antigravity quota. |
| `mods/personal-chrome/` | Sidebar brand row and footer: Sound Library shortcut, Windows per-app volume, mute, Add machine. |
| `mods/personal-spaces/` | Space list: colored avatars, worktrees nested under their repo, machine grouping, git branch and ahead/behind. |
| `mods/personal-menu/` | Context menus for panes, tabs and spaces; theme switch. |
| `mods/sound-library/` | The Settings dialog with a managed MP3 alert library (import, preview, assign, delete). |
| `mods/file-viewer/` | Terminal link handler and read-only viewer: `file:///…/a.rs#L161-L200` opens a tab with those lines selected. |
| `layouts/` | `herdr-agy.json` (the one in use) and `personal.json`; both declare `"link_handlers": ["file-viewer"]`. |
| `themes/` | `atom-one-dark.json` (terminal colors) and `win98.json`. |
| `sounds/` | Alert MP3s, referenced from `settings.json` by app-relative path. |
| `tools/leaf-launcher/` | `LeafLauncher.cs` and `setup-leaf.ps1`: a double-click on `.md` in Explorer opens `leaf` in a Herdr tab (WSL-aware). |
| `setup-ssh.ps1`, `setup-wsl-ssh.ps1`, `Install-OpenSSH.bat` | One-time OpenSSH server setup for the Windows side. |

Herdr replaces its shipped layouts and mods at startup, so everything custom lives in
`mods/<name>/` and is mounted by the layouts above.

## File links, two ways

- **Inside Herdr:** a Ctrl/Cmd-click on a file link goes to `mods/file-viewer/link.js`
  (`handleLink`). It reads the file through the clicked terminal's machine, opens or reuses
  a viewer tab, and jumps to the `#L10-L20` lines. Markdown renders; code shows with line
  numbers and syntax colors.
- **From Explorer:** the `.md` association runs `LeafLauncher.exe`, which asks `herdr-app status`
  whether WSL is active, converts the path, and runs `herdr-app do tab.new --argv ["leaf", …]`.
  It strips a `#fragment` first; `leaf` has no line argument.

## Checking a change

```sh
node --check mods/<name>/main.js                       # every .js you touched
node mods/<name>/test.cjs                              # file-viewer, personal-chrome, personal-spaces, agy-status, sound-library
```

`mods/sound-library/test.cjs` runs its PowerShell block only on Windows (`process.platform === "win32"`).

From WSL, against a checkout Herdr can read (exit 0 and no `WARN` lines):

```sh
/mnt/c/Users/<you>/AppData/Local/Programs/herdr-app/herdr-app.exe check '\\wsl.localhost\<distro>\<checkout>\mods\<name>' < /dev/null
```

The launcher, on Windows:

```powershell
C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /target:winexe /out:LeafLauncher.exe tools\leaf-launcher\LeafLauncher.cs
.\LeafLauncher.exe --selftest   # prints the path table, exits 1 on a mismatch
```

`AGENTS.local.md` and `.agents/skills/herdr-mod-dev/SKILL.md` hold the invariants worth
knowing before editing a mod (check APIs against the live `herdr.d.ts` / `gpui-kit.d.ts`,
guard startup side effects with `checking()`, never keep `cx` across an `await`).
