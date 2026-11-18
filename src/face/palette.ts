// 캐릭터 화풍에 맞춘 색 목록. 사진에서 뽑은 색은 가장 가까운 색으로 맞춘다 (조명에 따라 칙칙해지는 것을 막고 화풍을 통일)
export const SKIN_TONES = ['#f7dcc8', '#f0c6a6', '#e3ae87', '#cc9068', '#ad714c', '#8c5739', '#6c3f28', '#4b2b1c'];
export const HAIR_COLORS = ['#151112', '#2c1e17', '#4b3021', '#7b5533', '#b98a4f', '#dcbb7c', '#8e321d', '#9b9b9b', '#ebebeb'];

const hexRgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/** 가장 가까운 색 (밝기 차이를 더 크게 본다) */
export function nearest(rgb: number[], palette: string[]): string {
  let best = palette[0], bd = Infinity;
  for (const c of palette) {
    const [r, g, b] = hexRgb(c);
    const dl = (0.299 * (r - rgb[0]) + 0.587 * (g - rgb[1]) + 0.114 * (b - rgb[2])) * 2;
    const d = dl * dl + (r - rgb[0]) ** 2 + (g - rgb[1]) ** 2 + (b - rgb[2]) ** 2;
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}

export function mixHex(a: string, b: string, t: number): string {
  const A = hexRgb(a), B = hexRgb(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
