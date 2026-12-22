/**
 * The layers of the map the observer may look through (step 3.6, GDD §10.6 «линзы»): a plain list
 * without imports — the launch parameters (src/app/params.ts) read it before the game and its data
 * load. How a layer is coloured — src/render/mapLenses.ts, its words — `LAYERS` of ./texts.ts.
 */
export const MAP_LAYERS = ['wear'] as const;
export type MapLayer = (typeof MAP_LAYERS)[number];

/** The layer after `layer` (null — the map as it is): the key L and the menu «Мир» go round them. */
export function nextLayer(layer: MapLayer | null): MapLayer | null {
  const at = layer === null ? -1 : MAP_LAYERS.indexOf(layer);
  return MAP_LAYERS[at + 1] ?? null;
}
