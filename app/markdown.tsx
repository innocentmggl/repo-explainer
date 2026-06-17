import { Fragment, type ReactNode } from "react";

// A small, dependency-free Markdown renderer covering the subset the agent
// emits: headings, lists, fenced + inline code, bold. Keeps the bundle lean
// and the prose styling fully under our control.

function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  // Split on `code` and **bold** while preserving the delimiters.
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  tokens.forEach((tok, i) => {
    const key = `${keyBase}-${i}`;
    if (/^`[^`]+`$/.test(tok)) {
      out.push(<code key={key}>{tok.slice(1, -1)}</code>);
    } else if (/^\*\*[^*]+\*\*$/.test(tok)) {
      out.push(<strong key={key}>{tok.slice(2, -2)}</strong>);
    } else if (tok) {
      out.push(<Fragment key={key}>{tok}</Fragment>);
    }
  });
  return out;
}

export function Markdown({ text }: { text: string }) {
  const lines = text.split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trimStart().startsWith("```")) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith("```")) {
        buf.push(lines[i]);
        i++;
      }
      i++; // closing fence
      blocks.push(
        <pre key={key++}>
          <code>{buf.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    // Headings
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      const level = h[1].length;
      const content = inline(h[2], `h${key}`);
      blocks.push(
        level <= 2 ? (
          <h2 key={key++}>{content}</h2>
        ) : (
          <h3 key={key++}>{content}</h3>
        ),
      );
      i++;
      continue;
    }

    // List group
    if (/^\s*[-*]\s+/.test(line)) {
      const items: ReactNode[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        const item = lines[i].replace(/^\s*[-*]\s+/, "");
        items.push(<li key={items.length}>{inline(item, `li${key}-${items.length}`)}</li>);
        i++;
      }
      blocks.push(<ul key={key++}>{items}</ul>);
      continue;
    }

    // Blank line
    if (line.trim() === "") {
      i++;
      continue;
    }

    // Paragraph (gather consecutive non-blank, non-special lines)
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^(#{1,3})\s/.test(lines[i]) &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !lines[i].trimStart().startsWith("```")
    ) {
      para.push(lines[i]);
      i++;
    }
    blocks.push(<p key={key++}>{inline(para.join(" "), `p${key}`)}</p>);
  }

  return <>{blocks}</>;
}
