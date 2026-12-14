import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync, brotliCompressSync } from "node:zlib";
import {
  isAcceptedContentType,
  safeFetch,
  SafeFetchError,
  type SafeFetchOptions,
} from "./safe-fetch";

let server: http.Server;
let port: number;
let hits: {
  url: string;
  host: string | undefined;
  ua: string | undefined;
  accept: string | undefined;
}[];
let closedStreams = 0;

const UA = "TestAgent/1.0";

beforeAll(async () => {
  server = http.createServer((req, res) => {
    hits.push({
      url: req.url ?? "",
      host: req.headers.host,
      ua: req.headers["user-agent"],
      accept: req.headers.accept,
    });
    const path = (req.url ?? "").split("?")[0]!;
    const html = (status: number, body: string, extra: Record<string, string> = {}) => {
      res.writeHead(status, { "content-type": "text/html; charset=utf-8", ...extra });
      res.end(body);
    };
    if (path === "/ok") return html(200, "<html>hello</html>");
    if (path === "/json") {
      res.writeHead(200, { "content-type": "application/json" });
      return void res.end('{"a":1}');
    }
    if (path === "/png") {
      res.writeHead(200, { "content-type": "image/png" });
      return void res.end("x");
    }
    if (path === "/404") return html(404, "nope");
    if (path === "/r/0") return html(302, "", { location: "/ok" });
    if (path.startsWith("/r/")) {
      const n = Number(path.slice(3));
      return html(302, "", { location: `/r/${n - 1}` });
    }
    if (path === "/to-metadata")
      return html(302, "", { location: "http://169.254.169.254/latest/meta-data/" });
    if (path === "/to-file") return html(302, "", { location: "file:///etc/passwd" });
    if (path === "/to-port") return html(302, "", { location: "http://127.0.0.1:8080/" });
    if (path === "/to-evil-name") return html(302, "", { location: `http://evil.test:${port}/ok` });
    if (path === "/to-ipv6-loopback") return html(302, "", { location: "http://[::1]/" });
    if (path === "/no-location") return html(302, "");
    if (path === "/declared-large") return html(200, "x", { "content-length": "99999999" });
    if (path === "/endless") {
      res.writeHead(200, { "content-type": "text/html" });
      res.on("close", () => {
        closedStreams++;
      });
      const timer = setInterval(() => res.write("a".repeat(1024)), 1);
      res.on("close", () => clearInterval(timer));
      return;
    }
    if (path === "/gzip") {
      res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" });
      return void res.end(gzipSync("<html>zipped</html>"));
    }
    if (path === "/br") {
      res.writeHead(200, { "content-type": "text/html", "content-encoding": "br" });
      return void res.end(brotliCompressSync("<html>brotli</html>"));
    }
    if (path === "/bomb") {
      res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" });
      return void res.end(gzipSync(Buffer.alloc(5 * 1024 * 1024, 97)));
    }
    if (path === "/weird-encoding") {
      res.writeHead(200, { "content-type": "text/html", "content-encoding": "zstd" });
      return void res.end("x");
    }
    if (path === "/hang") return;
    if (path === "/trickle") {
      res.writeHead(200, { "content-type": "text/html" });
      const timer = setInterval(() => res.write("a"), 50);
      res.on("close", () => clearInterval(timer));
      return;
    }
    if (path === "/latin1") {
      res.writeHead(200, { "content-type": "text/html; charset=iso-8859-1" });
      return void res.end(Buffer.from([0x63, 0x61, 0x66, 0xe9]));
    }
    html(200, "default");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});

beforeEach(() => {
  hits = [];
  closedStreams = 0;
});

const allowLocal = (extra: Partial<NonNullable<SafeFetchOptions["guard"]>> = {}) => ({
  allowedPorts: [port],
  isAllowedAddress: (a: string) => a === "127.0.0.1",
  ...extra,
});

const base = (over: Partial<SafeFetchOptions> = {}): SafeFetchOptions => ({
  accept: "html",
  userAgent: UA,
  guard: allowLocal(),
  ...over,
});

const reasonOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (err) {
    if (err instanceof SafeFetchError) return err.reason;
    throw err;
  }
  return null;
};

describe("safeFetch basics", () => {
  it("fetches a page with the crawler user agent", async () => {
    const res = await safeFetch(`http://127.0.0.1:${port}/ok`, base());
    expect(res).toMatchObject({
      status: 200,
      body: "<html>hello</html>",
      url: `http://127.0.0.1:${port}/ok`,
    });
    expect(res.contentType).toContain("text/html");
    expect(hits[0]?.ua).toBe(UA);
    expect(hits[0]?.accept).toContain("text/html");
  });

  it("asks for JSON when told to", async () => {
    const res = await safeFetch(`http://127.0.0.1:${port}/json`, base({ accept: "json" }));
    expect(JSON.parse(res.body)).toEqual({ a: 1 });
    expect(hits[0]?.accept).toBe("application/json");
  });

  it("decodes gzip and brotli", async () => {
    expect((await safeFetch(`http://127.0.0.1:${port}/gzip`, base())).body).toBe(
      "<html>zipped</html>",
    );
    expect((await safeFetch(`http://127.0.0.1:${port}/br`, base())).body).toBe(
      "<html>brotli</html>",
    );
  });

  it("honours the declared charset", async () => {
    expect((await safeFetch(`http://127.0.0.1:${port}/latin1`, base())).body).toBe("café");
  });

  it("reports HTTP errors with the status", async () => {
    const err = await safeFetch(`http://127.0.0.1:${port}/404`, base()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SafeFetchError);
    expect(err).toMatchObject({ reason: "http_error", status: 404 });
  });

  it("refuses an encoding it cannot decode", async () => {
    expect(await reasonOf(safeFetch(`http://127.0.0.1:${port}/weird-encoding`, base()))).toBe(
      "network",
    );
  });
});

describe("content types", () => {
  it("rejects images and other types", async () => {
    expect(await reasonOf(safeFetch(`http://127.0.0.1:${port}/png`, base()))).toBe(
      "bad_content_type",
    );
  });

  it("only accepts JSON when JSON was requested", async () => {
    expect(await reasonOf(safeFetch(`http://127.0.0.1:${port}/ok`, base({ accept: "json" })))).toBe(
      "bad_content_type",
    );
    expect(
      await reasonOf(safeFetch(`http://127.0.0.1:${port}/json`, base({ accept: "html" }))),
    ).toBeNull();
  });

  it("classifies content types", () => {
    expect(isAcceptedContentType("text/html; charset=utf-8", "html")).toBe(true);
    expect(isAcceptedContentType("application/xhtml+xml", "html")).toBe(true);
    expect(isAcceptedContentType("application/json", "html")).toBe(true);
    expect(isAcceptedContentType("application/ld+json", "json")).toBe(true);
    expect(isAcceptedContentType("text/html", "json")).toBe(false);
    expect(isAcceptedContentType("text/plain", "html")).toBe(false);
    expect(isAcceptedContentType("application/pdf", "html")).toBe(false);
    expect(isAcceptedContentType("", "html")).toBe(false);
  });
});

describe("SSRF guard on the real path", () => {
  it("blocks loopback literals and other ports with the default guard, without connecting", async () => {
    expect(
      await reasonOf(safeFetch(`http://127.0.0.1:${port}/ok`, { accept: "html", userAgent: UA })),
    ).toBe("blocked");
    expect(
      await reasonOf(
        safeFetch(`http://127.0.0.1:${port}/ok`, base({ guard: { allowedPorts: [port] } })),
      ),
    ).toBe("blocked");
    expect(
      await reasonOf(
        safeFetch(`http://localhost:${port}/ok`, base({ guard: { allowedPorts: [port] } })),
      ),
    ).toBe("blocked");
    expect(hits).toHaveLength(0);
  });

  it("blocks a host name that resolves to a private address", async () => {
    const resolve = jest.fn(async () => [{ address: "10.1.2.3", family: 4 }]);
    const reason = await reasonOf(
      safeFetch(`http://internal-looking.example:${port}/ok`, {
        accept: "html",
        userAgent: UA,
        guard: { allowedPorts: [port], resolve },
      }),
    );
    expect(reason).toBe("blocked");
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(hits).toHaveLength(0);
  });

  it("blocks a host name that resolves to a mix of public and private addresses", async () => {
    const reason = await reasonOf(
      safeFetch(`http://mixed.example:${port}/ok`, {
        accept: "html",
        userAgent: UA,
        guard: {
          allowedPorts: [port],
          resolve: async () => [
            { address: "8.8.8.8", family: 4 },
            { address: "127.0.0.1", family: 4 },
          ],
        },
      }),
    );
    expect(reason).toBe("blocked");
    expect(hits).toHaveLength(0);
  });

  it("connects to the address it validated, resolving once, and keeps the Host header", async () => {
    const answers = [[{ address: "127.0.0.1", family: 4 }], [{ address: "10.0.0.1", family: 4 }]];
    const resolve = jest.fn(async () => answers.shift() ?? [{ address: "10.0.0.1", family: 4 }]);
    const res = await safeFetch(
      `http://pinned.test:${port}/ok`,
      base({ guard: allowLocal({ resolve }) }),
    );
    expect(res.body).toBe("<html>hello</html>");
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(hits[0]?.host).toBe(`pinned.test:${port}`);
  });

  it("re-validates the address of every hop", async () => {
    const resolve = jest.fn(async (host: string) => [
      { address: host === "evil.test" ? "10.0.0.9" : "127.0.0.1", family: 4 },
    ]);
    const reason = await reasonOf(
      safeFetch(`http://good.test:${port}/to-evil-name`, base({ guard: allowLocal({ resolve }) })),
    );
    expect(reason).toBe("blocked");
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(hits.map((h) => h.url)).toEqual(["/to-evil-name"]);
  });
});

describe("redirects", () => {
  it("follows up to three redirects and reports the final URL", async () => {
    const res = await safeFetch(`http://127.0.0.1:${port}/r/2`, base());
    expect(res.url).toBe(`http://127.0.0.1:${port}/ok`);
    expect(res.body).toBe("<html>hello</html>");
    expect(hits.map((h) => h.url)).toEqual(["/r/2", "/r/1", "/r/0", "/ok"]);
  });

  it("stops after three redirects", async () => {
    expect(await reasonOf(safeFetch(`http://127.0.0.1:${port}/r/3`, base()))).toBe(
      "too_many_redirects",
    );
    expect(hits.map((h) => h.url)).toEqual(["/r/3", "/r/2", "/r/1", "/r/0"]);
  });

  it("honours a custom redirect limit", async () => {
    expect(
      await reasonOf(safeFetch(`http://127.0.0.1:${port}/r/1`, base({ maxRedirects: 0 }))),
    ).toBe("too_many_redirects");
  });

  it("refuses redirects to metadata addresses, file URLs, other ports and IPv6 loopback", async () => {
    for (const path of ["/to-metadata", "/to-file", "/to-port", "/to-ipv6-loopback"]) {
      hits = [];
      expect(await reasonOf(safeFetch(`http://127.0.0.1:${port}${path}`, base()))).toBe("blocked");
      expect(hits.map((h) => h.url)).toEqual([path]);
    }
  });

  it("refuses a redirect without a target", async () => {
    expect(await reasonOf(safeFetch(`http://127.0.0.1:${port}/no-location`, base()))).toBe(
      "bad_redirect",
    );
  });
});

describe("limits", () => {
  it("rejects a declared length over the cap without reading", async () => {
    expect(
      await reasonOf(
        safeFetch(`http://127.0.0.1:${port}/declared-large`, base({ maxBytes: 1000 })),
      ),
    ).toBe("too_large");
  });

  it("stops reading an endless body and closes the connection", async () => {
    const started = Date.now();
    expect(
      await reasonOf(safeFetch(`http://127.0.0.1:${port}/endless`, base({ maxBytes: 20_000 }))),
    ).toBe("too_large");
    expect(Date.now() - started).toBeLessThan(3000);
    await new Promise((r) => setTimeout(r, 50));
    expect(closedStreams).toBe(1);
  });

  it("caps the decompressed size, not just the compressed size", async () => {
    expect(await reasonOf(safeFetch(`http://127.0.0.1:${port}/bomb`, base()))).toBe("too_large");
  });

  it("times out when the server never answers", async () => {
    expect(
      await reasonOf(safeFetch(`http://127.0.0.1:${port}/hang`, base({ timeoutMs: 150 }))),
    ).toBe("timeout");
  });

  it("applies the timeout to the whole request, including a trickling body", async () => {
    const started = Date.now();
    expect(
      await reasonOf(safeFetch(`http://127.0.0.1:${port}/trickle`, base({ timeoutMs: 300 }))),
    ).toBe("timeout");
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("reports an unreachable server as a network failure", async () => {
    const closed = http.createServer();
    await new Promise<void>((r) => closed.listen(0, "127.0.0.1", r));
    const closedPort = (closed.address() as AddressInfo).port;
    await new Promise((r) => closed.close(r));
    expect(
      await reasonOf(
        safeFetch(
          `http://127.0.0.1:${closedPort}/`,
          base({ guard: allowLocal({ allowedPorts: [closedPort] }) }),
        ),
      ),
    ).toBe("network");
  });
});
