/**
 * Labels of the dark basemap. OpenFreeMap draws them in mid grey capitals of 10 px, which are faint on
 * black and disappear on the yellow of the brightness overlay. Light text with a dark outline can be
 * read on both.
 */
import type { StyleSpecification, SymbolLayerSpecification } from 'maplibre-gl';

export const LABEL_HALO = '#070b14';
export const LABEL_COLORS = {
  place: '#f4f7fc',
  /** Regions and countries stay behind the places in them. */
  area: '#c3cee2',
  water: '#a9c3ee',
  road: '#d3dae6',
};

type Text = { color: string; size?: number; capitals?: boolean };

/** By layer id; layers that are not listed keep their size. */
const PLACES: Record<string, Text> = {
  place_city_large: { color: LABEL_COLORS.place, size: 16 },
  place_city: { color: LABEL_COLORS.place, size: 14 },
  place_town: { color: LABEL_COLORS.place, size: 12.5 },
  place_village: { color: LABEL_COLORS.place, size: 12 },
  place_suburb: { color: LABEL_COLORS.place, size: 12 },
  place_other: { color: LABEL_COLORS.place, size: 12 },
  place_state: { color: LABEL_COLORS.area, size: 11, capitals: true },
  place_country_other: { color: LABEL_COLORS.area, capitals: true },
  place_country_minor: { color: LABEL_COLORS.area, capitals: true },
  place_country_major: { color: LABEL_COLORS.area, capitals: true },
};

function textOf(layer: SymbolLayerSpecification): Text {
  const known = PLACES[layer.id];
  if (known) return known;
  if (layer['source-layer'] === 'water_name') return { color: LABEL_COLORS.water };
  if (layer['source-layer'] === 'transportation_name') return { color: LABEL_COLORS.road, size: 11 };
  return { color: LABEL_COLORS.place };
}

export function legibleLabels(style: StyleSpecification): StyleSpecification {
  return {
    ...style,
    layers: style.layers.map((layer) => {
      if (layer.type !== 'symbol' || !layer.layout?.['text-field']) return layer;
      const { color, size, capitals = false } = textOf(layer);
      return {
        ...layer,
        layout: { ...layer.layout, 'text-transform': capitals ? 'uppercase' : 'none', ...(size && { 'text-size': size }) },
        paint: { ...layer.paint, 'text-color': color, 'text-halo-color': LABEL_HALO, 'text-halo-width': 2, 'text-halo-blur': 0.3 },
      };
    }),
  };
}
