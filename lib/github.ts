// Thin wrapper around the GitHub REST API. Works unauthenticated (60 req/hr);
// set GITHUB_TOKEN to lift the limit to 5000 req/hr.

const API = "https://api.github.com";

export type Repo = { owner: string; name: string };

/** Accepts "owner/repo", a full github.com URL, or a .git clone URL. */
export function parseRepo(input: string): Repo {
  const cleaned = input.trim().replace(/\.git$/, "");
  const url = cleaned.match(/github\.com[/:]([^/]+)\/([^/?#]+)/);
  if (url) return { owner: url[1], name: url[2] };

  const short = cleaned.match(/^([^/\s]+)\/([^/\s]+)$/);
  if (short) return { owner: short[1], name: short[2] };

  throw new Error(`Could not parse a repo from "${input}". Use "owner/repo" or a GitHub URL.`);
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
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`GitHub ${res.status} on ${path}: ${body.slice(0, 200)}`);
  }
  return res;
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
