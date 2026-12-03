/**
 * High-fidelity procedural textures and sprites for LAST LOCAL
 * Generates subway flooring, authentic NYC MTA advertising, G-train route strip maps,
 * station tile mosaics, warning tactile strips, and anomaly variants.
 */
import * as THREE from 'three';
import { AdDefinition, STOPS } from '../constants';

export interface RouteStationTheme {
  mosaicPrimary: string;
  mosaicAccent: string;
  mosaicDark: string;
  columnHex: number;
  lampHex: number;
  trimEmissiveHex: number;
  countdownLine: string;
  countdownDest: string;
}

export const ROUTE_STATION_THEMES: Record<'G' | 'L' | '7', RouteStationTheme> = {
  G: {
    mosaicPrimary: '#3f7a52',
    mosaicAccent: '#6cbe45',
    mosaicDark: '#1c241e',
    columnHex: 0x2d4838,
    lampHex: 0xfff5e0,
    trimEmissiveHex: 0x0c1a10,
    countdownLine: 'G',
    countdownDest: 'COURT SQ   2 MIN',
  },
  L: {
    mosaicPrimary: '#5e646a',
    mosaicAccent: '#a7a9ac',
    mosaicDark: '#1e2124',
    columnHex: 0x35393e,
    lampHex: 0xedf2f5,
    trimEmissiveHex: 0x101316,
    countdownLine: 'L',
    countdownDest: '8 AV       3 MIN',
  },
  7: {
    mosaicPrimary: '#6d3269',
    mosaicAccent: '#b933ad',
    mosaicDark: '#211521',
    columnHex: 0x3a2539,
    lampHex: 0xebd7b8,
    trimEmissiveHex: 0x180a17,
    countdownLine: '7',
    countdownDest: 'ECHO      -- MIN',
  },
};

/**
 * Canvas pixels per drawing unit for signs, ads and maps: the screen's pixel ratio, capped at 2×,
 * so text stays sharp on a phone or a retina laptop without doubling memory everywhere else.
 */
export const TEXT_SCALE = typeof window === 'undefined' ? 1 : Math.min(2, Math.max(1, window.devicePixelRatio || 1));

/** A canvas for text at TEXT_SCALE. Draw on it in logical units through `begin`. */
export function hiDpiCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(w * TEXT_SCALE);
  c.height = Math.round(h * TEXT_SCALE);
  c.dataset.scale = String(TEXT_SCALE);
  return c;
}

/** The context, scaled so drawing is in logical units, with the logical size. */
function begin(canvas: HTMLCanvasElement): { ctx: CanvasRenderingContext2D; w: number; h: number } {
  const k = Number(canvas.dataset.scale) || 1;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  return { ctx, w: canvas.width / k, h: canvas.height / k };
}

export class TextureGenerator {
  private aniso: number = 8;
  private cache = new Map<string, THREE.CanvasTexture>();

  constructor(maxAniso: number = 8) {
    this.aniso = maxAniso;
  }

  protected cached(key: string, build: () => THREE.CanvasTexture): THREE.CanvasTexture {
    const existing = this.cache.get(key);
    if (existing) return existing;
    const tex = build();
    this.cache.set(key, tex);
    return tex;
  }

  public dispose(): void {
    for (const tex of this.cache.values()) tex.dispose();
    this.cache.clear();
  }

