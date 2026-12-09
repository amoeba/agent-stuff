import { spawn } from "node:child_process";

export async function git(cwd: string, args: string[], signal?: AbortSignal): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const proc = spawn("git", args, { cwd, shell: false, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    proc.stdout.on("data", d => { out += d; });
    proc.stderr.on("data", d => { err += d; });
    proc.on("close", code => {
      if (signal?.aborted) return reject(new Error("Aborted"));
      code === 0 ? resolve(Buffer.from(out)) : reject(new Error(`git ${args.join(" ")} failed: ${err.trim()}`));
    });
    proc.on("error", reject);
    signal?.addEventListener("abort", () => proc.kill("SIGTERM"), { once: true });
  });
}

export async function repoRoot(cwd: string): Promise<string> {
  try { return (await git(cwd, ["rev-parse", "--show-toplevel"])).toString().trim(); }
  catch { return cwd; }
}

export interface DiffScope {
  kind: "dirty" | "staged" | "branch" | "range";
  /** Base ref for branch/range scopes. */
  base?: string;
  /** Head ref for range scope (default "HEAD"). */
  head?: string;
}

/** Parse a "diff --git a/x b/y" header into repo-relative paths. */
export function parseChangedFiles(diff: string): string[] {
  const files: string[] = [];
  for (const line of diff.split("\n")) {
    if (!line.startsWith("diff --git ")) continue;
    const m = line.match(/^diff --git a\/(.+?) b\/(.+)$/);
    if (m) files.push(m[2]);
  }
  return files;
}

export async function diffFor(cwd: string, scope: DiffScope, signal?: AbortSignal): Promise<string> {
  if (scope.kind === "staged") return (await git(cwd, ["diff", "--cached"], signal)).toString();
  if (scope.kind === "dirty") {
    const [staged, unstaged] = await Promise.all([
      git(cwd, ["diff", "--cached"], signal).catch(() => Buffer.from("")),
      git(cwd, ["diff"], signal).catch(() => Buffer.from("")),
    ]);
    let untracked: string[] = [];
    try {
      untracked = (await git(cwd, ["ls-files", "--others", "--exclude-standard"], signal)).toString().split("\n").filter(Boolean);
    } catch { /* tolerate */ }
    const header = untracked.length ? `# untracked files (not diffed): ${untracked.join(", ")}\n` : "";
    return header + staged.toString() + unstaged.toString();
  }
  if (scope.kind === "branch") {
    const baseRef = scope.base ?? "origin/main";
    return (await git(cwd, ["diff", `${baseRef}...HEAD`], signal)).toString();
  }
  // range: BASE...HEAD (merge-base) or BASE HEAD when head given explicitly
  const head = scope.head ?? "HEAD";
  const base = scope.base;
  if (!base) throw new Error("Range scope requires a base ref");
  return (await git(cwd, ["diff", `${base}...${head}`], signal)).toString();
}
