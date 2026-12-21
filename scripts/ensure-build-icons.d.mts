export interface RgbaImage {
  width: number;
  height: number;
  rgba: Buffer;
}

export function decodeRgbaPng(buf: Buffer): RgbaImage;
export function resizeRgbaBilinear(src: RgbaImage, targetW: number, targetH: number): RgbaImage;
export function encodeRgbaPng(img: RgbaImage): Buffer;
export function buildIcoFromPngFrames(frames: Array<{ size: number; png: Buffer }>): Buffer;
export function ensureBuildIcons(rootDir: string): {
  iconPngPath: string;
  iconIcoPath: string;
  frameCount: number;
};
