# @polywar/root

![Logo](https://raw.githubusercontent.com/henry/polywar/refs/heads/main/asset/logo.svg)

## Introduction

[Provide a brief description of your project. Explain what it does and what makes it unique or valuable. Mention the key features and any important technologies used.]

## Getting Started

### Prerequisites

- [List any prerequisites needed to run your project, like Node.js, npm, etc.]
- [Include any other requirements, like a specific browser or environment.]

### Installation

1. Clone the repo:
2. Install NPM packages:

## Dev tools

### Everyday
| command | what it does |
| --- | --- |
| `npm start` | dev server (port 4000) + local signal server. Open a package's `views/` page, e.g. the camp: `/packages/game/training-camp/views/camp/` |
| `npm run build` | build every package (`lib/`). A package's `npm run build` builds just it; the dev server serves `lib/`, so rebuild after editing `src/` |
| `npm run create` | new package (the only way to make one) |
| `npm run assets` | export every changed `.blend` in `assets/` to `.glb` (+ LODs), write `assets/manifest.json`, serve the asset gallery. `-- --all` re-exports all, `-- --no-serve` just exports |

### Destruction (breakable props)
| command | what it does |
| --- | --- |
| `npm run destructible -- <file.glb …>` | splits a model into loose pieces, gives each a material (wood, metal, concrete, cloth, glass) and a break mode; writes `<name>.destructible.json` + `.bin` next to it. Backs up to `assets/.orig/` first |
| `npm run destructible:camp` | re-bakes every camp prop + the camp model. **Run after editing any camp asset**, then reload |

Options: `--only=<node regex>` bake only those nodes · `--as="<node regex>=<material>"` force a material · `--grey=<material>` material for untextured grey · `--restore` put the backups back.

Naming parts in Blender steers it: `Material_Role`, e.g. `Wood_Post`, `Wood_Plank`, `Metal_Panel`, `Cloth_Canvas`, `Concrete_Wall`. Apply transforms; one closed shape per piece.

In game: the **dev** checkbox (or `?fast`) = no effects / smoke / stun, instant tank reload, aim lines for every weapon.

### Weapons & audio
| command | what it does |
| --- | --- |
| `npm run aim -- ~/Downloads/aim.json` | merge aim tunes exported in the range (T, "export all") into each gun's `weapon.json` |
| `node tools/weapons/meta.mjs` | rewrite the hand-kept part of every `weapon.json` (action, scopes, sounds) |
| `npm run sfx` | generate weapon / explosion sounds into `assets/audio/effects/` (`--force` redo, `--only=kar98k,…`) |
| `node tools/weather-sounds.mjs` | fetch + cut the CC0 weather recordings |

### Baking textures
| command | what it does |
| --- | --- |
| `npm run bake -- <file.glb> [options]` | flatten a relief mesh (cobbles, stone wall) to one quad + colour / normal / AO maps (`--help` for options) |
| `node tools/bake-village.mjs` | the above for the Modular Village kit pieces |

### Screenshots & checks (headless, dev server running)
| command | what it does |
| --- | --- |
| `node tools/shot.mjs <url> <out.png> [wait] [selector]` | screenshot any page |
| `node tools/smoke.mjs <path> [out.png] [js] [wait]` | load a view, run js in it, print errors + result, screenshot |
| `node tools/aim-shot.mjs …` / `look-shot.mjs …` | gun aimed / hip pictures in the range |
| `node tools/world-shot.mjs …` / `scenario-shot.mjs …` | world / roads views from given cameras |
| `node tools/audit-ways.mjs [quality] [seed]` | road network audit, no GL |

### Repo
`npm test` tests · `npm run clean` remove build output · `npm run version:sync` / `version:reset` package versions · `npm run publish` publish · `npm run signal` signal server alone.

## Contributing

[If you're open to contributions, explain how others can contribute to your project. Provide any guidelines or rules for contributing.]

## License

[Specify the type of license under which your project is released, if applicable.]

## Contact

[Provide your contact information or the contact information of the project maintainer.]

---

[Feel free to include any additional sections that are relevant to your project, such as 'Acknowledgements', 'Credits', 'Known Issues', etc.]
