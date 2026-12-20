// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D5)
// Lazy chunk only. No dangerouslySetInnerHTML: every node becomes a React
// element or literal text.

import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type {
  Definition,
  Heading,
  List,
  ListItem,
  Nodes,
  Paragraph,
  PhrasingContent,
  Root,
  RootContent,
  Table,
} from "mdast";
import { notePath } from "../../engine/routes";
import { Highlight } from "../../components/Highlight";
import { NoteImage } from "../../components/NoteImage";
import { RemoteImage } from "../../components/RemoteImage";
import {
  LINK_UNAVAILABLE,
  LINK_UNSUPPORTED,
  classifyImage,
  classifyLink,
} from "../linkPolicy";

export interface RenderContext {
  /** The Markdown the tree was parsed from, for nodes shown as written. */
  source: string;
  query: string;
  softBreaks: "br" | "space";
  /** Added to a heading's depth, so a body H1 sits under the page's title. */
  headingOffset: number;
  definitions: Map<string, Definition>;
  resolveDocument: (path: string) => string | null;
  readAsset?: (path: string) => Promise<Blob | null>;
  /** Skip the first top-level H1: it is already the title. */
  omitFirstHeading: boolean;
  /** Shared across the segments of one document. */
  state: { lastBreak: number; omitted: boolean };
}

const MARKER = /^\s*\[(\d{1,4})\]\s*$/;
const HEADINGS = ["h1", "h2", "h3", "h4", "h5", "h6"] as const;

const sourceOf = (node: Nodes, ctx: RenderContext): string => {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  return start === undefined || end === undefined
    ? ""
    : ctx.source.slice(start, end);
};

export const collectDefinitions = (tree: Root): Map<string, Definition> => {
  const found = new Map<string, Definition>();
  const walk = (node: Nodes) => {
    if (node.type === "definition") {
      if (!found.has(node.identifier)) found.set(node.identifier, node);
      return;
    }
    if ("children" in node) for (const child of node.children) walk(child);
  };
  walk(tree);
  return found;
};

const text = (value: string, ctx: RenderContext, key: string): ReactNode[] =>
  value.split("\n").flatMap((line, i) => {
    const parts: ReactNode[] = [];
    if (i > 0)
      parts.push(ctx.softBreaks === "br" ? <br key={`${key}-br${i}`} /> : " ");
    if (line !== "")
      parts.push(
        ctx.query === "" ? (
          line
        ) : (
          <Highlight key={`${key}-t${i}`} text={line} query={ctx.query} />
        ),
      );
    return parts;
  });

const link = (
  url: string,
  title: string | null | undefined,
  children: ReactNode,
  ctx: RenderContext,
  key: string,
): ReactNode => {
  const target = classifyLink(url);
  if (target.kind === "external")
    return (
      <a
        key={key}
        href={target.href}
        title={title ?? undefined}
        target="_blank"
        rel="noopener noreferrer"
      >
        {children}
      </a>
    );
  if (target.kind === "document") {
    const id = ctx.resolveDocument(target.path);
    if (id !== null)
      return (
        <Link key={key} to={notePath(id)} title={title ?? undefined}>
          {children}
        </Link>
      );
  }
  return (
    <span
      key={key}
      className="md-link-inert"
      title={target.kind === "refused" ? LINK_UNSUPPORTED : LINK_UNAVAILABLE}
    >
      {children}
    </span>
  );
};

const image = (
  url: string,
  alt: string,
  ctx: RenderContext,
  key: string,
  block: boolean,
): ReactNode => {
  const target = classifyImage(url);
  if (target.kind === "remote")
    return (
      <RemoteImage
        key={key}
        src={target.href}
        host={target.host}
        alt={alt}
        inline={!block}
      />
    );
  if (target.kind === "asset" && ctx.readAsset)
    return (
      <NoteImage
        key={key}
        src={target.path}
        alt={alt}
        readAsset={ctx.readAsset}
        announced
        inline={!block}
      />
    );
  return (
    <span key={key} className="md-image-alt">
      {alt}
    </span>
  );
};

const phrasing = (
  nodes: PhrasingContent[],
  ctx: RenderContext,
  prefix: string,
): ReactNode[] =>
  nodes.flatMap((node, i) => {
    const key = `${prefix}.${i}`;
    switch (node.type) {
      case "text":
        return text(node.value, ctx, key);
      case "emphasis":
        return <em key={key}>{phrasing(node.children, ctx, key)}</em>;
      case "strong":
        return <strong key={key}>{phrasing(node.children, ctx, key)}</strong>;
      case "delete":
        return <del key={key}>{phrasing(node.children, ctx, key)}</del>;
      case "inlineCode":
        return <code key={key}>{node.value}</code>;
      case "break":
        return <br key={key} />;
      case "html":
        return (
          <code key={key} className="md-literal-html">
            {node.value}
          </code>
        );
      case "link":
        return link(
          node.url,
          node.title,
          phrasing(node.children, ctx, key),
          ctx,
          key,
        );
      case "linkReference": {
        const def = ctx.definitions.get(node.identifier);
        const children = phrasing(node.children, ctx, key);
        return def ? link(def.url, def.title, children, ctx, key) : children;
      }
      case "image":
        return image(node.url, node.alt ?? "", ctx, key, false);
      case "imageReference": {
        const def = ctx.definitions.get(node.identifier);
        return def
          ? image(def.url, node.alt ?? "", ctx, key, false)
          : [sourceOf(node, ctx)];
      }
      default:
        return [sourceOf(node, ctx)];
    }
  });

