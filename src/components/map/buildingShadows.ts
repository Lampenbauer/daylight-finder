/**
 * Building shadows as a MapLibre custom layer.
 *
 * Footprints and heights come from the vector tiles of the basemap (OpenStreetMap). All shadows are
 * first drawn into an offscreen mask, so overlapping shadows do not add up, and the buildings
 * themselves are cut out of it. The mask is then drawn over the map with one opacity. The sun only
 * enters as a uniform, so playback does not rebuild any geometry.
 */
import * as maplibregl from 'maplibre-gl';
import { buildShadowMesh, shadowOpacity, type BuildingShape, type ShadowState } from '../../domain/shadow';

export const SHADOW_LAYER_ID = 'daylight-shadows';
/** The basemap tiles contain individual buildings from this zoom level on. */
export const SHADOW_MIN_ZOOM = 14;
const SOURCE = 'openmaptiles';
/** Mean earth radius used by MapLibre to convert metres to Mercator units. */
const EARTH_CIRCUMFERENCE = 2 * Math.PI * 6371008.8;
const DEG = Math.PI / 180;
/** Light tint for the sunlit ground of the dark basemap, where a darker shadow cannot be seen. */
const SUNLIT = [1, 0.91, 0.74];

const MASK_VS = `#version 300 es
in vec3 a_pos;
uniform mat4 u_matrix;
uniform vec2 u_shift;
uniform float u_raise;
void main() {
  gl_Position = u_matrix * vec4(a_pos.xy + a_pos.z * u_shift, a_pos.z * u_raise, 1.0);
}`;
const MASK_FS = `#version 300 es
precision mediump float;
uniform float u_value;
out vec4 color;
void main() { color = vec4(u_value, 0.0, 0.0, 1.0); }`;
const DRAW_VS = `#version 300 es
out vec2 v_uv;
void main() {
  v_uv = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(v_uv * 2.0 - 1.0, 0.0, 1.0);
}`;
const DRAW_FS = `#version 300 es
precision mediump float;
uniform sampler2D u_mask;
uniform float u_shadow;
uniform vec4 u_lit;
in vec2 v_uv;
out vec4 color;
void main() {
  float m = texture(u_mask, v_uv).r;
  float lit = u_lit.a * (1.0 - m);
  color = vec4(u_lit.rgb * lit, lit + u_shadow * m);
}`;

