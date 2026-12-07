/** Authored, simplified flags (no third-party asset). Used only as a visual convention for the language. */
export type FlagCode = 'br' | 'us';

export function flag(
  code: FlagCode,
  x: number,
  y: number,
  w: number,
  h: number,
  id: string,
): string {
  const clip = `<clipPath id="${id}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3"/></clipPath>`;
  const body = code === 'br' ? brazil(x, y, w, h) : unitedStates(x, y, w, h);
  return `${clip}<g clip-path="url(#${id})">${body}</g><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="none" stroke="#000" stroke-opacity=".28"/>`;
}

function brazil(x: number, y: number, w: number, h: number): string {
  const cx = x + w / 2;
  const cy = y + h / 2;
  return (
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#009b3a"/>` +
    `<polygon points="${cx},${y + h * 0.12} ${x + w * 0.9},${cy} ${cx},${y + h * 0.88} ${x + w * 0.1},${cy}" fill="#ffdf00"/>` +
    `<circle cx="${cx}" cy="${cy}" r="${h * 0.26}" fill="#002776"/>` +
    `<path d="M${cx - h * 0.25} ${cy - h * 0.04} Q${cx} ${cy - h * 0.14} ${cx + h * 0.25} ${cy + h * 0.06}" fill="none" stroke="#fff" stroke-width="${h * 0.07}"/>`
  );
}

function unitedStates(x: number, y: number, w: number, h: number): string {
  const sh = h / 13;
  const stripes = Array.from(
    { length: 13 },
    (_, i) =>
      `<rect x="${x}" y="${y + i * sh}" width="${w}" height="${sh + 0.2}" fill="${i % 2 ? '#fff' : '#b22234'}"/>`,
  ).join('');
  const cw = w * 0.42;
  const ch = sh * 7;
  const dots = Array.from({ length: 12 }, (_, i) => {
    const px = x + cw * (0.2 + 0.3 * (i % 3));
    const py = y + ch * (0.2 + 0.2 * Math.floor(i / 3));
    return `<circle cx="${px.toFixed(2)}" cy="${py.toFixed(2)}" r="${(h * 0.035).toFixed(2)}" fill="#fff"/>`;
  }).join('');
  return `${stripes}<rect x="${x}" y="${y}" width="${cw}" height="${ch}" fill="#3c3b6e"/>${dots}`;
}
