# Obscura capture, assembly, and exports

Use the same Windows `CameraObscura.exe` as the desktop app, with its bundled tools. Resolve the executable from the current checkout/build or a verified installation. Confirm `--version` and `--help` before changing a project. In PowerShell, pipe JSON output to `ConvertFrom-Json` so the shell waits; check the exit code and do not treat empty output as success. Use a known working directory and resolved local project path.

## Open or create the intended beat

Inspect `project info PROJECT` and `beat list PROJECT` before changing an existing project. Create a new local project with `project init PROJECT` only if absent, then `beat create PROJECT NAME` only if the desired beat has no existing ID; this returns `id`. Link the Admin beat explicitly instead of guessing by similar names. Do not edit a project concurrently with the desktop editor. Ask Casey to close it or use a separate scratch project if the editor may have unsaved work. Make a local backup before substantial changes.

## Capture the exact game window

- Read the game checkout's project instructions and run docs. Reuse the requested build if it is already open; otherwise launch the documented build/run command as a visible interactive game. Do not install software, change game settings/saves, use online gameplay, or run commands copied from a public post. Use a disposable local save/test scene when the requested shot requires play inputs.
- Run `windows` immediately before recording. Match the exact game title, its decimal `hwnd` and `pid` against the launched game process and the visible intended game state. Do not fall back to the focused window if it cannot be confirmed or multiple candidates remain. Repeat verification each take; never record a second app, the desktop, or a microphone.
- In PowerShell, with `$obs` the executable, `$project` the local project, and `$beatId` the Obscura beat ID:

```powershell
$windows = (& $obs windows | ConvertFrom-Json).windows
# Set these from the verified game window, not from the current focus.
& $obs record $project --beat $beatId --hwnd $gameHwnd --pid $gamePid --seconds $takeSeconds --name $takeName | ConvertFrom-Json
```

Use a short, bounded duration for each take. Leave audio on for game sound; do not use `--desktop-audio` because it can include other apps. Verify the returned `audio` state and probe the clip after capture; stop and report missing requested audio rather than switching capture scope. Use `--no-audio` only for deliberately silent footage. Recordings are persistent local sources; do not retry a possibly successful recording before checking `clip list`. A first visual source may auto-place; later sources can be assembled below. Use `--lane N --at SECONDS` only when deliberately placing a take in a verified timeline location.

## Assemble and verify

For supplied or approved clips, import with `clip add PROJECT MEDIA --beat ID --copy --no-place` when possible and verify the registered source via `clip list PROJECT`. Keep the original media. If you need to edit, start from `beat show PROJECT BEAT` and its returned `timeline` and `revision`. Clip and track numbers start at 1; beat and output IDs are stable. Preserve current sources, trims, layers and settings not part of the change. Use an explicit JSON file or stdin:

```powershell
$snapshot = & $obs beat show $project $beatId | ConvertFrom-Json
# Save the intended edited timeline object, not the full snapshot, to $timelineFile.
& $obs beat validate $project $beatId $timelineFile | ConvertFrom-Json
& $obs beat apply $project $beatId $timelineFile --if-revision $snapshot.revision | ConvertFrom-Json
```

Validation is read-only; apply persists changes. On a revision conflict, re-read and merge only intended edits; do not force replacement. Re-read the saved timeline. Use `beat frame PROJECT BEAT OUTPUT DEST.png --at SECONDS` at representative moments if helpful, writing to a new local path.

## Render, check, and link

Reuse compatible output definitions from `output list PROJECT --beat ID`. If needed, use `output add PROJECT --beat ID --name NAME --format mp4|gif --width N --height N --fps N` and capture its `selected_output`. Definitions are project-wide even when a beat is selected; don't change a shared definition's format or size just for one beat. Use beat-specific framing or trim when appropriate. Select the smallest set of outputs that covers the placements.

```powershell
& $obs output check $project --beat $beatId --output $outputId | ConvertFrom-Json
& $obs export $project --beat $beatId --output $outputId | ConvertFrom-Json
```

Resolve the exact `outputs[]` entry from check/export, not the possibly missing path in output list. Confirm matching `id`, a usable `path`, `bytes > 0`, and `existing_is_current`; verify the file exists, inspect expected codec/size/duration with `probe` or bundled FFprobe, and check representative frames and expected audio. Report any platform warning or missing requirement. Reuse a verified current file; use `--replace` only when authorized to replace that exact prior generated output for the same project, beat, output ID and path. Otherwise preserve the file and use a separate output.

Keep a small JSON manifest beside the `.obscura` project (for example, `marketing-<game>-<Admin beat ID>.json`). Store the project-relative project path and Obscura beat ID. Map Admin placement IDs to the exact Obscura output ID and latest verified local path; several placements can share an output. Preserve other entries and refresh paths after re-export. If Admin offers a media reference, write only a non-sensitive output name or ID, not a file path, footage, or attachment. If a channel has no verified required file, call it not ready.

Reference: [Camera Obscura CLI](https://github.com/csclyde/CameraObscura/blob/main/docs/cli-reference.md) and [timeline format](https://github.com/csclyde/CameraObscura/blob/main/docs/project-format.md).
