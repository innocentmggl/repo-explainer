import { parseRepo, validateRepo, RepoError, statusForCode } from "@/lib/github";

// Lightweight pre-flight check: confirm a repo exists, isn't empty, and has
// readable files — before the user spends a turn on the agent. Hits only the
// GitHub API, so it needs no model key.
export async function GET(req: Request) {
  const input = new URL(req.url).searchParams.get("repo") ?? "";

  try {
    const info = await validateRepo(parseRepo(input));
    return Response.json(info);
  } catch (e) {
    if (e instanceof RepoError) {
      return Response.json({ error: e.message, code: e.code }, { status: statusForCode(e.code) });
    }
    return Response.json(
      { error: (e as Error).message, code: "unknown" },
      { status: 502 },
    );
  }
}
