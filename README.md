# G-code Viewer

A clean browser-based G-code viewer for CNC toolpaths.

## Features

- 3D orbit/pan/zoom view
- Drag-and-drop G-code loading
- Layer-by-layer stepping
- Line-by-line stepping within each layer
- Travel move toggle
- Future path ghosting
- Bounds and move statistics
- Static site, suitable for GitHub Pages

## Supported input

Tested with common GRBL-style motion commands:
- `G0`, `G1`
- `G90`, `G91`
- `X`, `Y`, `Z`, `F`
- comments in `(...)` and `; ...`

## Run locally

Open `index.html` in a browser, or serve the folder with any static file server.

## Publish

Push to GitHub and enable Pages from the repository root / main branch.
