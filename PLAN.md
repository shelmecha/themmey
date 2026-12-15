# Themmey next steps

No pending setup is required for the local Codex installation. Track new work in Linear.

When palettes change, run `node --test scripts/install-codex-themes.test.mjs` and follow the [Codex CLI instructions](README.md#codex-cli) to refresh the exported files.

For future picker changes, repeat the Auto and Plan mode checks in an isolated Herdr profile. Include failed reads, interrupted OS previews, regular-theme smoothing and the saved colored pane header.

For future pane header changes, run `herdr-app check` on both `mods/themmey-pane` and `mods/themmey-pane-colors` (the popup derives every chip set in Herdr's script engine, so slow chip math shows up there as an interrupted check), and look at a colored, an uncolored and an unfocused header in a `herdr-app shot`.
