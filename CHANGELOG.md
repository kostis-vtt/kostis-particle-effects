# Changelog

The module got its own repository at version 1.3.0; the entries before it are summaries.

## 1.5.1

- The guide: a searchable chapter in Kostis's Flying Paths' guide (the ? buttons). Every map tool's guide opens its
  page, the window's Help panel has Open the guide (at the page for the view you are in), and the Walls controls' hover
  cards say where to read more.

## 1.5.0

- Effect walls work on Foundry's own walls, any kind (walls, doors, secret doors, windows, invisible walls): put an
  effect on the selected walls, paint it on the walls you draw with Foundry's wall tool, or draw new walls with it as
  a rectangle, a circle or freehand. Walls that meet share one effect; an open door leaves a gap. Tools for this are in
  the Walls controls, and each wall's settings have an Effect field. No animator needed (it remains an option, for
  effects that follow a token along its path).
- Wall effects can pulse; two pulsing effects come built in. Seals made from rune circles are on walls too.
- Molding takes any shape: arches (a ring cut in half), half circles, crescents, anything you draw. Looks follow the
  shape's edges. New starting shapes: half circle, arch band, crescent.
- A particle's centre can be moved: drag the cross with the Mold tool (the shape stays where it is), or centre it on
  its shape (double-click the cross, or the manager's Centre on its shape).
- Particles are drawn behind other tokens by default (or in front of them, if set).
- A particle shows whenever any part of it is in view, not only its middle; or always, even through walls and fog.
- Collision: draw lines on a particle that nothing passes through (only the parts you draw: the front of a shield, an
  arch over a doorway), in the manager's and the studio's Collision tab or right on the map with the new Collision
  tool. Each line stops movement, sight and light, or both; start from a ring round its body or its outline and cut
  away the rest. The active GM keeps real walls along them as the particle moves, turns and grows (and while an
  animator path plays it), moving the same walls rather than making new ones. A ring stops sight and light like
  terrain walls: you see into it, and the particle's own light gets out, but not through it; an open line blocks them
  outright. A hidden particle stops nothing. A player's particle has at most 4 lines of 32 points (and a share of 256
  walls on a scene).
- Every map tool works with the mouse alone and explains itself: a guide at the bottom of the screen lists what each
  click, drag and right-click does, with buttons for everything (Finish, Close, Cancel, Centre, Choose…) and the
  snap switch; hovering a tool in the controls shows the same. Walls can be drawn point by point (no Ctrl-chaining).
- See it before you click: the place and cast tools show the particle under the pointer, at its size.
- Snapping: collision points, outline points, a particle's centre and drawn walls jump to nearby wall ends, door edges
  and grid points (Shift, or the guide's switch, for the opposite).
- One window: the studio, Scene particles and Effect walls are views of one window (same place and size, switched at
  its top, each keeping what you were doing), with a Help panel and the History. One button in the controls.
- Drag from the studio onto the map: particles are placed where they land, emitters attach to the token they land on,
  effects are cast at the token (or spot) they land on, wall styles go onto the wall they land on and the walls
  joined to it.
- dnd5e: using an item plays its effect (from its owner's token at the targets, or on the area it placed); each item
  chooses its effect in its sheet, by default the one with its name. A world setting turns it off.
- The manager's list has a box on each row to pick several with the mouse alone.
- Cast with the mouse alone: right-click tokens to target them, and *Pick the caster* in the guide to choose the token
  it comes from. Players who may cast can use the Place tool too.
- The tools use the studio's unsaved edits as they are at that moment, until the window is closed.
- Dropping a particle follows the snap switch, like the Place tool. Snapping and wall-style drops only use walls on the
  level being viewed.
- The studio's Test plays a burst on your screen only. Players don't see the wall styles tab (walls are the GM's).
- Faster: particles ask Foundry less when it checks what can be seen; High quality never makes textures bigger than
  2048 px, and looks nobody sees aren't redrawn; previewing a wall effect only redraws that wall (and no longer leaks
  memory); shapes are worked out once; the windows don't redraw for other players' targeting or moves, and never while
  you type in them; growing walls become solid without checking every second.
- Effects that last until their animation ends are removed even if the GM reloaded mid-cast; an effect without an
  animation stays until removed. With two GMs, only one shared particle actor is made.
- Hex grids: particles, their walls and their casts line up with Foundry's tokens.
- dnd5e: using an item whose effect flies at targets, with none targeted, plays nothing (no warning).
- An effect on walls whose walls were all deleted is no longer listed (it is forgotten after a reload).
- The window no longer leaves a collapsed, blank box behind when it gets out of the way for map work, and it comes
  back as you left it when you press Done (or Back to the window) in the tool's guide. Shaping a motion, making a
  seal, and the new Mold on the map / Draw on the map buttons also hand the map over. Every map tool's guide has Undo.
- The window stays dark in the light interface theme; icon-only buttons are labelled for screen readers.
- Cast in the studio with nobody targeted hands over to the Cast tool (right-click who it hits, then click). Help
  texts and tips say what the buttons really do.
- Obstacle walls: hiding or showing a particle (or changing who controls it) updates them at once; a wall made a door
  or brought back twice by Foundry's own Ctrl+Z is put right; they follow an animator path once a second (each move
  makes every player's screen work its lights and vision out again), and are simplified to a tenth of a square, so
  fewer walls for every light and sight to test. A player's particle with too many points keeps its shape with
  fewer of them, and the manager says when this applies.
- Faster: an animator change redraws only the effect walls along the animations it changed; module scene changes no
  longer redraw the Scenes sidebar; looks off the screen aren't redrawn and use smaller textures when zoomed out;
  effect-wall ribbons off the screen aren't drawn; the library is worked out once until it changes (also before it
  was first saved).
- Bursts from other screens are trusted by who Foundry says sent them, not by what the message says.
- pf2e: particles keep their own size; the shared "Particles" actor never takes a player character's type.
- Permissions: the GM decides who may place particles, cast effects, save designs and change anyone's designs (per
  role, and yes or no for any player) on Kostis's Flying Paths' Permissions page. Players can save designs of their
  own through the GM when allowed. *Players can cast effects* is the default for placing and casting.
