# Nest
Upload your floor plan and find the best spot for your Wi-Fi router.

## Problem Statement
I wanted to get a new Wi-Fi connection in my new apartment. But since the rooms are quite spaced apart, it was difficult to figure out where the router should be placed to get good/average signal in all rooms. I looked for apps/websites that could help, but couldn't find any that were free (I'm broke). So I decided to build one myself.

## How it works
1. **Floor plan.** Upload, drop or paste (⌘/Ctrl + V) a picture of your floor plan. Nest traces the walls automatically, right in your browser. Nothing is uploaded anywhere. Not happy with the result? Use the *Line darkness* and *Detail* sliders to re-run detection, and pick a wall type for thick (usually exterior) and thin (interior) walls. No plan handy? Try the sample apartment or draw from scratch.
2. **Walls.** Fix anything detection got wrong. **Draw** (D) adds walls with snapping to corners and straight angles (hold Shift to draw freely), **Select** (V) lets you change a wall's type or delete it, and **Erase** (E) removes walls with a click or a drag. Undo/redo with ⌘Z / ⇧⌘Z.
3. **Wi-Fi coverage.** Drag the router and watch the heatmap update live, hover anywhere to read the signal, or hit **Find best router spot**. Add extenders manually or let Nest suggest where one helps most. Switch between 2.4 GHz and 5 GHz.

There are five wall types, kept simple on purpose:

| Wall type | Covers | Loss (2.4 / 5 GHz) |
|---|---|---|
| Brick wall | Brick or block with plaster, the usual wall in most homes | 9 / 13 dB |
| Drywall | Stud wall with plasterboard on both sides | 3 / 4 dB |
| Wood | Wooden wall, panelling or a solid door | 4 / 6 dB |
| Glass | Window or glass door | 3 / 6 dB |
| Metal | Metal door, lift shaft, large appliance or cabinet | 25 / 30 dB |

Thin walls default to Drywall in the US and Canada and to Brick wall elsewhere. For a thick concrete wall or column, Metal is the closest match.

Set the scale by marking two points on the plan (say, the two walls of a room you've measured) and typing the distance in meters, feet, inches, or feet + inches. Everything is saved in your browser.

## Under the hood

Nest is a fully client-side web app: no backend, no AI model, no API keys. The image you upload never leaves your browser, and the app costs nothing to host beyond a static deploy. Your plan, devices and settings are saved in `localStorage`.

At a high level it does four things:

```
floor-plan image ─► wall detection ─► walls (line segments + wall type)
                                            │
                     scale (A → B) ─────────┤
                                            ▼
                     signal model ─► heatmap + coverage stats ─► optimizer (best spot)
```

### 1. Turning a picture into walls (computer vision, `lib/wallDetection.ts`)
Classical image processing in plain TypeScript instead of a machine-learning model. It's instant (about 30 ms for a 1000 px image), works offline, needs no model download, and gives the same answer every time.

1. **Clean up.** Downscale to at most 1000 px, convert to grayscale, and pick the black/white cut-off automatically with Otsu's method. The *Line darkness* slider nudges this cut-off.
2. **Tell walls from clutter by thickness.** For each dark pixel, measure how thick the stroke is there (the shorter of its horizontal and vertical ink runs). Walls are drawn thick; text, furniture, dimension lines and door swings are thin, so they get filtered out. The *Detail* slider sets how thin a line can be and still count.
3. **Find straight walls.** Scan rows for long dark runs and group neighbouring rows into a "band". Each band gives one horizontal wall: its centre line, length and thickness. Columns are scanned the same way for vertical walls.
4. **Tidy up.** Merge the two outlines of CAD-style double-line walls into one, join pieces that sit on the same line, and snap wall ends onto the wall they touch so corners close.
5. **Find slanted walls.** Erase everything found so far, then fit straight lines at any angle to the ink that's left with RANSAC (try random pairs of points, keep the line most points agree with), refined with least squares. Lines are split where there's a gap (doorways) and their ends are joined to neighbouring walls at the exact intersection. That way a diagonal wall comes out as one wall, not a staircase of short pieces.
6. **Exterior vs interior.** Split wall thicknesses into two groups (Otsu again, weighted by length). Thick walls get the "outer" wall type, thin ones the "inner" type.

The output is a list of line segments that you can then edit by hand (draw, select, erase, undo/redo).

### 2. Setting the scale
An image has no units, so you mark two points A and B and type the real distance between them (m, ft, in or ft + in). That gives *meters per pixel*, which every distance in the signal model uses. While you mark points they snap to walls, corners and straight angles, so "wall to wall" measurements are easy to get exactly.

### 3. Predicting the signal (`lib/signal.ts`)
The standard indoor *multi-wall model* used by Wi-Fi planning tools:

```
signal (dBm) = signal at 1 m − 10 · n · log10(distance in m) − (sum of losses of every wall crossed)
```

- **Distance loss:** reference values and the exponent `n` are per band (2.4 GHz: −30 dBm at 1 m, n = 2.4; 5 GHz: −36 dBm, n = 2.6).
- **Wall loss:** draw a straight line from the router to the point and add up the loss of every wall it crosses (a line-segment intersection test, with a quick bounding-box check first). Losses per wall type and band are in the table above. They're whole-wall values (e.g. brick including its plaster) cross-checked against ITU-R P.2040 material data, NIST IR 6055 measurements and Wi-Fi planning guides.
- **Extenders:** an extender can only repeat what it receives. Nest computes the signal reaching the extender from the router and lowers the extender's output when that link is weak; below about −82 dBm it's treated as offline.
- **Several devices:** each point takes the strongest signal of the router and any extenders.

### 4. Finding the inside of the home
Stats and the optimizer should only count rooms, not the blank margin around the plan. The walls are drawn onto a coarse grid and thickened so doorways close up, then a flood fill from the edge of the canvas marks everything it can reach as "outside". The rest is inside. The thickening is undone with a round brush, so slanted walls get a clean edge too.

### 5. Heatmap and coverage
The plan is covered by a grid of about 13,500 cells. The signal is computed at the centre of every cell inside the home, painted into a tiny canvas with one pixel per cell, and scaled up smoothly over the plan. Each cell is bucketed as Strong (≥ −60 dBm), Fair (≥ −70), Weak (≥ −80) or Dead zone, and the coverage card shows what share of the home falls in each.

### 6. Finding the best spot (optimizer)
1. **Score a candidate spot:** place the device there and compute the signal at ~900 sample points spread across the home. Each sample is capped at −55 dBm (more signal than that doesn't help anyone) and dead zones get an extra penalty. So the score rewards *even* coverage across every room, not a very strong spot right next to the router.
2. **Coarse search:** score ~300 evenly spaced spots inside the home.
3. **Refine:** search a finer grid around the best three and keep the winner.

The same search places a new extender (with the router fixed). It yields to the browser between batches so the page stays responsive and shows progress, and finishes in under 100 ms on a typical plan.

### Tech stack
Next.js 16 and React 19 with TypeScript, react-konva (Konva) for the interactive canvas, Tailwind CSS v4 with shadcn/Radix UI components, and ESLint. No server-side code, database or third-party APIs.

### Limits
It's a planning tool, not a measurement. It uses straight-line paths only, so reflections, signal bending round corners, furniture, interference from neighbours and your specific router's power and antennas aren't modelled. Treat the numbers as a way to compare placements, not as exact readings.

## Development
```bash
npm install
npm run dev        # http://localhost:3000
npm run lint
npm run typecheck
npm run build
```
