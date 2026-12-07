# Camera Obscura handoff

Use the desktop executable as the CLI. Resolve it from PATH or the current CameraObscura checkout/build; start with its help and confirm the executable supports the commands below. Do not assume a second CLI executable. Use an existing .obscura project when available, and don't overwrite Casey's source edits with a generated timeline.

From PowerShell, with $obs set to the executable and $project set to the local .obscura project:

```powershell
& $obs beat list $project
& $obs beat show $project $obscuraBeatId
& $obs output list $project --beat $obscuraBeatId
& $obs output check $project --beat $obscuraBeatId --output $outputId
& $obs export $project --beat $obscuraBeatId --output $outputId
```

If this build exposes the documented assembly commands, use `clip add PROJECT MEDIA --beat ID --copy --no-place` to add approved source clips; use `beat show` and the current CLI reference to prepare an edit, `beat validate PROJECT BEAT TIMELINE.json` to check it, and `beat apply PROJECT BEAT TIMELINE.json --if-revision HASH` with the revision you read. Recheck after conflicts instead of replacing newer edits. Only record if a capture was requested and the target window is clearly identified. If appropriate, add an output with `output add PROJECT --beat ID --name NAME --format mp4|gif --width N --height N --fps N` after checking help. Do not make extra outputs out of habit; the small pilot needs one MP4 and one GIF. Use `--replace` only for the exact existing output of this beat when updating it.

After each render, check exit status and the exact output ID in the returned `outputs` array. Use its `path` (not the possibly absent path from `output list`), confirm `bytes > 0` and `existing_is_current`, then verify the file exists and matches the requested format, frame size and duration. Check representative frames and audio where required. If an export is blocked or a capture is missing, mark that placement not ready. Never substitute unrelated footage.

Keep a small local JSON manifest beside the .obscura project (for example, `marketing-<project>-<Admin beat ID>.json`). Store project-relative .obscura path, Obscura beat ID, and each Admin placement ID with the Obscura output ID and latest verified export path. Several placements can reference the same output. Refresh resolved export paths after re-export; preserve entries belonging to other placements. In Admin, use the dedicated media-output reference if available, otherwise only store a short output name or ID in the placement asset notes. Do not save absolute machine paths or media files to Admin.