- Drag a studio card onto the hotbar for a macro (cast it, or pick it for its map tool); `KPE.use(tab, id)`.
- Export the designs of your own to a file and import them again (another world, or someone else's).
- Reduce flashing (a setting of your own, on when your browser asks for reduced motion): pulsing, sparkles, pulsing
  walls and lightning toned down.
- A "seen always" particle you control is always shown to you. Players can bring back (undo) a particle they were
  given control of, not only ones they made. The Shape motion button is the GM's.
- The manager's editor has tabs for each part of a particle: Look, Shape (a bigger drawing area, the centre), Collision,
  Seen (drawing order, opacity, who sees it), Control (who moves and changes it, its side), Token, Auras & emitters,
  Motion, Lifetime. The studio's particle editor has the same parts.
- dnd5e: particles no longer block creatures moving into or through their space (the system took them for creatures),
  and creatures no longer block particles.
- Placing on the map or drawing walls closes the window instead of minimizing it; it opens again as you left it,
  unsaved edits included.
- Every text can be translated: lang/en.json

## 1.4.0

- Molding: any particle can be shaped into another outline by hand (drag its points, draw it, or start from a shape),
  in the studio, the manager, or on the map with the new Mold tool. Rings, glyphs, glows and stars follow it.
- Effect walls have layers: lines beside the path and stars across a loop. Four seals come built in, and a rune circle
  can become a seal on the same spot, along a path you stretch over a whole room.
- A wall's path can be made all corners or all curves in one click; an effect's motion can be shaped by hand.
- Built-in looks can be changed for the world and reset; Save as mine makes a copy.
- Looks being edited on the map reuse one texture per token.
- Windows: the studio, the manager and the effect walls manager can be made much smaller (they rearrange as they
  narrow), open where and as big as you left them, step aside (collapsed to their title bar) while you place
  particles, emitters or casts or draw a wall's path, and come back when you are done (Escape or another tool). They
  no longer redraw under an open dropdown, and the manager's list scrolls instead of squashing its rows.

## 1.3.0

- Who controls particles: each particle has its own owners (only the GM, chosen players or everyone), set in the
  Particle Manager. Effects choose who controls what they cast; by default, whoever controls the caster.
- Particles can be up to 100 squares, and big particles get sharper textures.

## 1.2.0

- Effect walls: fire, chains, lightning, ice, thorns, runes, force, shadow, water or a beam painted along any animator
  path, shown all at once, growing, running round like a train or following a token, optionally blocking movement
  or sight.
- The Particle Manager, and Ctrl+Z for every change.
