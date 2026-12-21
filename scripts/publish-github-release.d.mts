export function parseRepoSlug(rawRepo: string | null | undefined): string | null;
export function normalizeTag(rawTag: string | null | undefined, version: string): string;
export function computeFileHashes(filePath: string): {
  size: number;
  sha256Hex: string;
  sha512Base64: string;
};
export function refreshReleaseChecksums(params: {
  releaseDir: string;
  version: string;
  releaseDateIso?: string;
}): {
  exeFiles: string[];
  setupName: string;
  setupInfo: { size: number; sha256Hex: string; sha512Base64: string };
  sha256SumsPath: string;
  latestYmlPath: string;
};
export function collectReleaseAssets(releaseDir: string): string[];