const soleImage = (node: Paragraph): PhrasingContent | null => {
  const children = node.children.filter(
    (child) => !(child.type === "text" && child.value.trim() === ""),
  );
  const only = children.length === 1 ? children[0] : null;
  return only && (only.type === "image" || only.type === "imageReference")
    ? only
    : null;
};

const paragraph = (
  node: Paragraph,
  ctx: RenderContext,
  key: string,
): ReactNode => {
  const only = soleImage(node);
  if (only?.type === "image")
    return image(only.url, only.alt ?? "", ctx, key, true);
  if (only?.type === "imageReference") {
    const def = ctx.definitions.get(only.identifier);
    if (def) return image(def.url, only.alt ?? "", ctx, key, true);
  }
  return <p key={key}>{phrasing(node.children, ctx, key)}</p>;
};

const listItem = (
  item: ListItem,
  tight: boolean,
  ctx: RenderContext,
  key: string,
): ReactNode => {
  const content = item.children.map((child, i) =>
    tight && child.type === "paragraph"
      ? phrasing(child.children, ctx, `${key}.${i}`)
      : block(child, ctx, `${key}.${i}`),
  );
  if (typeof item.checked !== "boolean") return <li key={key}>{content}</li>;
  return (
    <li key={key} className="md-task">
      <input
        type="checkbox"
        disabled
        checked={item.checked}
        readOnly
        aria-label={item.checked ? "Done" : "Not done"}
      />{" "}
      {content}
    </li>
  );
};

const list = (node: List, ctx: RenderContext, key: string): ReactNode => {
  const tight = !node.spread && node.children.every((item) => !item.spread);
  const items = node.children.map((item, i) =>
    listItem(item, tight, ctx, `${key}.${i}`),
  );
  return node.ordered ? (
    <ol key={key} start={node.start ?? undefined}>
      {items}
    </ol>
  ) : (
    <ul key={key}>{items}</ul>
  );
};

const table = (node: Table, ctx: RenderContext, key: string): ReactNode => {
  const [head, ...rows] = node.children;
  const align = (i: number) => node.align?.[i] ?? undefined;
  return (
    <div
      key={key}
      className="md-table-wrap"
      role="region"
      aria-label="Table"
      tabIndex={0}
    >
      <table className="md-table">
        {head && (
          <thead>
            <tr>
              {head.children.map((cell, c) => (
                <th key={c} scope="col" style={{ textAlign: align(c) }}>
                  {phrasing(cell.children, ctx, `${key}.h${c}`)}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((row, r) => (
            <tr key={r}>
              {row.children.map((cell, c) => (
                <td key={c} style={{ textAlign: align(c) }}>
                  {phrasing(cell.children, ctx, `${key}.${r}.${c}`)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const heading = (node: Heading, ctx: RenderContext, key: string): ReactNode => {
  const Tag = HEADINGS[Math.min(6, node.depth + ctx.headingOffset) - 1];
  return (
    <Tag key={key} className={`md-heading md-heading--${node.depth}`}>
      {phrasing(node.children, ctx, key)}
    </Tag>
  );
};

export const sectionBreak = (number: string, key: string): ReactNode => (
  <div key={key} className="editor__break md-break" data-break="true">
    <span className="editor__break-number">{number}</span>
  </div>
);

/** The number a following `[n]` paragraph gives a thematic break, if any. */
const markerOf = (
  node: RootContent | undefined,
  ctx: RenderContext,
): string | null => {
  if (node?.type !== "paragraph") return null;
  return MARKER.exec(sourceOf(node, ctx))?.[1] ?? null;
};

const block = (
  node: RootContent,
  ctx: RenderContext,
  key: string,
): ReactNode => {
  switch (node.type) {
    case "paragraph":
      return paragraph(node, ctx, key);
    case "heading":
      return heading(node, ctx, key);
    case "blockquote":
      return (
        <blockquote key={key}>
          {blocks(node.children, ctx, key, false)}
        </blockquote>
      );
    case "list":
      return list(node, ctx, key);
    case "code":
      return (
        <pre key={key} className="md-code">
          <code data-lang={node.lang ?? undefined}>{node.value}</code>
        </pre>
      );
    case "html":
      return (
        <p key={key} className="md-literal-html-block">
          <code className="md-literal-html">{node.value}</code>
        </p>
      );
    case "table":
      return table(node, ctx, key);
    case "definition":
      return null;
    case "thematicBreak": {
      const number = String(ctx.state.lastBreak + 1);
      ctx.state.lastBreak += 1;
      return sectionBreak(number, key);
    }
    default:
      // Not understood: shown as written, never dropped.
      return (
        <p key={key} className="md-source">
          {sourceOf(node, ctx)}
        </p>
      );
  }
};

export const blocks = (
  nodes: RootContent[],
  ctx: RenderContext,
  prefix: string,
  atRoot: boolean,
): ReactNode[] => {
  const out: ReactNode[] = [];
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    const key = `${prefix}.${i}`;
    if (
      atRoot &&
      ctx.omitFirstHeading &&
      !ctx.state.omitted &&
      node.type === "heading" &&
      node.depth === 1
    ) {
      ctx.state.omitted = true;
      continue;
    }
    if (node.type === "thematicBreak") {
      const marked = markerOf(nodes[i + 1], ctx);
      if (marked !== null) {
        ctx.state.lastBreak = Number(marked);
        out.push(sectionBreak(marked, key));
        i += 1;
        continue;
      }
    }
    out.push(block(node, ctx, key));
  }
  return out;
};
