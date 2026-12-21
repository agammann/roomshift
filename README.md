# Roomshift

Move the sample room’s armchair 30 cm left. The gap to the right wall grows **from 70 cm to 100 cm**. The side table stays 22 cm away. [See the measurements before and after Undo](tests/production.spec.ts#L151-L178).

Roomshift is a browser and WebXR planner for one rectangular room and the furniture you already own. Enter measurements, try an arrangement in a tabletop model, inspect it at life size, compare two layouts, and export a measured 2D plan.

[Open Roomshift](https://roomshift-vr.alx21.chatgpt.site/) · [Watch the simulator demonstration](https://www.youtube.com/watch?v=e3_5WSzcj50)

All room and item measurements come from the user. Photos change the appearance of wall art; they do not establish dimensions.

## Run locally

Use Node.js 24.19.0 and pnpm 11.25.0, the version pinned in `package.json`. Clone this repository and run these commands in its root:

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

Open **http://127.0.0.1:5173/** in a desktop browser with WebGL 2 for the 3D view. The server binds to loopback, and port 5173 must be free. Use the same host and port when returning to saved work. Browsers store data separately for `localhost` and `127.0.0.1`.

```powershell
pnpm test
pnpm typecheck
pnpm build
pnpm preview
```

`pnpm test` runs the domain tests and prints the current totals. `pnpm build` checks TypeScript and writes the production site to `dist/`. `pnpm preview` serves that build at **http://127.0.0.1:4173/**; the development hand emulator is intentionally absent from production builds.

`pnpm check:three` uses Vite's package and alias resolver to check that the app and IWSDK resolve the same Three runtime and that TypeScript's resolved declarations use its release line. Roomshift intentionally overrides IWSDK 1.1.0's declared `super-three` 0.185.0 with the locally maintained 0.187.0 fork in `vendor/`. The check allows only that exact SDK declaration and verifies the installed SDK renderer patch, the fork archive, and every installed fork file. Other SDK and runtime changes require review. Custom Vite plugin resolution and physical headset compatibility require separate verification. Run `pnpm test:three-fork` for guard regression tests and see [the fork's provenance and rebuild instructions](vendor/README.md).

`pnpm test:emulator` starts the local development server and checks immersive session entry and exit, an emulated hand interaction, and a dynamic art update using the Quest 3 emulator. It also tests context restoration and two-view rendering using Chromium's `OVR_multiview2` with a **test-only** adapter for the extension name. These checks do not reproduce the headset's `OCULUS_multiview` implementation and do not replace testing on a physical device.

## Plan a room

1. Enter the room's width, depth, and height in meters. Both layouts use these same room dimensions.
2. Add a sofa, armchair, table, bookshelf, or wall art, up to 12 items in each layout. Enter each item's dimensions in centimeters.
3. Drag furniture in the tabletop browser view. Drag empty space to orbit, scroll to zoom, and use the inspector for exact position and rotation.
4. Select **Life-size** to inspect the arrangement from inside the room. In a headset, this uses a one-to-one meter scale.
5. Enable gaps and overlaps to inspect the selected item. Switch between Layout A and B, or compare them with the other arrangement drawn as a ghost.
6. Export the current layout as a dimensioned SVG plan. Open the SVG in a browser to print it or save a PDF.

The sample room is 5.4 × 4.2 × 2.7 meters with six dimensioned items and two distinct, valid arrangements. Layout names are editable. Copying A to B, or B to A, copies the arrangement while preserving the destination's name. Undo can restore the previous destination.

Undo and redo work for geometry edits, additions, removals, room changes, and copying layouts. Continuous furniture drags create one undo step. Selection and switching the active layout do not create geometry undo steps. Keyboard shortcuts outside text fields are Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl/Cmd+Y, and Delete/Backspace for the selected item.

## Simulated hands and WebXR

Development uses Meta's Immersive Web SDK 1.1.0 and its Vite development plugin with IWER configured as a Meta Quest 3. Emulator injection is enabled on localhost during development. The app selects simulated hands and exposes **Enter VR** once the runtime reports immersive VR support.

Open the development URL, choose the app's **Enter VR** button, and use the visible simulator controls to move the simulated head and hands. Pinch to grab a belonging in tabletop view. In life-size view, point at a belonging and pinch to move it at a distance. Point and pinch, or touch, the in-room panel to activate controls.

The panel has Plan, Item, Room, and Add pages. It includes view and layout switching, comparison, undo/redo, save/load, copy, export, selection, removal, rotation, and a numeric keypad for exact room and item dimensions and positions. Measurements on the immersive keypad are in centimeters. Art elevation sets the height of the frame's bottom above the floor.

The optional art-photo picker uses the browser interface. Adding a photo is not required for the room-planning flow.

For a physical Quest, host `dist/` over HTTPS and open it in Quest Browser. A headset cannot use the desktop machine's loopback URL. The immersive session requires hand tracking; a browser that cannot provide it can still use the desktop editor. Production deployments need a secure context and any applicable hosting permission policy for WebXR.

Simulator testing exercises interaction and state changes. It does not establish real-headset comfort, hand-tracking reliability, frame rate, thermal behavior, or network performance.

## Measurements and saved work

- The model uses meters internally. X and Z are item-center coordinates measured from the room center; Y is the item's bottom elevation. Positive rotation follows Three.js rotation around Y.
- Collision checks use rotated rectangular footprints and vertical intervals. Touching surfaces are allowed. Art above furniture does not collide with that furniture if their height intervals are separate.
- Wall gaps are signed edge-to-wall distances. A negative gap means the item's measured footprint extends outside the room. The nearest-item reading is the shortest horizontal distance between the two rotated footprints.
- These measurements describe the entered enclosing dimensions. Detailed furniture curves, open shelf space, skirting, door swings, walking routes, and installation tolerances are not modeled.
- Room width and depth accept 2–20 meters, and room height accepts 1.8–5 meters. Item width/depth accept 2–1000 centimeters, and item height accepts 2–500 centimeters.
- Layouts and art photos are saved to this browser origin's `localStorage` under `roomshift.v1`. The editor loads valid work on startup and autosaves layout changes. Saving requires Web Locks (HTTPS or loopback in supported browsers).
- Each save checks for changes from other tabs. On conflict, this tab keeps its edits in memory. Export any plans you need before choosing **Load saved version**, which discards local edits and undo history. There is no automatic merge.
- Art uploads accept JPG, PNG, or WebP up to 5 MB, decode locally, and are resized to at most 1000 pixels on the longest side. Stored image data is also bounded and checked for a supported raster type.
- Unreadable or newer-version saved data is never replaced by autosave or Retry save. Editing and SVG export still work in memory, but are not an editable backup of that unreadable data. Preserve the original `roomshift.v1` entry before explicitly clearing site storage to start again.
- Clearing browser data removes saved arrangements. Exported SVGs are readable plans, not editable project backups, and they do not embed art photos.

## Implementation

The app is a React 19 and Vite 7 static frontend. `src/model.ts` owns the framework-independent state, validation, collision geometry, history, persistence, and SVG export. `src/model.test.ts` tests those contracts. `src/objects.ts` builds dimensioned furniture, and `src/scene.ts` shares one IWSDK scene and store between browser and immersive modes. `src/spatial-ui.ts` implements hand ray and fingertip controls. `src/App.tsx` provides the browser editor.

There is no application server, paid model API, or automatic reconstruction dependency. The production entry loads the larger IWSDK scene separately. Run `pnpm manifest` after building to inspect the current transfer assets. Headset and production-network performance still need testing.

## Scope and validation

Version 0.1 focuses on one rectangular room, up to 12 dimensioned belongings, two layouts, manual measurements, hand interactions, and a measured SVG plan. Automatic room reconstruction, measurement from photos, multiple rooms, doors and windows, cloud collaboration, and physical room alignment are outside this version.

Run `pnpm test` for the current domain-test result. Desktop and mobile browser flows and IWER simulated-hand interactions have been exercised. Physical Quest comfort, tracking, and performance remain untested. The demo records actual simulator interactions.

Roomshift is submitted to the [Meta VR Start Developer Competition 2026](https://devpost.com/software/roomshift), Productivity track, New Experience division.

## License

MIT; see [LICENSE](LICENSE). Third-party dependencies retain their own licenses.

Developed by [agammann](https://github.com/agammann).

## Routine CI and platform evidence

`Verify production` installs the frozen lockfile and checks the Three runtime, fork integrity, model tests, TypeScript, and the production build. Sandboxed Chromium tests use a production archive extracted outside the source checkout. They cover edit and reload, undo and redo, repeated dialog dismissal, invalid input, art import, SVG export, unreadable data preservation, and storage-quota recovery. Install Chromium with `pnpm exec playwright install chromium`, then run `pnpm test:browser` after building.

CI separately runs `pnpm test:emulator` against the development server for IWER simulated-hand interactions and renderer checks. Physical Quest testing remains outstanding. `pnpm manifest` records production asset sizes and SHA-256 hashes in `reports/asset-manifest.json`. Measuring load time, frame time, thermal behavior, and tracking requires a physical headset on a secure test origin.
