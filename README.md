<p align="center"><img src="icon.svg" width="88" alt="Topple icon" /></p>

<h1 align="center">Topple</h1>

<p align="center"><b>Lay a domino rally with your thumb, flick the first one, and watch the chain fall.</b><br/>
Touch-first, zero dependencies, built for iPhone Safari first.</p>

<p align="center"><a href="https://ammario711.github.io/topple/"><b>▶ Open Topple</b></a></p>

<p align="center"><img src="docs/preview.png" width="320" alt="Topple on an iPhone-sized screen: ivory dominoes with colored edges toppling along a branching rally on a wooden table" /></p>

---

## Why

Setting up dominoes is half the fun: deciding where the line should bend, leaving just enough space, and finding out whether the whole thing will actually fall. Topple puts that on a small wooden table. Stand up a row with your thumb, watch it go, and put everything back up with one tap.

## What's in v0

- **Lay and aim.** Tap the table to stand a domino, or drag as you place it to choose its direction. Tapping a series of nearby spots automatically aims each new domino toward the next. Drag an existing domino to change its aim. The pale leading edge and the chevrons on the table show which way it will fall.
- **Edit.** Tap a domino to select it, then rotate it, move it, or remove it. Erase mode removes every domino you tap or sweep across; one sweep is one undo step.
- **Set it off.** Flick first starts the ringed domino, which is the earliest one still on the table. In Tip mode, tap or flick any standing domino to start from there.
- **Spacing and branches.** Dotted lines connect dominoes that can reach each other, and a selected domino shows its reach as a shaded fan. A marked gap is too wide for the chain to cross. One domino can knock down several others, so a rally can split into branches.
- **Four starting rallies.** Split the rally, Straight shot, Gentle S, and Mind the gap.
- **Stand up, Undo, and Clear.** Stand up raises every domino without changing the layout. Undo reverses the last edit, including loading a starting rally or clearing the table.
- **Share.** The layout travels in the URL hash. Share the link or copy it; malformed links are rejected.
- **Sound.** Short synthesized wooden clacks, enabled after a user gesture, with a mute toggle in the header.
- **iPhone-first.** Safe-area aware, 44pt controls, no page bounce or pinch-zoom, and ready to add to the Home Screen. In landscape, the controls move to the side and the table turns to fit. Mouse and trackpad work too.
- The layout and mute setting are remembered in `localStorage`. A valid link hash takes priority over the saved layout.

On a keyboard, Ctrl/Cmd+Z undoes an edit. With a domino selected, the left and right arrow keys rotate it, up and down nudge it, and Delete or Backspace removes it. Escape deselects it.

## Run it locally

No build step and no dependencies. It's plain ES modules, Canvas 2D, and Web Audio.

```bash
git clone https://github.com/Ammario711/topple.git
cd topple
python3 -m http.server 8080    # or: npm start
# open http://localhost:8080 (on your phone: http://<your-computer-ip>:8080)
```

Run the unit tests (Node 18+):

```bash
npm test    # node --test
```

## How it works

| File | What it does |
| --- | --- |
| `src/rally.js` | Pure model: placement, aiming, chain reactions, four presets, undo history, and share-link encoding. No DOM, unit tested. |
| `src/app.js` | Draws the wooden table and dominoes. Handles pointer input, animation, Web Audio, controls, sharing, and persistence. |
| `test/rally.test.js` | `node --test` suite for placement, aiming, propagation, gaps, branches, presets, undo, and share links. |
| `tools/cdp.mjs` | Small helper that drives headless Chrome over the DevTools protocol, used to script touch input and take the preview screenshot. Not loaded by the app. |

**Chain reactions.** A falling domino knocks every standing domino within 46 units of it, inside a 104-degree cone centered on its aim. Each struck domino falls in its own aimed direction after a short delay that depends on the distance. Each domino falls only once, so loops end. The table holds up to 120 dominoes. This is a set of geometric rules, not a rigid-body simulation.

**Share links.** Each domino takes four bytes: its position, one of 256 directions, and whether it is automatically aimed. The bytes are encoded as base64url after a `1.` version prefix. The decoder rejects invalid lengths, out-of-bounds positions, overlapping dominoes, and malformed data.

**Drawing.** The wood grain is drawn once per resize and cached. Each domino is a small box projected onto the table, with ivory pip faces and colored edges. As it falls, it pivots around its leading bottom edge and lays flat. In landscape, the whole table rotates a quarter turn.

## Ideas for next versions

- Draw an entire curved rally in a single stroke
- Special pieces, such as slow dominoes or splitters
- A replay scrubber and slow-motion control
- Export a rally as a short video

## License

[MIT](LICENSE) © 2027 Ammar Arshad
