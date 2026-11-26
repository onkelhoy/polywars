# Animal calls

One folder per species id (`cattle`, `sheep`, `goat`, `chicken`, `goose`, `pig`, `horse`, `deer`, `wolf`, `fox`, `bear`, `dog`, `cat`, `crow`, `dolphin`, `velociraptor`, `triceratops`, `stegosaurus`, `apatosaurus`, `parasaurolophus`, `trex`), each with a `sounds.json`:

```json
{ "sounds": { "idle": ["moo-1.ogg", "moo-2.ogg"], "alarm": [], "angry": [], "hurt": [], "death": [], "young": [] } }
```

Missing kinds fall back to `idle` (`death` to `hurt` first). Short mono files, trimmed, no room echo.

First set: `node tools/animal-sounds.mjs` (CC0 bigsoundbank + freesound, calls cut out, dinos pitched; sources in each `sounds.json`). Dolphin has none yet.
