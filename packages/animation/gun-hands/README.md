# @polywar/gun-hands

Hand paths for gun actions in gun model space (glTF axes), from the gun's points + its action's cue timeline.
Hand 0 = trigger hand, 1 = support hand. Headless, no game types.

```js
const hands = new GunHands({ kind: "rifle", action: "auto", points: { grip, fore, mag, bolt, eject } });
const p = plan(stress, seed);                   // fumbles, once per reload (same seed = same plan)
const s = hands.reload(progress, timeline, p);  // { hands: [HandPose, HandPose], gun: { roll, pitch, yaw, lift } }
hands.cycle(t, cycleTimeline, p);               // bolt / pump / lever after a shot
```

- Feeds: `mag` (out, pouch, up, slap in, rack if empty), `clip` (bolt open, stripper clip, thumb down, close), `rounds` (lever / pump gate, bolt tube one by one), `break`.
- `HandPose`: `at`, `frame` (thumb axis, palm, curl radius), `close` (1 grip .. 0 open, -1 flat slap), `holds` (mag / clip / round), `weight` (0 = normal hold).
- Plan (stress 0..1): `tremor`, `misses` (mag well / port), `drop` (mag slips, fetch another), `short` (bolt stroke), `rate` (reload time x).
- Rough: pouches are gun space (follow the gun), points guessed from grip / fore when the gun has no `mag` / `bolt`.

View: `views/experiment` (side view of each path kind, stress slider).
