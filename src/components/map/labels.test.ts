import type { StyleSpecification, SymbolLayerSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';
import { contrast } from '../sky/skyColors';
import { LABEL_COLORS, LABEL_HALO, legibleLabels } from './labels';

const label = (id: string, sourceLayer: string): SymbolLayerSpecification => ({
  id,
  type: 'symbol',
  source: 'openmaptiles',
  'source-layer': sourceLayer,
  layout: { 'text-field': '{name}', 'text-size': 10, 'text-transform': 'uppercase', 'text-anchor': 'left' },
  paint: { 'text-color': 'rgb(101,101,101)', 'icon-opacity': 0.7 },
});
const style: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#000' } },
    { id: 'road_oneway', type: 'symbol', source: 'openmaptiles', layout: { 'icon-image': 'oneway' } },
    label('place_city', 'place'),
    label('place_state', 'place'),
    label('water_name', 'water_name'),
    label('highway_name_motorway', 'transportation_name'),
  ],
};
const result = legibleLabels(style).layers as SymbolLayerSpecification[];
const get = (id: string) => result.find((l) => l.id === id)!;

describe('labels of the dark basemap', () => {
  it('uses colours that stand out clearly against their outline', () => {
    for (const color of Object.values(LABEL_COLORS)) expect(contrast(color, LABEL_HALO)).toBeGreaterThan(9);
  });

  it('gives every label a light colour and an outline', () => {
    const colors = Object.values(LABEL_COLORS);
    for (const id of ['place_city', 'place_state', 'water_name', 'highway_name_motorway']) {
      expect(colors).toContain(get(id).paint!['text-color']);
      expect(get(id).paint!['text-halo-color']).toBe(LABEL_HALO);
    }
  });

  it('enlarges places and writes them in normal case, but keeps the rest of the layer', () => {
    expect(get('place_city').layout).toMatchObject({ 'text-size': 14, 'text-transform': 'none', 'text-anchor': 'left' });
    expect(get('place_city').paint!['icon-opacity']).toBe(0.7);
    expect(get('place_state').layout!['text-transform']).toBe('uppercase');
  });

  it('leaves layers without text and the original style alone', () => {
    expect(result.slice(0, 2)).toEqual(style.layers.slice(0, 2));
    expect((style.layers[2] as SymbolLayerSpecification).paint!['text-color']).toBe('rgb(101,101,101)');
  });
});