function program(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const p = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, source);
    gl.compileShader(s);
    gl.attachShader(p, s);
    gl.deleteShader(s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Shadow shader: ${gl.getProgramInfoLog(p)}`);
  return p;
}

interface Resources {
  mask: WebGLProgram;
  draw: WebGLProgram;
  vao: WebGLVertexArrayObject;
  emptyVao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
  texture: WebGLTexture;
  target: WebGLFramebuffer;
  msaa: WebGLRenderbuffer;
  msaaTarget: WebGLFramebuffer;
  width: number;
  height: number;
}

export class BuildingShadowLayer implements maplibregl.CustomLayerInterface {
  readonly id = SHADOW_LAYER_ID;
  readonly type = 'custom' as const;
  readonly renderingMode = '2d' as const;

  private map: maplibregl.Map | null = null;
  private gl: Resources | null = null;
  private origin = { x: 0, y: 0, unitsPerMetre: 1 };
  private vertices = 0;
  private builtFor = '';
  private shift: [number, number] = [0, 0];
  private opacity = 0;
  private dark = false;

  /** Applies the sun and light conditions; `null` hides the shadows. */
  setState(state: ShadowState | null, dark: boolean): void {
    const visible = state?.status === 'visible';
    this.opacity = visible ? shadowOpacity(state.directShare) : 0;
    this.dark = dark;
    if (visible) {
      const a = state.direction * DEG;
      this.shift = [Math.sin(a) * state.lengthPerMetre, -Math.cos(a) * state.lengthPerMetre];
    }
    this.map?.triggerRepaint();
  }

  /** Reads the buildings of the current view from the loaded tiles. Call when the map is idle. */
  update(): void {
    const { map, gl: r } = this;
    if (!map || !r || !map.getSource(SOURCE)) return;
    const c = map.getCenter();
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    const key = map.getZoom() < SHADOW_MIN_ZOOM ? '' : [c.lng, c.lat, map.getZoom(), w, h].join();
    if (key === this.builtFor) return;
    this.builtFor = key;
    let mesh: Float32Array<ArrayBufferLike> = new Float32Array(0);
    if (key) {
      const centre = maplibregl.MercatorCoordinate.fromLngLat(c);
      const unitsPerMetre = 1 / (EARTH_CIRCUMFERENCE * Math.cos(c.lat * DEG));
      this.origin = { x: centre.x, y: centre.y, unitsPerMetre };
      mesh = buildShadowMesh(this.buildings(map));
    }
    const { gl } = map.painter.context;
    gl.bindBuffer(gl.ARRAY_BUFFER, r.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    map.painter.context.setDirty();
    this.vertices = mesh.length / 3;
    map.triggerRepaint();
  }

  /** Buildings around the view, in metres relative to its centre (x east, y south). */
  private buildings(map: maplibregl.Map): BuildingShape[] {
    const { x, y, unitsPerMetre } = this.origin;
    const b = map.getBounds();
    const nw = maplibregl.MercatorCoordinate.fromLngLat(b.getNorthWest());
    // Include buildings outside the view whose shadows can reach into it.
    const reachX = Math.max(500, (3 * (x - nw.x)) / unitsPerMetre);
    const reachY = Math.max(500, (3 * (y - nw.y)) / unitsPerMetre);
    const local = ([lng, lat]: number[]): [number, number] => {
      const m = maplibregl.MercatorCoordinate.fromLngLat([lng!, lat!]);
      return [(m.x - x) / unitsPerMetre, (m.y - y) / unitsPerMetre];
    };
    const out: BuildingShape[] = [];
    // `hide_3d` marks outlines whose parts are included separately with their own heights.
    for (const f of map.querySourceFeatures(SOURCE, { sourceLayer: 'building', filter: ['!', ['has', 'hide_3d']] })) {
      const g = f.geometry;
      const coordinates: number[][][][] = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      const polygons = coordinates
        .map((rings) => rings.map((ring) => ring.map(local)))
        .filter(([outer]) => outer?.some(([px, py]) => Math.abs(px) < reachX && Math.abs(py) < reachY));
      const height = Number(f.properties.render_height);
      if (polygons.length && height > 0) out.push({ polygons, height, minHeight: Number(f.properties.render_min_height) || 0 });
    }
    return out;
  }

  onAdd(map: maplibregl.Map, gl: WebGL2RenderingContext): void {
    const mask = program(gl, MASK_VS, MASK_FS);
    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const pos = gl.getAttribLocation(mask, 'a_pos');
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.map = map;
    this.gl = {
      mask,
      draw: program(gl, DRAW_VS, DRAW_FS),
      vao,
      emptyVao: gl.createVertexArray(),
      buffer,
      texture: gl.createTexture(),
      target: gl.createFramebuffer(),
      msaa: gl.createRenderbuffer(),
      msaaTarget: gl.createFramebuffer(),
      width: 0,
      height: 0,
    };
    this.vertices = 0;
    this.builtFor = '';
    map.painter.context.setDirty();
  }

  onRemove(_map: maplibregl.Map, gl: WebGL2RenderingContext): void {
    const r = this.gl;
    this.gl = null;
    this.map = null;
    if (!r) return;
    gl.deleteProgram(r.mask);
    gl.deleteProgram(r.draw);
    gl.deleteVertexArray(r.vao);
    gl.deleteVertexArray(r.emptyVao);
    gl.deleteBuffer(r.buffer);
    gl.deleteTexture(r.texture);
    gl.deleteRenderbuffer(r.msaa);
    gl.deleteFramebuffer(r.target);
    gl.deleteFramebuffer(r.msaaTarget);
  }

  private get active(): boolean {
    return this.opacity > 0 && this.vertices > 0 && (this.map?.getZoom() ?? 0) >= SHADOW_MIN_ZOOM;
  }

  private resize(gl: WebGL2RenderingContext, r: Resources): void {
    const { drawingBufferWidth: w, drawingBufferHeight: h } = gl;
    if (r.width === w && r.height === h) return;
    r.width = w;
    r.height = h;
    gl.bindTexture(gl.TEXTURE_2D, r.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, null);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, r.target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, r.texture, 0);
    gl.bindRenderbuffer(gl.RENDERBUFFER, r.msaa);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number), gl.R8, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, r.msaaTarget);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, r.msaa);
  }

  prerender(gl: WebGL2RenderingContext | WebGLRenderingContext, args: maplibregl.CustomRenderMethodInput): void {
    const r = this.gl;
    if (!r || !this.active || !(gl instanceof WebGL2RenderingContext)) return;
    this.resize(gl, r);
    for (const cap of [gl.BLEND, gl.DEPTH_TEST, gl.STENCIL_TEST, gl.SCISSOR_TEST, gl.CULL_FACE]) gl.disable(cap);
    gl.colorMask(true, true, true, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, r.msaaTarget);
    gl.viewport(0, 0, r.width, r.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(r.mask);
    gl.bindVertexArray(r.vao);
    const uniform = (name: string) => gl.getUniformLocation(r.mask, name);
    gl.uniformMatrix4fv(uniform('u_matrix'), false, this.localMatrix(args.defaultProjectionData.mainMatrix));
    // 1. Everything in shadow.
    gl.uniform2f(uniform('u_shift'), this.shift[0], this.shift[1]);
    gl.uniform1f(uniform('u_raise'), 0);
    gl.uniform1f(uniform('u_value'), 1);
    gl.drawArrays(gl.TRIANGLES, 0, this.vertices);
    // 2. Cut out the buildings as the basemap draws them: flat, or raised where it extrudes them.
    gl.uniform2f(uniform('u_shift'), 0, 0);
    gl.uniform1f(uniform('u_raise'), this.map!.getLayer('building-3d') ? 1 : 0);
    gl.uniform1f(uniform('u_value'), 0);
    gl.drawArrays(gl.TRIANGLES, 0, this.vertices);
    gl.bindVertexArray(null);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, r.msaaTarget);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, r.target);
    gl.blitFramebuffer(0, 0, r.width, r.height, 0, 0, r.width, r.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  render(gl: WebGL2RenderingContext | WebGLRenderingContext): void {
    const r = this.gl;
    if (!r || !r.width || !this.active || !(gl instanceof WebGL2RenderingContext)) return;
    // Fade in over half a zoom level.
    const opacity = this.opacity * Math.min(1, (this.map!.getZoom() - SHADOW_MIN_ZOOM) / 0.5);
    gl.useProgram(r.draw);
    gl.bindVertexArray(r.emptyVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, r.texture);
    gl.uniform1i(gl.getUniformLocation(r.draw, 'u_mask'), 0);
    gl.uniform1f(gl.getUniformLocation(r.draw, 'u_shadow'), opacity);
    gl.uniform4f(gl.getUniformLocation(r.draw, 'u_lit'), SUNLIT[0]!, SUNLIT[1]!, SUNLIT[2]!, this.dark ? opacity * 0.5 : 0);
    gl.disable(gl.DEPTH_TEST);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  /** Metres relative to the origin → clip space. Combined in 64 bit, as 32 bit is too coarse for whole-world units. */
  private localMatrix(m: ArrayLike<number>): Float32Array {
    const { x, y, unitsPerMetre: k } = this.origin;
    const out = new Float32Array(16);
    for (let i = 0; i < 4; i++) {
      out[i] = m[i]! * k;
      out[4 + i] = m[4 + i]! * k;
      out[8 + i] = m[8 + i]! * k;
      out[12 + i] = m[i]! * x + m[4 + i]! * y + m[12 + i]!;
    }
    return out;
  }
}

/** Shadows lie on the streets and below the labels (and below extruded buildings). */
export function shadowBeforeId(m: maplibregl.Map): string | undefined {
  const layers = m.getStyle().layers;
  const extruded = layers.find((l) => l.type === 'fill-extrusion');
  if (extruded) return extruded.id;
  let lastGround = -1;
  layers.forEach((l, i) => {
    if (l.type !== 'symbol' && 'source-layer' in l && ['building', 'transportation'].includes(l['source-layer'] ?? '')) lastGround = i;
  });
  return layers.slice(lastGround + 1).find((l) => l.type === 'symbol')?.id;
}
