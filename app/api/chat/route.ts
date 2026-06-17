import { anthropic } from "@ai-sdk/anthropic";
import { streamText, tool } from "ai";
import { z } from "zod";
import {
  parseRepo,
  getDefaultBranch,
  getRepoTree,
  getFileContent,
} from "@/lib/github";

// Allow the agent up to 60s to read files and reason. Streaming keeps the
// connection alive well within Vercel's function limits.
export const maxDuration = 60;

export async function POST(req: Request) {
  const { messages, repo } = await req.json();

  if (!repo || typeof repo !== "string") {
    return new Response("Missing repo", { status: 400 });
  }

  let parsed;
  try {
    parsed = parseRepo(repo);
  } catch (e) {
    return new Response((e as Error).message, { status: 400 });
  }

  // Resolve the default branch once so both tools share it.
  let branch: string;
  try {
    branch = await getDefaultBranch(parsed);
  } catch (e) {
    return new Response((e as Error).message, { status: 502 });
  }

  const result = streamText({
    model: anthropic("claude-sonnet-4-6"),
    maxSteps: 12,
    system: `You are Repo Explainer, an agent that reads a real GitHub repository and explains it.

Repository: ${parsed.owner}/${parsed.name} (branch: ${branch})

How to work:
- Start by calling list_files to understand the project's structure.
- Read the files that matter for the question (entry points, configs, the modules named in the question). Prefer reading a handful of high-signal files over many.
- Ground every claim in what you actually read. When you reference code, cite the file path in backticks, e.g. \`src/index.ts\`.
- If something is not in the repo, say so plainly rather than guessing.
- Be concise and well-structured. Use short headings and bullet points. Open with a one-sentence answer, then the supporting detail.`,
    messages,
    tools: {
      list_files: tool({
        description:
          "List the repository's files as a recursive tree. Call this first to learn the structure. Returns paths and sizes; binary/vendored files are excluded.",
        parameters: z.object({
          subdirectory: z
            .string()
            .optional()
            .describe("Optional path prefix to filter to, e.g. 'src' or 'packages/core'."),
        }),
        execute: async ({ subdirectory }) => {
          const tree = await getRepoTree(parsed, branch);
          const files = tree
            .filter((e) => e.type === "blob")
            .filter((e) => (subdirectory ? e.path.startsWith(subdirectory) : true))
            .map((e) => e.path);
          return {
            count: files.length,
            files: files.slice(0, 600),
            truncated: files.length > 600,
          };
        },
      }),
      read_file: tool({
        description:
          "Read the full text of one file in the repository. Use the exact path returned by list_files.",
        parameters: z.object({
          path: z.string().describe("File path relative to the repo root, e.g. 'src/app.ts'."),
        }),
        execute: async ({ path }) => {
          try {
            return await getFileContent(parsed, path, branch);
          } catch (e) {
            return { path, error: (e as Error).message };
          }
        },
      }),
    },
  });

  return result.toDataStreamResponse();
}
