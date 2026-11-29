# @polywar/stress

A 0..1 stress meter. Headless, no game types.

```js
const stress = new Stress({ nerve: .3, onpanic: on => ... });
stress.push({ kind: "blast", distance: 6, power: 1 });
stress.push({ kind: "snap", distance: .4 });     // a round passed by
stress.push({ kind: "hit", damage: .25 });
stress.push({ kind: "close", distance: 3 }, dt); // per second
stress.update(dt);
stress.value; stress.panic;
```

Options: `weights`, `reach`, `drain` (per s after `hold` s calm), `panic` / `calm` thresholds (latched), `nerve` (0..1, veterans shrug).
View: `views/experiment` (buttons push events).
