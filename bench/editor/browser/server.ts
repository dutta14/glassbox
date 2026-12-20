import { createServer, type Server } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import type { AddressInfo } from "node:net";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".map": "application/json; charset=utf-8",
};

export interface InMemoryRoute {
  contentType: string;
  body: string;
}

export interface BenchServer {
  origin: string;
  /** Replaces or adds a route served from memory, for example the library. */
  setRoute: (path: string, route: InMemoryRoute) => void;
  close: () => Promise<void>;
}

export const LIBRARY_ROUTE = "/__bench/library.json";
/** The smaller library P1 types against; see scenarios/p1-keystroke.ts. */
export const P1_LIBRARY_ROUTE = "/__bench/p1-library.json";

/**
 * Serves a built directory on localhost only, plus in-memory routes. Nothing
 * outside `root` is ever read: the path is resolved and checked against it.
 */
export const startServer = async (
  roots: Record<string, string>,
): Promise<BenchServer> => {
  const routes = new Map<string, InMemoryRoute>();
  const server: Server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? "/", "http://localhost");
      const pathname = decodeURIComponent(url.pathname);
      const memory = routes.get(pathname);
      if (memory) {
        res.writeHead(200, {
          "content-type": memory.contentType,
          "cache-control": "no-store",
        });
        res.end(memory.body);
        return;
      }
      const mount = Object.keys(roots)
        .sort((a, b) => b.length - a.length)
        .find((m) => pathname === m || pathname.startsWith(m));
      if (mount === undefined || roots[mount] === undefined) {
        res.writeHead(404).end("Not found");
        return;
      }
      const root = resolve(roots[mount]);
      let rel = pathname.slice(mount.length);
      if (rel === "" || rel.endsWith("/")) rel += "index.html";
      const file = normalize(join(root, rel));
      if (file !== root && !file.startsWith(root + sep)) {
        res.writeHead(403).end("Forbidden");
        return;
      }
      try {
        if (!(await stat(file)).isFile()) throw new Error("not a file");
        const data = await readFile(file);
        res.writeHead(200, {
          "content-type": MIME[extname(file)] ?? "application/octet-stream",
          "cache-control": "no-store",
        });
        res.end(data);
      } catch {
        res.writeHead(404).end("Not found");
      }
    })();
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    setRoute: (path, route) => {
      routes.set(path, route);
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
};
