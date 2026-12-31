// Small generated textures, made without a canvas.
import * as THREE from 'three';

type Pixel = (u: number, v: number, x: number, y: number) => readonly [r: number, g: number, b: number, a: number];

function texture(w: number, h: number, pixel: Pixel): THREE.DataTexture {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) data.set(pixel((x + 0.5) / w, (y + 0.5) / h, x, y), (y * w + x) * 4);
  }
  const t = new THREE.DataTexture(data, w, h);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** White spot that fades out softly: glows, snowflakes, spray, light pools. */
export const softSpot = () =>
  texture(64, 64, (u, v) => {
    const k = Math.max(0, 1 - Math.hypot(u - 0.5, v - 0.5) * 2);
    return [255, 255, 255, 255 * k * k * (3 - 2 * k)];
  });

/** Sun or moon with a halo around it. */
export const discWithHalo = () =>
  texture(256, 256, (u, v) => {
    const r = Math.hypot(u - 0.5, v - 0.5) * 2;
    const core = Math.min(1, Math.max(0, (0.27 - r) * 90));
    const halo = 0.5 * Math.max(0, 1 - r) ** 2.4;
    return [255, 255, 255, 255 * Math.max(core, halo)];
  });

/** Wall with 8 x 16 windows, some of them lit. Repeats in both directions. */
export function litWindows(random: () => number): THREE.DataTexture {
  const lit = [[255, 214, 140], [255, 190, 110], [255, 236, 200], [150, 214, 255], [255, 150, 200]] as const;
  const cells = Array.from({ length: 8 * 16 }, () => {
    const dark = random() > 0.46;
    return dark ? ([38, 40, 74] as const) : lit[Math.floor(random() * random() * lit.length)]!;
  });
  const t = texture(64, 128, (_u, _v, x, y) => {
    const cx = x % 8, cy = y % 8;
    const wall = cx < 1 || cx > 6 || cy < 2 || cy > 6;
    const [r, g, b] = wall ? [22, 22, 46] : cells[Math.floor(y / 8) * 8 + Math.floor(x / 8)]!;
    return [r!, g!, b!, 255];
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  return t;
}

/** What glossy paint and glass reflect: the sky, a horizon, and any bright signs. */
export function reflection(sky: (elevation: number) => THREE.Color, ground: string, lights: readonly string[]): THREE.DataTexture {
  const below = new THREE.Color(ground);
  const signs = lights.map((c) => new THREE.Color(c));
  const out = new THREE.Color();
  const t = texture(256, 128, (u, v) => {
    const elevation = (v - 0.5) * 180;
    const strip = Math.floor(u * 36);
    const sign = signs[strip % 9];
    // The bright band low above the horizon gives car bodies their shine.
    if (elevation < 0) out.copy(below);
    else out.copy(sky(elevation * 0.45));
    if (sign && elevation > 2 && elevation < 16 + ((strip * 7) % 30)) out.copy(sign);
    const { r, g, b } = out.clone().convertLinearToSRGB();
    return [r * 255, g * 255, b * 255, 255];
  });
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}
