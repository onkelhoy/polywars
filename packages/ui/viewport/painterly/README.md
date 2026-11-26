# @polywar/painterly

Painterly post pass for WebGL2. `strokes` (default): brush strokes laid out in world space from depth, each one flat colour taken from the scene at its centre (colours scrambled, hard edges, no blur, silhouettes crisp, strokes stay put when the camera moves). Or a Kuwahara filter (plain: 4 quadrants, anisotropic: an ellipse along the local edges; blurs as it grows). Plus a colour grade (cool shadows, warm lights, saturation, light bands).

```js
import { Painterly } from "@polywar/painterly";
const paint = new Painterly(layer, { size: .5, posterize: 4 }); // programs from the layer (async, `paint.ready`)
paint.begin();                    // the frame goes offscreen
renderer.begin(camera, clear);    // draw what should look painted
paint.end(camera);                // filtered + graded into the canvas, depth written back
grass.draw(...);                  // drawn after: stays crisp, still depth tested
```

Options (`paint.options`, live): `mode` (strokes / plain / anisotropic), strokes: `size` m per cell, `pixels` min on screen, `jitter`, `stretch`, `ragged`, `amount` 0..1 (.4: details show through); Kuwahara: `radius` px (1..12), `hardness`, `sharpness`, `alpha` (stroke stretch), `shadowTint`, `lightTint`, `shift` 0..1, `saturation`, `posterize` light bands (0 off), `sky` (filter the sky too).
Cost: strokes one pass (18 cells, ~40 taps); Kuwahara one pass (plain), two for anisotropic (tensor + filter); grows with `radius`². Anisotropic needs `EXT_color_buffer_float`, else plain. View: `views/experiment`.
