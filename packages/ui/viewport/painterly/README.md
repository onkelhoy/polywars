# @polywar/painterly

Painterly post pass for WebGL2: Kuwahara filter (plain: 4 quadrants, or anisotropic: an ellipse along the local edges, brush strokes) plus a colour grade (cool shadows, warm lights, saturation).

```js
import { Painterly } from "@polywar/painterly";
const paint = new Painterly(layer, { mode: "anisotropic", radius: 5 }); // programs from the layer (async, `paint.ready`)
paint.begin();                    // the frame goes offscreen
renderer.begin(camera, clear);    // draw what should look painted
paint.end();                      // filtered + graded into the canvas, depth written back
grass.draw(...);                  // drawn after: stays crisp, still depth tested
```

Options (`paint.options`, live): `mode`, `radius` px (1..12), `hardness`, `sharpness`, `alpha` (stroke stretch), `shadowTint`, `lightTint`, `shift` 0..1, `saturation`, `sky` (filter the sky too).
Cost: one full screen pass (plain), two for anisotropic (tensor + filter); grows with `radius`². Anisotropic needs `EXT_color_buffer_float`, else plain. View: `views/experiment`.