  /**
   * A texture for a sign, ad or map: sRGB, full anisotropy, and trilinear mipmaps so the
   * lettering doesn't shimmer when seen at an angle down the car.
   */
  public textTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.aniso;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
  }

  /**
   * High-resolution speckled non-slip MTA rubber floor
   */
  public createFloorTexture(): THREE.CanvasTexture {
    const w = 512, h = 512;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    // Base dirty mottled grey vinyl
    ctx.fillStyle = '#5a5852';
    ctx.fillRect(0, 0, w, h);

    // Speckles (black, off-white, light ochre aggregate flecks)
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    for (let i = 0; i < data.length; i += 4) {
      const noise = (Math.random() - 0.5) * 24;
      data[i] = Math.min(255, Math.max(0, data[i] + noise));
      data[i + 1] = Math.min(255, Math.max(0, data[i + 1] + noise));
      data[i + 2] = Math.min(255, Math.max(0, data[i + 2] + noise));
    }
    ctx.putImageData(imgData, 0, 0);

    // Decorative speckled chips
    for (let i = 0; i < 4000; i++) {
      const rx = Math.random() * w;
      const ry = Math.random() * h;
      const randColor = Math.random();
      if (randColor < 0.35) {
        ctx.fillStyle = 'rgba(230, 226, 212, 0.45)';
      } else if (randColor < 0.7) {
        ctx.fillStyle = 'rgba(28, 29, 26, 0.5)';
      } else {
        ctx.fillStyle = 'rgba(180, 160, 130, 0.35)';
      }
      const s = 1.2 + Math.random() * 2.2;
      // Drawn again across the opposite edge when it straddles one, so the tiling has no seam.
      for (const ox of rx + s > w ? [0, -w] : [0]) for (const oy of ry + s > h ? [0, -h] : [0]) ctx.fillRect(rx + ox, ry + oy, s, s);
    }

    // Floor panel seam lines
    ctx.strokeStyle = 'rgba(30, 30, 26, 0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(8, 2);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.aniso;
    return tex;
  }

  /**
   * Yellow tactile warning strip at train doors
   */
  public createTactileStripTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#d89b18';
    ctx.fillRect(0, 0, 256, 64);

    // Raised bump dots
    for (let x = 8; x < 256; x += 16) {
      for (let y = 8; y < 64; y += 16) {
        ctx.fillStyle = '#eed638';
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#8a5c05';
        ctx.beginPath();
        ctx.arc(x + 1, y + 1, 4.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.aniso;
    return tex;
  }

  /**
   * Stainless steel brushed texture with horizontal micro-grain
   */
  public createBrushedSteelTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#b0b5b8';
    ctx.fillRect(0, 0, 256, 256);

    for (let y = 0; y < 256; y++) {
      const alpha = 0.04 + Math.random() * 0.12;
      const shade = Math.random() > 0.5 ? 255 : 40;
      ctx.fillStyle = `rgba(${shade},${shade},${shade},${alpha})`;
      ctx.fillRect(0, y, 256, 1);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 6);
    tex.anisotropy = this.aniso;
    return tex;
  }

  /**
   * Station mosaic subway tile texture
   */
  public createStationTileTexture(tileScaleX: number, tileScaleY: number): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#ede8d8';
    ctx.fillRect(0, 0, 256, 256);

    // Grout lines
    ctx.strokeStyle = '#9e9784';
    ctx.lineWidth = 2.5;

    const cols = 8;
    const rows = 16;
    const cw = 256 / cols;
    const rh = 256 / rows;

    for (let r = 0; r <= rows; r++) {
      const y = r * rh;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }

    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (cw / 2);
      for (let c = -1; c <= cols + 1; c++) {
        const x = c * cw + offset;
        ctx.beginPath();
        ctx.moveTo(x, r * rh);
        ctx.lineTo(x, (r + 1) * rh);
        ctx.stroke();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(tileScaleX, tileScaleY);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.aniso;
    return tex;
  }

  /**
   * Station Wall Name Plate Canvas Texture
   */
  public createStationSignTexture(stationName: string, routeId: 'G' | 'L' | '7' = 'G'): { texture: THREE.CanvasTexture; canvas: HTMLCanvasElement } {
    const canvas = hiDpiCanvas(512, 112);
    this.drawStationSign(canvas.getContext('2d')!, stationName, routeId);
    return { texture: this.textTexture(canvas), canvas };
  }

  /**
   * The station's name tablet. Names shrink to fit, but not below about 30px: a long name
   * ("Myrtle–Willoughby Avs") goes onto two lines instead, broken at a space or a dash.
   */
  public drawStationSign(ctx: CanvasRenderingContext2D, stationName: string, routeId: 'G' | 'L' | '7' = 'G') {
    const { w, h } = begin(ctx.canvas);
    const theme = ROUTE_STATION_THEMES[routeId] ?? ROUTE_STATION_THEMES.G;
    // NYC Subway Mosaic Plaque Border
    ctx.fillStyle = theme.mosaicDark;
    ctx.fillRect(0, 0, w, h);

    // Route-themed mosaic band border
    ctx.fillStyle = theme.mosaicPrimary;
    ctx.fillRect(6, 6, w - 12, h - 12);

    ctx.fillStyle = '#0f1411';
    ctx.fillRect(14, 14, w - 28, h - 28);
    // A 1px bevel inside the dark field: lit along the top, shadowed along the bottom.
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(15, 15, w - 30, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(15, h - 16, w - 30, 1);

    // Clean white station typography
    ctx.fillStyle = '#f5f4ed';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const maxW = 440;
    const font = (px: number) => {
      ctx.font = `800 ${px}px "Archivo", "Helvetica Neue", Arial, sans-serif`;
      if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${(px * 0.01).toFixed(2)}px`;
    };
    let size = 48;
    font(size);
    while (size > 30 && ctx.measureText(stationName).width > maxW) font((size -= 2));
    if (ctx.measureText(stationName).width <= maxW) {
      ctx.fillText(stationName, w / 2, h / 2);
      return;
    }
    // Two lines: break at the space or dash nearest the middle, keeping the dash on line one.
    const breaks = [...stationName.matchAll(/[ –-]/g)].map((m) => m.index!);
    const mid = stationName.length / 2;
    const at = breaks.length ? breaks.reduce((a, b) => (Math.abs(b - mid) < Math.abs(a - mid) ? b : a)) : -1;
    const lines = at < 0 ? [stationName] : [stationName.slice(0, stationName[at] === ' ' ? at : at + 1).trim(), stationName.slice(at + 1).trim()];
    size = 34;
    font(size);
    while (size > 18 && Math.max(...lines.map((l) => ctx.measureText(l).width)) > maxW) font((size -= 2));
    const lh = size * 1.02;
    lines.forEach((l, i) => ctx.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * lh));
  }

  /**
   * Window decals (sticker / mystery water stain)
   */
  public createDecalTexture(kind: 'sticker' | 'stain'): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    if (kind === 'sticker') {
      // Vintage NYC subway warning or retro smiley sticker
      ctx.fillStyle = '#f5cc1b';
      ctx.beginPath();
      ctx.arc(128, 128, 112, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#181818';
      ctx.beginPath();
      ctx.arc(92, 100, 14, 0, Math.PI * 2);
      ctx.arc(164, 100, 14, 0, Math.PI * 2);
      ctx.fill();

      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#181818';
      ctx.beginPath();
      ctx.arc(128, 138, 52, 0.3, Math.PI - 0.3);
      ctx.stroke();

      // Border ring
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(128, 128, 114, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // Condensation / grime drip stain
      const grad = ctx.createRadialGradient(128, 128, 8, 128, 128, 118);
      grad.addColorStop(0, 'rgba(120, 95, 60, 0.88)');
      grad.addColorStop(0.5, 'rgba(100, 80, 50, 0.45)');
      grad.addColorStop(0.85, 'rgba(80, 65, 40, 0.15)');
      grad.addColorStop(1, 'rgba(60, 50, 30, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 256);

      // Organic drip lines
      ctx.strokeStyle = 'rgba(110, 85, 55, 0.5)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(120, 128);
      ctx.bezierCurveTo(122, 180, 114, 210, 118, 240);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.aniso;
    return tex;
  }

  /**
   * Draw high-craft subway ad with authentic logo and layout
   */
  public drawAdOnCanvas(canvas: HTMLCanvasElement, def: AdDefinition, headline: string, overrideBg?: string) {
    const { ctx, w, h } = begin(canvas);

    const bg = overrideBg || def.bg;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Left accent bar
    ctx.fillStyle = def.ac;
    ctx.fillRect(0, 0, 26, h);

    // Inner subtle card border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 2;
    ctx.strokeRect(32, 10, w - 44, h - 20);

    // Graphic emblem based on brand
    ctx.save();
    ctx.translate(w - 74, 52);
    this.drawBrandLogo(ctx, def.logoType || 'bank', def.ac, def.fg);
    ctx.restore();

    // Bold, punchy headline
    ctx.fillStyle = def.fg;
    ctx.textBaseline = 'alphabetic';
    ctx.font = '800 60px "Archivo", "Arial Narrow", Arial, sans-serif';
    // One inner margin all round: text starts 20px inside the card border (x 32) and stops 20px
    // inside its right edge (w - 12), or short of the logo for the headline.
    const left = 52;
    const right = w - 32;
    ctx.fillText(headline, left, 88, right - left - 110);

    // Tagline / subhead
    ctx.globalAlpha = 0.9;
    ctx.font = '600 28px "Archivo", Arial, sans-serif';
    ctx.fillText(def.sub, left, 136, right - left);

    // Fine print / NYC contact info
    ctx.globalAlpha = 0.72;
    ctx.font = '500 20px "Archivo", Arial, sans-serif';
    ctx.fillText(def.fine, left, 170, right - left);

    ctx.globalAlpha = 1.0;
  }

  private drawBrandLogo(ctx: CanvasRenderingContext2D, type: string, ac: string, fg: string) {
    ctx.strokeStyle = ac;
    ctx.fillStyle = ac;
    ctx.lineWidth = 3;

    switch (type) {
      case 'bank':
        // Classical bank vault / column pediment
        ctx.beginPath();
        ctx.moveTo(-20, -10);
        ctx.lineTo(0, -26);
        ctx.lineTo(20, -10);
        ctx.closePath();
        ctx.stroke();
        [-12, -4, 4, 12].forEach((x) => {
          ctx.fillRect(x - 1.5, -8, 3, 24);
        });
        ctx.fillRect(-22, 16, 44, 4);
        break;
      case 'tooth':
        // Stylized tooth
        ctx.beginPath();
        ctx.arc(-8, -12, 10, Math.PI, 0);
        ctx.arc(8, -12, 10, Math.PI, 0);
        ctx.bezierCurveTo(18, 10, 8, 24, 6, 26);
        ctx.lineTo(0, 8);
        ctx.lineTo(-6, 26);
        ctx.bezierCurveTo(-8, 24, -18, 10, -18, -12);
        ctx.fill();
        break;
      case 'bed':
        // Crescent moon & mattress star
        ctx.beginPath();
        ctx.arc(0, 0, 18, 0.4, Math.PI * 1.5);
        ctx.arc(-6, -4, 14, Math.PI * 1.5, 0.4, true);
        ctx.fill();
        ctx.fillRect(10, 8, 4, 4);
        break;
      case 'wrench':
        // Gear & wrench
        ctx.beginPath();
        ctx.arc(0, 0, 16, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, 6, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 'courtesy':
        // Friendly passenger figure silhouette
        ctx.beginPath();
        ctx.arc(0, -14, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.roundRect(-12, -4, 24, 28, 4);
        ctx.fill();
        break;
      case 'diner':
        // Steaming diner mug
        ctx.beginPath();
        ctx.roundRect(-12, -8, 20, 26, 3);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(8, 2, 6, -Math.PI / 2, Math.PI / 2);
        ctx.stroke();
        break;
      case 'tax':
        // Government ledger badge
        ctx.strokeRect(-14, -18, 28, 36);
        ctx.beginPath();
        ctx.moveTo(-8, -6);
        ctx.lineTo(8, -6);
        ctx.moveTo(-8, 4);
        ctx.lineTo(8, 4);
        ctx.stroke();
        break;
      case 'cross':
        // Medical cross
        ctx.fillRect(-6, -18, 12, 36);
        ctx.fillRect(-18, -6, 36, 12);
        break;
      case 'book':
        // Open book
        ctx.beginPath();
        ctx.moveTo(0, 14);
        ctx.bezierCurveTo(-12, 6, -20, 12, -22, -10);
        ctx.lineTo(0, -6);
        ctx.lineTo(22, -10);
        ctx.bezierCurveTo(20, 12, 12, 6, 0, 14);
        ctx.fill();
        break;
      default:
        ctx.beginPath();
        ctx.arc(0, 0, 16, 0, Math.PI * 2);
        ctx.stroke();
        break;
    }
  }

  /**
   * Route Strip Map: G Train Brooklyn to Queens
   */
  public drawRouteMap(canvas: HTMLCanvasElement, variant: 'normal' | 'extra' | 'color' = 'normal') {
    const { ctx, w, h } = begin(canvas);

    // Header background
    ctx.fillStyle = '#f6f4eb';
    ctx.fillRect(0, 0, w, h);

    // G train bullet icon
    ctx.fillStyle = variant === 'color' ? '#e07a2e' : '#6cbe45';
    ctx.beginPath();
    ctx.arc(36, 36, 20, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 24px "Archivo", "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('G', 36, 37);

    // Direction subtitle
    ctx.fillStyle = '#1c1f1a';
    ctx.textAlign = 'left';
    ctx.font = '700 20px "Archivo", Arial, sans-serif';
    ctx.fillText('Church Av-bound   ⟷   Court Sq-bound', 70, 36);

    // Stops list
    const names = STOPS.slice(1);
    if (variant === 'extra') {
      names.splice(6, 0, 'Hollow St');
    }

    const n = names.length;
    const startX = 40;
    const endX = w - 40;
    const step = (endX - startX) / (n - 1);
    const lineY = 96;

    // Main route track line
    ctx.strokeStyle = variant === 'color' ? '#e07a2e' : '#6cbe45';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(startX, lineY);
    ctx.lineTo(endX, lineY);
    ctx.stroke();

    // Station nodes and slanted text
    names.forEach((name, i) => {
      const px = startX + i * step;

      // Outer circle
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(px, lineY, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1b1d18';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Slanted label
      ctx.save();
      ctx.translate(px + 4, lineY + 14);
      ctx.rotate(0.58);
      ctx.fillStyle = '#1b1d18';
      ctx.font = '600 13px "Archivo", Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(name, 0, 0);
      ctx.restore();
    });
  }
  /**
   * Subtle near-white cloth grain for passenger clothing. It multiplies the material
   * colour, so one shared texture gives every outfit a worn, woven look.
   */
  public createClothGrainTexture(): THREE.CanvasTexture {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // Base noise plus a faint weave every other row and column.
        let v = 232 + Math.random() * 23;
        if (y % 2 === 0) v -= 6;
        if (x % 2 === 0) v -= 4;
        const i = (y * size + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.max(0, Math.min(255, v));
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    // A few soft wear patches.
    for (let k = 0; k < 5; k++) {
      ctx.fillStyle = `rgba(0,0,0,${0.03 + Math.random() * 0.04})`;
      ctx.beginPath();
      ctx.arc(Math.random() * size, Math.random() * size, 4 + Math.random() * 8, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.aniso;
    return tex;
  }

  /**
   * Enamel cab partition placard: "AUTHORIZED PERSONNEL ONLY".
   */
  public createCabSignTexture(): THREE.CanvasTexture {
    return this.cached('cab-sign', () => {
      const canvas = hiDpiCanvas(320, 128);
      const { ctx, w, h } = begin(canvas);

      ctx.fillStyle = '#181a18';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#d6d2c4';
      ctx.lineWidth = 4;
      ctx.strokeRect(5, 5, w - 10, h - 10);

      // Muted NYC transit crimson header bar
      ctx.fillStyle = '#8b2924';
      ctx.fillRect(10, 10, w - 20, 34);
      ctx.fillStyle = '#f2efe4';
      ctx.font = '800 18px "Archivo", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('NOTICE', w / 2, 28);

      ctx.fillStyle = '#ebe6d6';
      ctx.font = '800 20px "Archivo", Arial, sans-serif';
      ctx.fillText('AUTHORIZED', w / 2, 68);
      ctx.fillText('PERSONNEL ONLY', w / 2, 92);

      ctx.fillStyle = '#9aa09a';
      ctx.font = '600 10px "Archivo", Arial, sans-serif';
      ctx.fillText('OPERATING CAB — KEEP DOOR LOCKED', w / 2, 112);

      // Corner rivets
      ctx.fillStyle = '#8e928e';
      for (const rx of [14, w - 14]) {
        for (const ry of [14, h - 14]) {
          ctx.beginPath();
          ctx.arc(rx, ry, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      return this.textTexture(canvas);
    });
  }

  /**
   * Stylized NYC R-car operator console instrument face with air-brake dials,
   * speedometer, and dim warm/green/amber indicator pilot lamps (no dynamic light needed).
   */
  public createCabConsoleTexture(): THREE.CanvasTexture {
    return this.cached('cab-console', () => {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 192;
      const ctx = canvas.getContext('2d')!;

      // Weathered charcoal steel console housing
      ctx.fillStyle = '#191c1a';
      ctx.fillRect(0, 0, 512, 192);
      ctx.strokeStyle = '#363b38';
      ctx.lineWidth = 4;
      ctx.strokeRect(6, 6, 500, 180);

      // Three analog subway pressure / speed gauges
      const dials = [
        { cx: 92, label: 'MAIN RES', needle: -0.7, tint: '#d9a441' },
        { cx: 212, label: 'BRAKE CYL', needle: 0.4, tint: '#d4583c' },
        { cx: 332, label: 'MPH', needle: -0.25, tint: '#95c48c' },
      ];
      for (const d of dials) {
        ctx.fillStyle = '#0d100e';
        ctx.beginPath();
        ctx.arc(d.cx, 96, 44, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#5d635f';
        ctx.lineWidth = 3;
        ctx.stroke();

        // Warm backlit dial face
        ctx.fillStyle = '#20261e';
        ctx.beginPath();
        ctx.arc(d.cx, 96, 37, 0, Math.PI * 2);
        ctx.fill();

        // Tick marks
        ctx.strokeStyle = '#b9c2a8';
        ctx.lineWidth = 1.5;
        for (let a = -2.2; a <= 2.2; a += 0.44) {
          ctx.beginPath();
          ctx.moveTo(d.cx + Math.cos(a - Math.PI / 2) * 26, 96 + Math.sin(a - Math.PI / 2) * 26);
          ctx.lineTo(d.cx + Math.cos(a - Math.PI / 2) * 34, 96 + Math.sin(a - Math.PI / 2) * 34);
          ctx.stroke();
        }

        // Glowing needle
        ctx.strokeStyle = d.tint;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(d.cx, 96);
        ctx.lineTo(d.cx + Math.cos(d.needle - Math.PI / 2) * 29, 96 + Math.sin(d.needle - Math.PI / 2) * 29);
        ctx.stroke();

        ctx.fillStyle = '#cfd4c8';
        ctx.font = '700 11px "Archivo", Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(d.label, d.cx, 158);
      }

      // Pilot indicator lamps (door closed, propulsion, brake, ATC)
      const lamps = [
        { x: 422, y: 54, color: '#6cbe45', text: 'DOORS' },
        { x: 468, y: 54, color: '#e2a738', text: 'PROP' },
        { x: 422, y: 112, color: '#c43e2d', text: 'BRK' },
        { x: 468, y: 112, color: '#4c90b8', text: 'ATC' },
      ];
      for (const lamp of lamps) {
        ctx.fillStyle = lamp.color;
        ctx.beginPath();
        ctx.arc(lamp.x, lamp.y, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#4e5450';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#aeb5ab';
        ctx.font = '700 9px "Archivo", Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(lamp.text, lamp.x, lamp.y + 20);
      }

      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = this.aniso;
      return tex;
    });
  }

  /**
   * Decorative stainless-steel passenger intercom faceplate mounted near bulkheads.
   */
  public createIntercomTexture(): THREE.CanvasTexture {
    return this.cached('intercom-plate', () => {
      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = 256;
      const ctx = canvas.getContext('2d')!;

      ctx.fillStyle = '#9ca19d';
      ctx.fillRect(0, 0, 160, 256);
      ctx.strokeStyle = '#3b403d';
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, 154, 250);

      // Header band
      ctx.fillStyle = '#1d221f';
      ctx.fillRect(14, 16, 132, 34);
      ctx.fillStyle = '#ece8da';
      ctx.font = '800 13px "Archivo", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('INTERCOM', 80, 33);

      // Perforated speaker grille
      ctx.fillStyle = '#202422';
      for (let row = 0; row < 6; row++) {
        for (let col = 0; col < 7; col++) {
          ctx.beginPath();
          ctx.arc(32 + col * 16, 72 + row * 13, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Push-to-talk red button bezel
      ctx.fillStyle = '#2a2e2b';
      ctx.beginPath();
      ctx.arc(80, 184, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#a83328';
      ctx.beginPath();
      ctx.arc(80, 184, 17, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#222623';
      ctx.font = '700 10px "Archivo", Arial, sans-serif';
      ctx.fillText('PRESS TO SPEAK', 80, 228);

      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = this.aniso;
      return tex;
    });
  }

  /**
   * Decorative red NYC subway emergency brake housing faceplate.
   */
  public createEmergencyBoxTexture(): THREE.CanvasTexture {
    return this.cached('emergency-box', () => {
      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = 256;
      const ctx = canvas.getContext('2d')!;

      ctx.fillStyle = '#7e241d';
      ctx.fillRect(0, 0, 160, 256);
      ctx.strokeStyle = '#2b1210';
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, 154, 250);

      // Inner instruction plate
      ctx.fillStyle = '#e7e1cf';
      ctx.fillRect(16, 18, 128, 92);
      ctx.fillStyle = '#7e241d';
      ctx.font = '800 15px "Archivo", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('EMERGENCY', 80, 44);
      ctx.fillText('BRAKE', 80, 64);
      ctx.fillStyle = '#232422';
      ctx.font = '700 10px "Archivo", Arial, sans-serif';
      ctx.fillText('PULL ONLY IN', 80, 86);
      ctx.fillText('EXTREME DANGER', 80, 99);

      // Recessed cord handle window
      ctx.fillStyle = '#231614';
      ctx.fillRect(30, 126, 100, 108);
      ctx.strokeStyle = '#b9483b';
      ctx.lineWidth = 3;
      ctx.strokeRect(30, 126, 100, 108);
      ctx.fillStyle = '#c43a2b';
      ctx.fillRect(72, 134, 16, 62);
      ctx.beginPath();
      ctx.arc(80, 204, 16, 0, Math.PI * 2);
      ctx.fill();

      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = this.aniso;
      return tex;
    });
  }

  /**
   * Ribbed dark aluminum doorway threshold tread plate.
   */
  public createDoorTreadTexture(): THREE.CanvasTexture {
    return this.cached('door-tread', () => {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 64;
      const ctx = canvas.getContext('2d')!;

      ctx.fillStyle = '#5c605d';
      ctx.fillRect(0, 0, 256, 64);

      // Longitudinal traction grooves + grime contrast
      for (let y = 4; y < 64; y += 8) {
        ctx.fillStyle = '#7d827e';
        ctx.fillRect(0, y, 256, 3);
        ctx.fillStyle = '#2b2e2c';
        ctx.fillRect(0, y + 3, 256, 2);
      }

      // Subtle diamond cross-hatch ribs
      ctx.strokeStyle = 'rgba(220, 224, 218, 0.25)';
      ctx.lineWidth = 1.5;
      for (let x = 0; x < 256; x += 16) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + 12, 64);
        ctx.stroke();
      }

      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.repeat.set(3, 1);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = this.aniso;
      return tex;
    });
  }

  /**
   * Route-themed NYC subway mosaic frieze band tiled along the station upper wall.
   */
  public createStationMosaicBandTexture(routeId: 'G' | 'L' | '7'): THREE.CanvasTexture {
    return this.cached(`station-mosaic-${routeId}`, () => {
      const theme = ROUTE_STATION_THEMES[routeId] ?? ROUTE_STATION_THEMES.G;
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 64;
      const ctx = canvas.getContext('2d')!;

      ctx.fillStyle = theme.mosaicDark;
      ctx.fillRect(0, 0, 256, 64);

      ctx.fillStyle = theme.mosaicPrimary;
      ctx.fillRect(0, 8, 256, 48);

      // Tiny ceramic mosaic tile grid + subtle geometric accent diamonds
      const cell = 8;
      for (let y = 8; y < 56; y += cell) {
        for (let x = 0; x < 256; x += cell) {
          const isAccent =
            (y === 16 || y === 40) && ((x / cell) % 4 === 0)
            || (y === 24 || y === 32) && ((x / cell) % 4 === 2);
          ctx.fillStyle = isAccent ? theme.mosaicAccent : theme.mosaicPrimary;
          ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
        }
      }

      // Cream top/bottom trim border tiles
      ctx.fillStyle = '#d9d3c0';
      ctx.fillRect(0, 4, 256, 3);
      ctx.fillRect(0, 57, 256, 3);

      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.repeat.set(36, 1);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = this.aniso;
      return tex;
    });
  }

  /**
   * Classic NYC black-and-white overhead platform EXIT sign.
   */
  public createStationExitSignTexture(): THREE.CanvasTexture {
    return this.cached('station-exit-sign', () => {
      const canvas = hiDpiCanvas(256, 72);
      const { ctx, w, h } = begin(canvas);

      ctx.fillStyle = '#111312';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#f2efe4';
      ctx.fillRect(0, 0, w, 4);

      ctx.fillStyle = '#f2efe4';
      ctx.font = '800 30px "Archivo", "Helvetica Neue", Arial, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('EXIT', 22, h / 2 + 2);

      // Clean upward-right arrow
      ctx.strokeStyle = '#f2efe4';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(w - 58, h / 2 + 12);
      ctx.lineTo(w - 28, h / 2 - 12);
      ctx.moveTo(w - 48, h / 2 - 12);
      ctx.lineTo(w - 28, h / 2 - 12);
      ctx.lineTo(w - 28, h / 2 + 8);
      ctx.stroke();

      return this.textTexture(canvas);
    });
  }

  /**
   * Stylized overhead NYC LED station countdown display, themed by route line.
   */
  public createCountdownClockTexture(routeId: 'G' | 'L' | '7'): THREE.CanvasTexture {
    return this.cached(`station-countdown-${routeId}`, () => {
      const theme = ROUTE_STATION_THEMES[routeId] ?? ROUTE_STATION_THEMES.G;
      const canvas = hiDpiCanvas(320, 96);
      const { ctx, w, h } = begin(canvas);

      ctx.fillStyle = '#101210';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#383d39';
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, w - 4, h - 4);

      // Line bullet circle
      ctx.fillStyle = theme.mosaicAccent;
      ctx.beginPath();
      ctx.arc(34, 34, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = routeId === '7' ? '#ffffff' : '#0c0d0c';
      ctx.font = '800 18px "Archivo", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(theme.countdownLine, 34, 35);

      // Amber-green dot-matrix readout
      ctx.fillStyle = '#e5a83c';
      ctx.font = '700 18px "Courier New", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(theme.countdownDest, 60, 35);

      ctx.fillStyle = '#7fbf5a';
      ctx.font = '700 14px "Courier New", monospace';
      ctx.fillText(routeId === '7' ? '2. NO SERVICE' : '2. LOCAL      9 MIN', 22, 70);

      return this.textTexture(canvas);
    });
  }

  /**
   * Weathered dark NYC subterranean tunnel wall texture (poured concrete, soot streaks, expansion seams).
   */
  public createTunnelWallTexture(): THREE.CanvasTexture {
    return this.cached('tunnel-wall-concrete', () => {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 256;
      const ctx = canvas.getContext('2d')!;

      ctx.fillStyle = '#191b19';
      ctx.fillRect(0, 0, 256, 256);

      // Horizontal concrete form-board bands
      for (let y = 0; y < 256; y += 32) {
        ctx.fillStyle = y % 64 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.16)';
        ctx.fillRect(0, y, 256, 30);
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.fillRect(0, y + 30, 256, 2);
      }

      // Vertical expansion joint & damp soot stains
      ctx.fillStyle = 'rgba(8, 9, 8, 0.55)';
      ctx.fillRect(126, 0, 4, 256);
      for (let i = 0; i < 14; i++) {
        const sx = (i * 23) % 248;
        const sh = 60 + ((i * 37) % 140);
        ctx.fillStyle = 'rgba(38, 42, 37, 0.28)';
        ctx.fillRect(sx, 0, 6 + (i % 5), sh);
      }

      // Subtle weathered yellow-ochre tunnel marker stripe near mid-height
      ctx.fillStyle = 'rgba(130, 118, 86, 0.14)';
      ctx.fillRect(0, 134, 256, 10);

      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.repeat.set(48, 1);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = this.aniso;
      return tex;
    });
  }
}
