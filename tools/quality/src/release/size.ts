/**
 * Checks the size of the built game against the design's budgets.
 *
 * The limits come from "Budgets" in docs/design/technical-plan.md. The whole
 * game must stay under 400 MB, well inside GitHub Pages' limit of 1 GB for a
 * site. GitHub also refuses any single file over 100 MB.
 *
 * The other size budget, a first download under 60 MB, is measured where it
 * happens: the browser smoke test adds up what the page fetches before the
 * game is ready.
 */

const MB = 1024 * 1024;

export const SIZE_BUDGETS = {
  wholeGameBytes: 400 * MB,
  largestFileBytes: 100 * MB,
} as const;

export interface SizedFile {
  readonly path: string;
  readonly bytes: number;
}

export interface SizeReport {
  readonly totalBytes: number;
  readonly fileCount: number;
  /** The five largest files, largest first. */
  readonly largest: readonly SizedFile[];
  /** How much each top-level folder of the build holds, largest first. */
  readonly byFolder: readonly SizedFile[];
  readonly issues: readonly string[];
}

export function megabytes(bytes: number): string {
  return `${(bytes / MB).toFixed(bytes < 10 * MB ? 2 : 1)} MB`;
}

export function checkSize(files: readonly SizedFile[]): SizeReport {
  const totalBytes = files.reduce((sum, file) => sum + file.bytes, 0);
  const bySize = [...files].sort((a, b) => b.bytes - a.bytes || a.path.localeCompare(b.path));

  const folders = new Map<string, number>();
  for (const file of files) {
    const slash = file.path.indexOf('/');
    const folder = slash === -1 ? '(top level)' : file.path.slice(0, slash + 1);
    folders.set(folder, (folders.get(folder) ?? 0) + file.bytes);
  }

  const issues: string[] = [];
  if (totalBytes > SIZE_BUDGETS.wholeGameBytes) {
    issues.push(
      `The built game is ${megabytes(totalBytes)}. The budget for the whole game is ${megabytes(SIZE_BUDGETS.wholeGameBytes)}.`,
    );
  }
  for (const file of bySize) {
    if (file.bytes <= SIZE_BUDGETS.largestFileBytes) break;
    issues.push(
      `${file.path} is ${megabytes(file.bytes)}. GitHub refuses files over ${megabytes(SIZE_BUDGETS.largestFileBytes)}.`,
    );
  }

  return {
    totalBytes,
    fileCount: files.length,
    largest: bySize.slice(0, 5),
    byFolder: [...folders]
      .map(([path, bytes]) => ({ path, bytes }))
      .sort((a, b) => b.bytes - a.bytes || a.path.localeCompare(b.path)),
    issues,
  };
}
