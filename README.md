# Kostis's Particle Effects

[![Latest release](https://img.shields.io/github/v/release/kostis-vtt/kostis-particle-effects?label=release)](https://github.com/kostis-vtt/kostis-particle-effects/releases/latest) ![Foundry v14](https://img.shields.io/badge/Foundry-v14-orange) [![Downloads](https://img.shields.io/github/downloads/kostis-vtt/kostis-particle-effects/total)](https://github.com/kostis-vtt/kostis-particle-effects/releases) [![Support on Ko-fi](https://img.shields.io/badge/Ko--fi-support-ff5e5b?logo=ko-fi&logoColor=white)](https://ko-fi.com/xgpro)

Part of **Kostis's Flying Paths**. Requires the *Kostis's Flying Paths* hub module; works best with *Kostis's Actual Animator*.

**In-game guide**: everything below, and more, is in the searchable guide of *Kostis's Flying Paths* (the ? Guide button
in its scene controls, the ? in each tool's guide, or *Open the guide* in the window's Help panel), in the chapter
*Kostis's Particle Effects*.

Every look is painted by math on the GPU (noise, gradients, light), with no image files to find or license. There are four building blocks:

## Installation

In Foundry, go to *Add-on Modules → Install Module*, paste this manifest URL and press *Install*:

`https://github.com/kostis-vtt/kostis-particle-effects/releases/latest/download/module.json`

Foundry offers to install *Kostis's Flying Paths* along with it (it is required). *[Kostis's Actual Animator](https://github.com/kostis-vtt/kostis-actual-animator)* is recommended: effects fly along its templates, and an effect wall can follow a token along its path.

## Particles

Orbs, sparks, motes, flames and wisps, crystals, rune circles, portals, shields and auras: 48 built-in looks, all editable.

- A particle placed on the map is a **real token**: it can be targeted, damaged, moved by the animator, and copied by the animator's kaleidoscope (the copies are real tokens too).
- Its look is **alive**: orbs swirl, flames flicker, runes turn, portals spin. The token stores a still image (baked once into your world folder) and shows the animated version while this module is active.
- Orbs and flames can **light the map** in their own colour.
- Neighbouring particles get different variants, so a crowd never pulses in sync.
- Particles are drawn **behind other tokens** (above tiles and drawings), so a creature standing in a rune circle stands
  on it. Set one to *In front of tokens* if you want it over them.
- **Seen whenever any part of it is in view**: a big force field whose middle stands behind a wall still shows where
  you can see it. Set it to *Always, even through walls and fog* and players see all of it wherever they are (a dome
  over a town, a beacon).
- **Collision**: draw lines on a particle that nothing passes through, only where you want them: the front of a
  shield, an arch across a doorway, a ring all round. Each line stops movement, sight and light, or both, and becomes
  real Foundry walls that move, turn and grow with the particle and go when it goes (the GM's client keeps them in
  step; the particle itself moves through them). A ring stops sight and light like terrain walls: players see into
  it, and the particle's own light gets out, but nobody sees through it. An open line blocks them outright. A hidden
  particle stops nothing. See *Collision* below.
- Particles never take up space: creatures move into and through them freely (in dnd5e too, whose rules would
  otherwise treat them as creatures in the way).

Drawing order and who sees it are in the **Seen** tab of the studio and the manager; collision in their **Collision** tab.

### Collision: what nothing passes through

In the manager's or the studio's **Collision** tab (a big preview to draw on), or on the map with the **Collision**
tool of the Kostis's Flying Paths controls:

- **Draw a line**: click points; click the first point to close it into a ring, double-click or right-click to finish.
- **Round its body** / **Along its outline**: a ring to start from. Right-click it between two points to cut it there:
  a ring opens into an arc, and cutting again takes more away. What's left is what stops things.
- Drag a point or a whole line; double-click a line to add a point; right-click a point to remove it.
- Each line has its own setting: it stops **movement**, **sight and light**, or **both**.
- In the manager, the lines show on the map while the tab is open; every change is one Ctrl+Z step.

### Molding: any shape, by hand

Any particle can be molded into another outline, of any shape: a square or hexagonal rune circle, a heart-shaped orb,
a shield shaped like a real shield, a force field cut in half, an arch (a ring cut in half), a crescent. Its rings,
glyphs, glow and star all follow the new outline's edges.

- In the studio or the manager (**Outline**): **Shape by hand** shows the outline's points over the preview. Drag a point
  to move it, drag an edge to pull out a new corner, drag inside to move the whole outline. Double-click a point to make
  it sharp or round, double-click an edge to add a point, right-click a point to remove it.
- **Draw it**: draw the outline in one stroke; it becomes a few points, sharp where your line turned hard.
- **Start from a shape**: square, rectangle, diamond, triangle, hexagon, octagon, star, heart, drop, shield, arch
  (doorway), half circle, arch band, crescent, oval, random blob. **Corners** and **Curves** make every point sharp or
  round, **Mirror** copies the left half onto the right, **Centre** moves the shape to the middle and fits it to the
  square, **Circle** goes back to the plain look.
- On the map, the **Mold** tool (hand icon in the Kostis's Flying Paths controls) does the same right where the
  particle stands: click a particle, then drag its points. Every change is one Ctrl+Z step.
- **The centre**: the cross is the token's centre (where it is, what it turns round, where the animator moves it from).
  Drag it anywhere with the Mold tool and the shape stays where it is; double-click it, or press **Centre on its shape**
  in the manager, to put it in the middle of the shape and fit the token round it.

## Emitters

Streams of tiny particles: spark trails, rising embers, magic dust, fireflies, frost mist, smoke, bubbles, and one-shot bursts (impacts, explosions). They run on Foundry's own particle engine.

- **Attach** an emitter to tokens and it follows them everywhere, including along animator paths, so an orb flying a homing path leaves a spark trail.
- **Place** fixed emitters on the map (a smoking chimney, fireflies over a pond). Right-click one with the emitter tool to remove it.
- *Inherit* emitters take the colours of the token they are attached to.
- Emitters pause while their token is hidden, so they never give away an invisible creature.

## Effects

One-click casts that spawn particles, fly them with an animator template, trail sparks behind them, burst on impact and clean up after themselves: magic missile, fireball, meteor, orbiting orbs, wisp guard, blade storm, orb strike, spirit hammer, chain lightning, ice volley, radiant nova, open a portal, summoning circle.

Select the caster, target who it hits (with the Cast tool: right-click tokens to target them; or T over them), then press **Cast**. An effect can last until its animation ends, for a number of seconds, or until removed. Orbit effects circle the caster.

## Effect walls

Animated effects on Foundry's own walls: a wall of fire, a sealed room ringed with glowing golden chains, a lightning
fence, a wall of ice, a thorn hedge, a rune ward, a pulsing arcane barrier, a wall of shadow, a river, a laser, a holy
seal. Ten styles and 22 ready-made effects, all editable (colours, width, pattern size, speed, intensity, glow,
opacity, pulse, layers).

- **On any walls**: ordinary walls, doors, secret doors, windows, invisible or ethereal walls. The walls still do what
  walls do (what they stop is each wall's own setting); the effect is drawn along them. Walls that meet end to end
  share one effect, which flows round corners, and an **open door leaves a gap** in it.
- **Put it on walls you have**: select walls on the Walls layer and press *Give the selected walls an effect* (in the
  Walls controls), or *On selected walls* in the studio or the effect walls manager. Each wall's settings also have an
  **Effect** field.
- **Draw new walls with it**: turn on *Paint an effect on the walls you draw* in the Walls controls and draw with
  Foundry's own wall tool, any kind of wall (chain them with Ctrl). Or draw a **rectangle**, a **circle** or
  **freehand** with *Draw walls with an effect* (Kostis's Flying Paths controls, or *Draw walls* in the studio and
  the manager): it makes the walls for you, stopping what the effect stops (a wall of force stops movement).
- **How it appears**: all at once; **growing** from one end to the other (then staying, starting over, or fading
  away); or as a **train** that runs along it and round loops (keep going, pass once, or stop at the end). It can
  **pulse**: dim and swell back in time.
- **Emitters (optional)**: embers rising off a wall of fire, sparks off a lightning fence. Particles only come off the part that is showing.
- **Under or over tokens**, and hidden from players while you prepare it (you still see it, faded).
- **Levels**: on a scene with several levels, an effect shows with the walls of the level you are viewing.
- Every client draws the effects itself and they stay in step (they all use the server's clock).

The **Effect walls** manager (road-barrier icon in the Kostis's Flying Paths controls or the Walls controls) lists the
scene's effects and edits them live: changes show on the map for you until you **Apply** them for everyone. *Select its
walls* picks them on the map to move or change; an effect can be removed with or without its walls.

**Along an animator path** (with *Kostis's Actual Animator*): an effect can also follow an animation's path instead of
walls, such as the route a token runs, and **follow the token** as a trail behind it or "igniting" everything it has
passed. Such an effect can make its own Foundry walls to block movement or sight while it fully stands.

### Layers and seals

A wall can have **layers**, up to four, that follow its path wherever it goes: **a line beside it** (a ring inside or
outside a loop, at any distance) and **a star across it** (points spread round the middle of a loop, joined every
few: a pentagram, a hexagram, a heptagram…, drawn in towards the middle and turned as you like). Each layer has its own
style, width, speed, glow and opacity, and the wall's colours or its own. A star lights up once its loop is complete.

**Seals** are effects like that: Holy seal, Arcane seal, Infernal seal and Druid circle come built in. Put one on a
room's walls and you have a sealed room.

**Make it a seal**: in the manager's Look tab, a rune circle can turn into a seal on the same spot, in its own colours
with its own star, on Foundry walls round its glyph band (molded or round). Its walls are selected at once: drag their
ends over the walls of a room, or change their kind to make the seal stop movement. Ctrl+Z brings the rune circle back.

## The window

One window holds everything: the **Studio**, **Scene particles** and **Effect walls**, switched with the buttons at its
top (each view keeps what you were doing). Open it from the *Kostis's Flying Paths* scene controls (wand icon), the
hub launcher, or a keybinding. **Help** at its top explains the view you are in; **History** lists every step you can
undo (click one to undo back to it). It can be resized down to a small window (drag its bottom-right corner; it
rearranges as it narrows) and opens where and as big as you left it. When you place something on the map from it, or
draw walls, it gets out of the way so the whole map is yours. Press **Done** (or **Back to the window**) in the tool's
guide and it comes back as you left it, unsaved edits included; the controls button opens it too. In Scene particles,
**Mold on the map** (Shape tab) and **Draw on the map** (Collision tab) start those tools on the particle you picked.

## Everything with the mouse

- **Tool guides**: while a map tool is in use, a panel at the bottom of the screen says what every click, drag and
  right-click does, and has buttons for everything it can do (finish a line, close it, cancel, centre a particle, choose
  another effect…) and its switches (snapping). Fold it away with its arrow; **Done** puts the tool away. Hovering a
  tool in the controls shows the same card. Keys (Shift, Ctrl+Z) are only shortcuts.
- **Drag from the studio onto the map**: a particle is placed where it lands; an emitter is attached to the token it
  lands on (or placed there); an effect is cast from your selected token at the token it lands on (or on that spot);
  a wall style goes onto the wall it lands on and every wall joined to it, a whole room (a door on its own).
- **See it before you click**: the place and cast tools show the particle under the pointer, at its real size.
- **Snapping**: points you draw on the map (collision lines, outline points, a particle's centre, walls) jump to
  nearby wall ends, door edges and grid points (a ring shows where). Switch it off in the guide; Shift does the
  opposite for a moment.
- **Several at once**: tick the box on rows in Scene particles to pick several.

## The studio

The window's **Studio** view. Browse by category, pick anything, change it with the sliders and colour pickers while the preview updates live (and, for particles, mold its outline by hand and draw its collision).

- **Save** keeps your changes. On a built-in look it changes the built-in itself, for this world, so everything that
  uses it (effects, new walls) uses your version; it is marked with a pen, and **Reset** brings back the original.
- **Save as mine** makes a copy of your own instead.
- An effect's motion can be **shaped by hand**: the curve button next to its Animation opens that animator template on
  the map (at the selected token). Reshape it with the animator's tools and keep it with *Save as template* in the
  animator panel: the effect then moves along it (save the effect to keep that).

## Scene particles (the manager)

Every particle on the scene, plus every token wearing an aura or an emitter, in one list. Open it with the list icon in the Kostis's Flying Paths controls, the **Scene particles** button in the studio, the wand button on a particle's Token HUD, or simply by **double-clicking a particle**.

- **Find and select**: search, filter (particles, with auras or emitters, animated, from casts), click a row (Ctrl/Shift-click to add more). Selecting in the list selects on the map and vice versa.
- **Look**: every slider and colour of the studio, shown live on the map for you while you edit. **Apply** makes it permanent for everyone; **Revert** forgets it. Start from any look in your library, or save the edited look to it.
- **Shape**: its outline drawn by hand over a big preview, its centre, and *Make it a seal* for rune circles.
- **Collision**: lines nothing passes through (see *Collision*).
- **Seen**: behind or in front of tokens, elevation, opacity, who sees it, hidden.
- **Control**: who controls it (the GM chooses: only the GM, chosen players, or everyone; owners move, change and remove a particle and play its animations, like any token they own), and its disposition.
- **Token**: name, size (up to 100 squares; big particles get sharper textures), rotation, upright, and its light (radius, strength, colour, animation).
- **Auras & emitters**: add, remove and adjust (size, spin, under/over the token).
- **Motion**: see the animator animation it is running, pause, stop, return, change its rate, play any template (attacks included) or any of the scene's animations, or open it in the animator.
- **Lifetime** (particles only): make it disappear after some seconds, or keep it forever.
- **Duplicate** (GM), **hide, show, delete**. With several selected, every change applies to all of them. Deleting removes particles; other tokens only lose their auras and emitters.

## Undo

Everything this module does can be undone with **Ctrl+Z** (or the Undo buttons in the studio and the managers): placing, removing and duplicating particles, casts, auras, emitters, fixed emitters, clearing the scene, every change made in the manager, moving a particle's centre, and making, changing and removing effect walls (with the walls drawn for them). Walls drawn with Foundry's own tool are undone by Foundry, as usual. On the token and walls layers, Ctrl+Z undoes whichever came last: an ordinary edit or a step of this module.

## Map tools (Kostis's Flying Paths controls)

| Tool | Does |
|---|---|
| Particle Effects | Opens the window (the view last used). |
| Draw walls with an effect | Pick an effect and a shape, then click point by point, or drag a rectangle, a circle or freehand: real walls with the effect (GM). |
| Place particles | Click to place the selected particle as a token (the guide's switch snaps it to the middle of a square; Shift does the opposite). Players who may cast can place too. |
| Mold | Click a particle, then drag its outline's points or its centre (see *Molding*). |
| Collision | Click a particle, then draw its collision lines right where it stands (see *Collision*). |
| Place emitters | Click to place the selected emitter; right-click one to remove it. |
| Cast | Click to cast the selected effect (point effects appear where you click). Right-click tokens to target them; *Pick the caster* in the guide, then click the token it comes from (or select it before switching to these controls). |
| Clear | Removes every particle, aura and emitter from the scene. |

In Foundry's **Walls** controls (GM): *Paint an effect on the walls you draw* (a toggle), *Give the selected walls an
effect*, *Take the effect off the selected walls*, and the effect walls manager.

## Who controls particles

A token without an actor belongs to everyone in Foundry. So that each particle can have owners like any other token, particles are linked (as unlinked tokens) to one shared, empty actor named **Particles**, in an actor folder *Kostis's Particle Effects*. Don't use or delete it; if it is deleted, a new one takes over and every particle keeps its owners.

- Particles the GM places are the GM's. Particles a player places are that player's.
- Effects give their particles to **whoever controls the caster** (a boss a player runs casts orbs that player controls), or to the GM only, or to everyone: *Controlled by* in the effect's settings.
- Change it any time in the manager's Token tab. Particles made with earlier versions (no actor) count as everyone's until you change them.

## Players

What players may do is up to the GM, on Kostis's Flying Paths' **Permissions** page (Configure Settings → Kostis's
Flying Paths → *Who may do what*, or the launcher's button). For each of these the GM picks who may (players, trusted
players and up, assistant GMs and up, or only the GM) and can say yes or no for any one player:

| Permission | What it allows |
| --- | --- |
| Place particles | Place particles, and change their own: shape, collision lines, auras and emitters on their own tokens. |
| Cast effects | Cast effects with the Cast tool from tokens they own (and when they use dnd5e items). |
| Save designs | Save their own looks, emitters, effects and wall styles to the studio's library, and delete their own. |
| Change built-ins and anyone's designs | Change the built-ins (for this world) and other people's designs, and delete them. |

Placing and casting follow *Players can cast effects* (on by default) until the GM says otherwise there; saving
designs is the GM's by default. The GM's client does everything for players (a GM must be connected), on the scene they
are viewing, and only within sensible limits (a player's particle stops things with at most 4 collision lines). Players
can remove (and undo removing) the particles they made or control, and only see those in the manager.

## Sharing designs

- **Onto the hotbar**: drag a studio card onto the macro bar. An effect's macro casts it (from your selected token at
  your targets); a particle's or emitter's picks it and switches to its map tool; a wall style's starts drawing walls
  with it (GM). Foundry may ask the GM to approve a macro a player makes.
- **To a file**: the export button under the studio's list saves the designs of your own on that tab to a file; the
  import button adds the designs in such a file to the library as new ones of your own (nothing is replaced). Take them
  to another world, or share them.

## Macro API

```js
KPE.cast("Fireball");                                   // from the selected token at your targets
KPE.spawn("Arcane orb", {x: 1200, y: 800});             // a particle token
KPE.attachAura(canvas.tokens.controlled, "Holy aura");
KPE.addEmitter(canvas.tokens.controlled, "Rising embers");
KPE.burst("Explosion", {x: 1200, y: 800});
KPE.despawn();                                          // every particle on the scene
KPE.openStudio({tab: "effects"});

// Effect walls
await KPE.walls.draw("Wall of fire", {tool: "freehand"});          // draw a new path on the map
await KPE.walls.attach("Sealing chains", KAA.getAnimation("Room").id);   // along an existing path
await KPE.walls.update(id, {reveal: {mode: "grow", duration: 6, then: "stay"}, blocks: "move"});
await KPE.walls.restart(id);                                       // grow / train again from the start
await KPE.walls.remove(id, {withPath: true});
KPE.walls.list();
KPE.openWalls();
```

Hook: `kostis-particle-effects.cast` fires after a cast with `{effect, cast, tokens, caster, targets}`.

## dnd5e: effects when items are used

On a dnd5e world, using an item (casting a spell, making an attack) plays its particle effect from its owner's
token, at your targets; effects that appear on a spot appear on the area the item places. Each item chooses its
effect in its sheet (**Details** tab, *Particle effect*); by default it plays the effect with its own name (a spell
called *Fireball* plays *Fireball*), and *None* turns it off for that item. The world setting *Play effects when
items are used* turns it off everywhere. Players need the *Cast effects* permission (see Players).

## Settings

*Animate particles*, *frame rate*, *texture quality*, *Show particle emitters* and *Reduce flashing* are per-client, so slower machines can scale down without affecting anyone else. *Reduce flashing* tones pulsing looks, sparkles, pulsing walls and lightning down and slows them; it is on by default for anyone whose browser asks for reduced motion.

## Translations

Every text the module shows is in `lang/en.json`, under `KPE`. To translate it, copy the file to `lang/<language code>.json`, translate the texts (keep the `{placeholders}` and any markup as they are) and add the file to `languages` in `module.json`. The names and descriptions of the built-in designs stay in English, because macros and the dnd5e integration find them by name.

## Support

Found a bug? [Report it](https://github.com/kostis-vtt/kostis-particle-effects/issues/new/choose). For questions, ideas, or to show what you made with it, head to [Discussions](https://github.com/kostis-vtt/kostis-particle-effects/discussions).

These modules are free. If you enjoy them, you can support their development on [Ko-fi](https://ko-fi.com/xgpro).

## Licence

MIT: see [LICENSE](LICENSE).

## Development

The tests run with plain Node, with Foundry mocked: run each file in `tests/` with `node` (for example
`node tests/kpe.test.mjs`). Some load Handlebars and PIXI from a local Foundry install: set `FOUNDRY_APP` to its `resources/app`
folder if Foundry isn't installed in `C:/Program Files/Foundry Virtual Tabletop`. The family's other modules are
expected in folders next to this one.

To release a version: set it in `module.json`, add a `## <version>` section to `CHANGELOG.md`, commit, and push a tag
`v<version>`. GitHub Actions builds `module.zip` and publishes the release. The manifest URL of the latest version is
`https://github.com/kostis-vtt/kostis-particle-effects/releases/latest/download/module.json`.
