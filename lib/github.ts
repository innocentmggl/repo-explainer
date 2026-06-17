// Thin wrapper around the GitHub REST API. Works unauthenticated (60 req/hr);
// set GITHUB_TOKEN to lift the limit to 5000 req/hr.

const API = "https://api.github.com";

export type Repo = { owner: string; name: string };

export type RepoErrorCode =
  | "parse"
  | "not_found"
  | "empty"
  | "rate_limit"
  | "auth"
  | "unknown";

/** A typed error so callers (and the UI) can react to *why* a repo failed. */
export class RepoError extends Error {
  code: RepoErrorCode;
  status?: number;
  constructor(code: RepoErrorCode, message: string, status?: number) {
    super(message);
    this.name = "RepoError";
    this.code = code;
    this.status = status;
  }
}

/** Maps a RepoError code to a sensible HTTP status for API responses. */
export function statusForCode(code: RepoErrorCode): number {
  switch (code) {
    case "parse":
      return 400;
    case "not_found":
      return 404;
    case "empty":
      return 422;
    case "rate_limit":
      return 429;
    case "auth":
      return 401;
    default:
      return 502;
  }
}

/** Accepts "owner/repo", a full github.com URL, or a .git clone URL. */
export function parseRepo(input: string): Repo {
  const cleaned = input.trim().replace(/\.git$/, "");
  const url = cleaned.match(/github\.com[/:]([^/]+)\/([^/?#]+)/);
  if (url) return { owner: url[1], name: url[2] };

  const short = cleaned.match(/^([^/\s]+)\/([^/\s]+)$/);
  if (short) return { owner: short[1], name: short[2] };

  throw new RepoError(
    "parse",
    `Could not read a repo from "${input}". Use "owner/repo" or a GitHub URL.`,
  );
}

function headers(): HeadersInit {
  const h: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "repo-explainer",
  };
  if (process.env.GITHUB_TOKEN) h.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return h;
}

async function gh(path: string) {
  const res = await fetch(`${API}${path}`, { headers: headers() });
  if (res.ok) return res;

  const body = await res.text().catch(() => "");

  if (res.status === 404) {
    throw new RepoError("not_found", "No repository found at this URL.", 404);
  }
  if (res.status === 401) {
    throw new RepoError("auth", "GitHub rejected the credentials — check GITHUB_TOKEN.", 401);
  }
  if (res.status === 403 || res.status === 429) {
    const limited =
      res.headers.get("x-ratelimit-remaining") === "0" || /rate limit/i.test(body);
    if (limited) {
      throw new RepoError(
        "rate_limit",
        "GitHub API rate limit reached. Set GITHUB_TOKEN to raise it from 60 to 5000 requests/hour.",
        res.status,
      );
    }
    throw new RepoError("auth", "GitHub denied the request (403).", 403);
  }
  // An empty repository returns 409 on the trees endpoint.
  if (res.status === 409) {
    throw new RepoError("empty", "This repository is empty — there's nothing to read yet.", 409);
  }
  throw new RepoError("unknown", `GitHub error ${res.status}: ${body.slice(0, 160)}`, res.status);
}

export async function getDefaultBranch(repo: Repo): Promise<string> {
  const res = await gh(`/repos/${repo.owner}/${repo.name}`);
  const data = await res.json();
  return data.default_branch ?? "main";
}

export type TreeEntry = { path: string; type: "blob" | "tree"; size?: number };

/** Full recursive file tree in a single call. Trimmed to keep the agent focused. */
export async function getRepoTree(repo: Repo, branch?: string): Promise<TreeEntry[]> {
  const ref = branch ?? (await getDefaultBranch(repo));
  const res = await gh(`/repos/${repo.owner}/${repo.name}/git/trees/${ref}?recursive=1`);
  const data = await res.json();
  const tree: TreeEntry[] = (data.tree ?? []).map((e: TreeEntry) => ({
    path: e.path,
    type: e.type,
    size: e.size,
  }));
  return tree.filter(
    (e) => !IGNORED.test(e.path) && !(e.type === "blob" && (e.size ?? 0) > 1_500_000),
  );
}

const IGNORED =
  /(^|\/)(node_modules|\.git|dist|build|\.next|out|vendor|target|\.venv|__pycache__)(\/|$)|\.(png|jpe?g|gif|webp|svg|ico|woff2?|ttf|eot|mp4|mov|zip|gz|lock|min\.js|map)$/i;

export type RepoInfo = { owner: string; name: string; branch: string; fileCount: number };

/**
 * Verify a repo is usable before the agent starts: it must exist, not be
 * empty, and contain at least one readable source file. Throws a typed
 * RepoError otherwise.
 */
export async function validateRepo(repo: Repo): Promise<RepoInfo> {
  const branch = await getDefaultBranch(repo); // throws not_found if the repo is missing

  let tree: TreeEntry[];
  try {
    tree = await getRepoTree(repo, branch);
  } catch (e) {
    // The repo exists (default branch resolved) but has no tree → it's empty.
    if (e instanceof RepoError && (e.code === "empty" || e.code === "not_found")) {
      throw new RepoError("empty", "This repository is empty — there's nothing to read yet.", 422);
    }
    throw e;
  }

  const fileCount = tree.filter((t) => t.type === "blob").length;
  if (fileCount === 0) {
    throw new RepoError("empty", "This repository has no readable source files.", 422);
  }

  return { owner: repo.owner, name: repo.name, branch, fileCount };
}

/** Read a single file, base64-decoded, capped so we never blow the context budget. */
export async function getFileContent(
  repo: Repo,
  path: string,
  branch?: string,
): Promise<{ path: string; content: string; truncated: boolean }> {
  const ref = branch ? `?ref=${branch}` : "";
  const res = await gh(`/repos/${repo.owner}/${repo.name}/contents/${encodeURIComponent(path).replace(/%2F/g, "/")}${ref}`);
  const data = await res.json();
  if (Array.isArray(data)) throw new Error(`"${path}" is a directory, not a file.`);
  if (data.encoding !== "base64") throw new Error(`Unsupported encoding for "${path}".`);

  const decoded = Buffer.from(data.content, "base64").toString("utf-8");
  const MAX = 40_000;
  return {
    path,
    content: decoded.slice(0, MAX),
    truncated: decoded.length > MAX,
  };
}
