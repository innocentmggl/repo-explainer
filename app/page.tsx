"use client";

import { useChat } from "@ai-sdk/react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Markdown } from "./markdown";

const EXAMPLES = [
  "vercel/next.js",
  "tailwindlabs/tailwindcss",
  "honojs/hono",
  "colinhacks/zod",
];

const QUESTIONS = [
  "What does this project do, and how is it structured?",
  "Walk me through the main entry point.",
  "What are the most important architectural decisions here?",
  "How would I add a new feature — where do I start?",
];

function bytes(n: number) {
  if (n < 1024) return `${n} b`;
  return `${(n / 1024).toFixed(1)} kb`;
}

type Invocation = {
  state: string;
  toolName: string;
  args?: { subdirectory?: string; path?: string };
  result?: {
    count?: number;
    files?: string[];
    content?: string;
    error?: string;
  };
};

function LogLine({ inv }: { inv: Invocation }) {
  const running = inv.state !== "result";
  let arg = "";
  let res = "running…";

  if (inv.toolName === "list_files") {
    arg = inv.args?.subdirectory ? `{ ${inv.args.subdirectory} }` : "{ * }";
    if (inv.result?.count != null) res = `${inv.result.count} files`;
  } else if (inv.toolName === "read_file") {
    arg = inv.args?.path ?? "";
    if (inv.result?.error) res = "No repository found at this URL";
    else if (inv.result?.content != null) res = bytes(inv.result.content.length);
  }

  return (
    <div className={`log-line${running ? " running" : ""}`}>
      <span className="arr">◢</span>
      <span className="name">{inv.toolName}</span>
      <span className="arg">{arg}</span>
      <span className="res">{running ? "▸ running" : `→ ${res}`}</span>
    </div>
  );
}

type RepoMeta = { branch: string; fileCount: number };

export default function Home() {
  const [repoInput, setRepoInput] = useState("");
  const [repo, setRepo] = useState<string | null>(null);
  const [repoMeta, setRepoMeta] = useState<RepoMeta | null>(null);
  const [checking, setChecking] = useState(false);
  const [repoError, setRepoError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const repoFieldRef = useRef<HTMLInputElement>(null);

  const {
    messages,
    input,
    handleInputChange,
    handleSubmit,
    append,
    isLoading,
    stop,
    error,
    setMessages,
  } = useChat({ api: "/api/chat", body: { repo } });

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function connect(value: string) {
    const v = value.trim();
    if (!v || checking) return;
    setRepoError(null);
    setChecking(true);
    setRepo(null);
    setRepoMeta(null);
    try {
      const res = await fetch(`/api/repo?repo=${encodeURIComponent(v)}`);
      const data = await res.json();
      if (!res.ok) {
        setRepoError(data.error ?? "Could not validate that repository.");
        return;
      }
      const full = `${data.owner}/${data.name}`;
      setRepo(full);
      setRepoInput(full);
      setRepoMeta({ branch: data.branch, fileCount: data.fileCount });
      setMessages([]);
    } catch {
      setRepoError("Network error while checking the repository.");
    } finally {
      setChecking(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!repo || !input.trim() || isLoading) return;
    handleSubmit(e, { body: { repo } });
  }

  function ask(q: string) {
    if (!repo) {
      repoFieldRef.current?.focus();
      return;
    }
    append({ role: "user", content: q }, { body: { repo } });
  }

  const empty = messages.length === 0;

  return (
    <main className="shell">
      <header className="topbar">
        <div className="wordmark">
          REPO<span className="slash">//</span>EXPLAINER
        </div>
        <div className="tick">an agent that reads code</div>
      </header>

      {/* repo connect bar */}
      <div className="connect">
        <form
          className="field"
          onSubmit={(e) => {
            e.preventDefault();
            connect(repoInput);
          }}
        >
          <span className="tick" style={{ color: "var(--lime-dim)" }}>
            repo
          </span>
          <input
            ref={repoFieldRef}
            value={repoInput}
            onChange={(e) => setRepoInput(e.target.value)}
            placeholder="owner/repo  ·  or paste a github.com URL"
            spellCheck={false}
            autoCapitalize="off"
            disabled={checking}
          />
        </form>
        <button
          className="btn btn-primary"
          onClick={() => connect(repoInput)}
          disabled={checking || !repoInput.trim()}
        >
          {checking ? "Checking…" : "▶ Analyze"}
        </button>
        {repo && repoMeta && (
          <span className="repo-chip">
            <span className="dot" /> {repo}
            <span style={{ color: "var(--lime-dim)" }}>
              · {repoMeta.branch} · {repoMeta.fileCount} files
            </span>
          </span>
        )}
      </div>

      {repoError && (
        <div className="banner" role="alert" style={{ marginTop: 12 }}>
          {repoError}
        </div>
      )}

      {/* transcript */}
      <section className="transcript">
        {empty ? (
          <div className="hero fade-in">
            <span className="tick">point the agent at any public repository</span>
            <h1>
              Understand a codebase by <em>watching it get read.</em>
            </h1>
            <p>
              Drop in a GitHub repo. The agent crawls the file tree, opens the
              files that matter, and explains the architecture — citing the real
              source as it goes.
            </p>

            {!repo ? (
              <>
                <div className="tick" style={{ marginTop: 28 }}>
                  try one
                </div>
                <div className="chips">
                  {EXAMPLES.map((r) => (
                    <button key={r} className="chip" onClick={() => connect(r)}>
                      <span className="k">›</span> {r}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div className="suggest">
                {QUESTIONS.map((q) => (
                  <button key={q} className="suggest-row" onClick={() => ask(q)}>
                    <span className="q-arr">→</span>
                    {q}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          messages.map((m) => {
            const invs = (m as { toolInvocations?: Invocation[] }).toolInvocations ?? [];
            if (m.role === "user") {
              return (
                <div key={m.id} className="turn-user fade-in">
                  <div className="bubble">{m.content}</div>
                </div>
              );
            }
            return (
              <div key={m.id} className="turn-agent fade-in">
                <div className="spine">
                  <span className="node" />
                </div>
                <div>
                  {invs.length > 0 && (
                    <div className="log">
                      <div className="log-head">
                        <span>crawl log</span>
                        <span>{invs.length} ops</span>
                      </div>
                      {invs.map((inv, i) => (
                        <LogLine key={i} inv={inv} />
                      ))}
                    </div>
                  )}
                  {m.content && (
                    <div className="prose">
                      <Markdown text={m.content} />
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {isLoading && (
          <div className="thinking" style={{ paddingLeft: 34 }}>
            <i /> <i /> <i /> reading the repository
          </div>
        )}

        {error && (
          <div className="banner">
            {/api key|api_key|unauthor|401|invalid_api/i.test(error.message)
              ? "The server can't authenticate with the model provider. Check the active provider's key (GROQ_API_KEY by default) in .env.local — or your Vercel project — and restart."
              : `Something went wrong: ${error.message}`}
          </div>
        )}

        <div ref={endRef} />
      </section>

      {/* composer */}
      <div className="composer">
        <form className="composer-inner" onSubmit={submit}>
          <textarea
            rows={1}
            value={input}
            onChange={handleInputChange}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit(e);
              }
            }}
            placeholder={
              repo ? `Ask about ${repo}…` : "Connect a repository above to begin"
            }
            disabled={!repo}
          />
          {isLoading ? (
            <button type="button" className="btn btn-ghost" onClick={stop}>
              ■ Stop
            </button>
          ) : (
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!repo || !input.trim()}
            >
              Send ↵
            </button>
          )}
        </form>
      </div>
    </main>
  );
}
