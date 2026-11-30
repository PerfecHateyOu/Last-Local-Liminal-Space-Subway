import { STOPS } from '../constants';

const INK = '#17242c';
const PAPER = '#f4f1e6';
const ROUTE_GREEN = '#477e38';

export function paintRouteStrip(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  variant: 'normal' | 'extra' | 'color' = 'normal',
) {
  const names = STOPS.slice(1);
  if (variant === 'extra') names.splice(6, 0, 'Hollow St');
  const routeColor = variant === 'color' ? '#c65b24' : ROUTE_GREEN;
  ctx.save();
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, w, h * 0.26);

  const badgeX = h * 0.15;
  const headerY = h * 0.13;
  dot(ctx, badgeX, headerY, h * 0.105, routeColor);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${h * 0.14}px Arial, sans-serif`;
  ctx.fillText('G', badgeX, headerY);
  ctx.textAlign = 'left';
  ctx.fillText('CROSSTOWN', h * 0.32, headerY);
  ctx.textAlign = 'right';
  ctx.font = `bold ${h * 0.095}px Arial, sans-serif`;
  ctx.fillText('BROOKLYN  /  QUEENS', w - h * 0.12, headerY);

  const margin = h * 0.24;
  const step = (w - 2 * margin) / (names.length - 1);
  const lineY = h * 0.62;
  ctx.fillStyle = routeColor;
  ctx.fillRect(margin, lineY - h * 0.024, w - 2 * margin, h * 0.048);
  ctx.textAlign = 'center';
  ctx.font = `bold ${h * 0.105}px Arial, sans-serif`;
  names.forEach((name, i) => {
    const x = margin + i * step;
    const labelY = i % 2 === 0 ? h * 0.43 : h * 0.81;
    const labelWidth = i === 0 || i === names.length - 1 ? margin * 1.88 : step * 1.86;
    dot(ctx, x, lineY, h * 0.046, routeColor);
    dot(ctx, x, lineY, h * 0.027, PAPER);
    ctx.fillStyle = INK;
    ctx.fillText(name, x, labelY, labelWidth);
  });
  ctx.fillStyle = routeColor;
  ctx.fillRect(0, h * 0.95, w, h * 0.05);
  ctx.restore();
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

export function paintLedSign(ctx: CanvasRenderingContext2D, text: string) {
  const [line, ...words] = text.toUpperCase().trim().split(/\s+/);
  const destination = words.join(' ');
  ctx.save();
  ctx.fillStyle = '#10191c';
  ctx.fillRect(0, 0, 672, 74);
  ctx.fillStyle = '#45555a';
  ctx.fillRect(0, 0, 672, 3);
  ctx.fillRect(0, 71, 672, 3);
  const lineColor = line === '7' ? '#b67dc9' : line === 'L' ? '#c3c9cd' : '#9bd368';
  dot(ctx, 41, 37, 27, lineColor);
  ctx.fillStyle = '#151c1d';
  ctx.font = '900 38px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(line, 41, 39, 43);
  ctx.fillStyle = '#536365';
  ctx.fillRect(80, 14, 2, 46);
  ctx.fillStyle = '#ffe4a3';
  ctx.font = 'bold 45px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(destination, 97, 39, 555);
  ctx.restore();
}

export function paintCarLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  w: number,
  h: number,
  kind: 'warning' | 'fleet' | 'route',
) {
  ctx.fillStyle = kind === 'fleet' ? INK : PAPER;
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (kind === 'warning') {
    ctx.fillStyle = '#af352c';
    ctx.fillRect(0, 0, h, h);
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${h * 0.7}px Arial, sans-serif`;
    ctx.fillText('!', h * 0.5, h * 0.52);
    ctx.fillStyle = INK;
    ctx.font = `bold ${h * 0.59}px Arial, sans-serif`;
    ctx.fillText(text.toUpperCase(), (w + h) / 2, h * 0.53, w - h * 1.4);
  } else if (kind === 'fleet') {
    ctx.fillStyle = '#b5d3a4';
    ctx.fillRect(0, 0, w, h * 0.09);
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${h * 0.66}px monospace`;
    ctx.fillText(text, w / 2, h * 0.56, w * 0.86);
  } else {
    dot(ctx, w / 2, h / 2, h * 0.44, ROUTE_GREEN);
    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${h * 0.65}px Arial, sans-serif`;
    ctx.fillText(text, w / 2, h * 0.53);
  }
}
