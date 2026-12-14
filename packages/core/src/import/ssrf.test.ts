import { describe, expect, it, jest } from "@jest/globals";
import {
  assertSafeUrl,
  createGuardedLookup,
  isIpLiteral,
  isLocalHostname,
  isPublicAddress,
  parseIpv4,
  parseIpv6,
  resolveGuard,
  SsrfError,
} from "./ssrf";

describe("isPublicAddress: IPv4", () => {
  it.each([
    "8.8.8.8",
    "1.1.1.1",
    "93.184.216.34",
    "172.15.255.255",
    "172.32.0.1",
    "100.63.255.255",
    "100.128.0.1",
    "169.253.1.1",
    "11.0.0.1",
    "126.255.255.255",
    "128.0.0.1",
    "192.169.0.1",
    "198.17.255.255",
    "198.20.0.1",
    "223.255.255.255",
  ])("allows %s", (ip) => {
    expect(isPublicAddress(ip)).toBe(true);
  });

  it.each([
    "0.0.0.0",
    "0.1.2.3",
    "10.0.0.1",
    "10.255.255.255",
    "100.64.0.1",
    "100.127.255.255",
    "127.0.0.1",
    "127.255.255.254",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.0.0.1",
    "192.0.2.1",
    "192.88.99.1",
    "192.168.0.1",
    "192.168.255.255",
    "198.18.0.1",
    "198.19.255.255",
    "198.51.100.7",
    "203.0.113.9",
    "224.0.0.1",
    "239.255.255.255",
    "240.0.0.1",
    "255.255.255.255",
  ])("blocks %s", (ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });
});

describe("isPublicAddress: IPv6", () => {
  it.each([
    "2606:4700:4700::1111",
    "2a00:1450:4009:81f::200e",
    "2001:4860:4860::8888",
    "2001:200::1",
    "3ffe::1",
  ])("allows %s", (ip) => {
    expect(isPublicAddress(ip)).toBe(true);
  });

  it.each([
    "::",
    "::1",
    "0:0:0:0:0:0:0:1",
    "fe80::1",
    "febf::1",
    "fc00::1",
    "fd12:3456::1",
    "ff02::1",
    "2001:db8::1",
    "2001::1",
    "2001:10::1",
    "2001:1ff::1",
    "2002:c0a8:0101::1",
    "3fff::1",
    "64:ff9b:1::1",
    "100::1",
    "::2",
    "::127.0.0.1",
  ])("blocks %s", (ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });

  it("checks the embedded IPv4 of mapped addresses", () => {
    expect(isPublicAddress("::ffff:127.0.0.1")).toBe(false);
    expect(isPublicAddress("::ffff:7f00:1")).toBe(false);
    expect(isPublicAddress("::ffff:10.1.2.3")).toBe(false);
    expect(isPublicAddress("::ffff:169.254.169.254")).toBe(false);
    expect(isPublicAddress("::ffff:a9fe:a9fe")).toBe(false);
    expect(isPublicAddress("0:0:0:0:0:ffff:c0a8:1")).toBe(false);
    expect(isPublicAddress("::ffff:8.8.8.8")).toBe(true);
    expect(isPublicAddress("::ffff:808:808")).toBe(true);
  });

  it("checks the embedded IPv4 of NAT64 addresses", () => {
    expect(isPublicAddress("64:ff9b::7f00:1")).toBe(false);
    expect(isPublicAddress("64:ff9b::10.0.0.1")).toBe(false);
    expect(isPublicAddress("64:ff9b::808:808")).toBe(true);
  });

  it("accepts brackets and rejects zone ids", () => {
    expect(isPublicAddress("[2606:4700:4700::1111]")).toBe(true);
    expect(isPublicAddress("[::1]")).toBe(false);
    expect(isPublicAddress("fe80::1%eth0")).toBe(false);
    expect(isPublicAddress("2606:4700:4700::1111%eth0")).toBe(false);
  });
});

describe("isPublicAddress: odd notations and garbage", () => {
  it.each([
    "2130706433",
    "0x7f000001",
    "0x7f.0.0.1",
    "0x7f.0x0.0x0.0x1",
    "017700000001",
    "0177.0.0.1",
    "0177.0000.0000.0001",
    "127.1",
    "127.0.1",
    "0",
    "0.0",
    "0x0",
    "3232235521",
    "0xc0a80001",
    "0300.0250.0.1",
    "167772161",
    "2852039166",
  ])("blocks the loopback, private or link-local literal %s", (ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });

  it("allows public addresses written in other notations", () => {
    expect(isPublicAddress("134744072")).toBe(true);
    expect(isPublicAddress("0x08080808")).toBe(true);
    expect(isPublicAddress("0x8.0x8.0x8.0x8")).toBe(true);
    expect(isPublicAddress("010.8.8.8")).toBe(true);
    expect(isPublicAddress("012.0.0.1")).toBe(false);
  });

  it.each([
    "",
    " ",
    "example.com",
    "1.2.3.4.5",
    "256.1.1.1",
    "1.1.1.256",
    "08.8.8.8",
    "abc",
    "::g",
    "1::2::3",
    "999999999999",
  ])("rejects the non-address %j", (value) => {
    expect(isPublicAddress(value)).toBe(false);
  });
});

describe("parsers", () => {
  it("parses IPv4 notations", () => {
    expect(parseIpv4("127.0.0.1")).toBe(0x7f000001);
    expect(parseIpv4("0x7f.1")).toBe(0x7f000001);
    expect(parseIpv4("4294967295")).toBe(0xffffffff);
    expect(parseIpv4("4294967296")).toBeNull();
    expect(parseIpv4("1.2.3.4.5")).toBeNull();
    expect(parseIpv4("1..2")).toBeNull();
  });

  it("parses IPv6 into eight groups", () => {
    expect(parseIpv6("::1")).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIpv6("2001:db8::ff00:42:8329")).toEqual([
      0x2001, 0xdb8, 0, 0, 0, 0xff00, 0x42, 0x8329,
    ]);
    expect(parseIpv6("::ffff:1.2.3.4")).toEqual([0, 0, 0, 0, 0, 0xffff, 0x102, 0x304]);
    expect(parseIpv6("1:2:3:4:5:6:7:8")).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(parseIpv6("not an address")).toBeNull();
  });

  it("recognises IP literals and local names", () => {
    expect(isIpLiteral("127.0.0.1")).toBe(true);
    expect(isIpLiteral("[::1]")).toBe(true);
    expect(isIpLiteral("0x7f.1")).toBe(true);
    expect(isIpLiteral("example.com")).toBe(false);
    expect(isIpLiteral("1.2.3.4.example.com")).toBe(false);
    for (const h of [
      "localhost",
      "LOCALHOST",
      "foo.localhost",
      "printer.local",
      "db.internal",
      "localhost.",
    ])
      expect(isLocalHostname(h)).toBe(true);
    expect(isLocalHostname("localhost.example.com")).toBe(false);
    expect(isLocalHostname("example.com")).toBe(false);
  });
});

describe("assertSafeUrl", () => {
  const reason = (input: string) => {
    try {
      assertSafeUrl(input);
    } catch (err) {
      return err instanceof SsrfError ? err.reason : "other";
    }
    return null;
  };

  it("accepts ordinary http and https URLs on default ports", () => {
    expect(assertSafeUrl("https://example.com/jobs/1").href).toBe("https://example.com/jobs/1");
    expect(assertSafeUrl("http://example.com:80/x").href).toBe("http://example.com/x");
    expect(assertSafeUrl("https://example.com:443/x").hostname).toBe("example.com");
    expect(assertSafeUrl("https://[2606:4700:4700::1111]/").hostname).toBe(
      "[2606:4700:4700::1111]",
    );
    expect(assertSafeUrl("https://8.8.8.8/").hostname).toBe("8.8.8.8");
  });

  it("rejects other protocols", () => {
    for (const u of [
      "ftp://example.com/",
      "file:///etc/passwd",
      "gopher://example.com/",
      "javascript:alert(1)",
      "data:text/html,hi",
      "ws://example.com/",
    ])
      expect(reason(u)).toBe("bad_protocol");
  });

  it("rejects other ports", () => {
    for (const u of [
      "http://example.com:8080/",
      "https://example.com:8443/",
      "http://example.com:22/",
      "https://example.com:6379/",
      "http://example.com:81/",
    ])
      expect(reason(u)).toBe("bad_port");
    expect(reason("https://example.com:80/")).toBeNull();
    expect(reason("http://example.com:443/")).toBeNull();
  });

  it("rejects credentials", () => {
    expect(reason("https://user:pass@example.com/")).toBe("credentials");
    expect(reason("https://user@example.com/")).toBe("credentials");
    expect(reason("https://:pass@example.com/")).toBe("credentials");
  });

  it("rejects private literals however they are written", () => {
    for (const u of [
      "http://127.0.0.1/",
      "http://127.1/",
      "http://2130706433/",
      "http://0x7f000001/",
      "http://0x7f.0.0.1/",
      "http://017700000001/",
      "http://0177.0.0.1/",
      "http://0/",
      "http://0.0.0.0/",
      "http://10.0.0.1/",
      "http://169.254.169.254/latest/meta-data/",
      "http://192.168.1.1/",
      "http://172.16.0.5/",
      "http://100.64.0.1/",
      "http://[::1]/",
      "http://[::]/",
      "http://[::ffff:127.0.0.1]/",
      "http://[::ffff:7f00:1]/",
      "http://[0:0:0:0:0:ffff:a00:1]/",
      "http://[fe80::1]/",
      "http://[fd00::1]/",
      "http://[2001:db8::1]/",
      "http://[64:ff9b::a00:1]/",
      "http://1.1.1.1.1/".replace("1.1.1.1.1", "0300.0250.0.1"),
    ])
      expect(reason(u)).toBe("blocked_address");
  });

  it("rejects local host names without resolving them", () => {
    for (const u of [
      "http://localhost/",
      "http://LOCALHOST/",
      "http://localhost./",
      "http://app.localhost/",
      "https://printer.local/",
      "http://db.internal/",
    ])
      expect(reason(u)).toBe("blocked_host");
  });

  it("rejects things that are not URLs", () => {
    expect(reason("not a url")).toBe("bad_host");
    expect(reason("")).toBe("bad_host");
  });
});

describe("createGuardedLookup", () => {
  const run = (
    resolve: () => Promise<{ address: string; family: number }[]>,
    options: object | number,
    host = "example.test",
  ) =>
    new Promise<{ err: NodeJS.ErrnoException | null; address?: unknown; family?: number }>(
      (done) => {
        const lookup = createGuardedLookup(resolveGuard({ resolve }));
        lookup(host, options, (err, address, family) => done({ err, address, family }));
      },
    );

  it("returns a validated address", async () => {
    const out = await run(async () => [{ address: "8.8.8.8", family: 4 }], {});
    expect(out).toEqual({ err: null, address: "8.8.8.8", family: 4 });
  });

  it("returns every address when asked for all", async () => {
    const list = [
      { address: "8.8.8.8", family: 4 },
      { address: "2606:4700:4700::1111", family: 6 },
    ];
    const out = await run(async () => list, { all: true });
    expect(out.address).toEqual(list);
  });

  it("filters by family", async () => {
    const list = [
      { address: "8.8.8.8", family: 4 },
      { address: "2606:4700:4700::1111", family: 6 },
    ];
    expect((await run(async () => list, { family: 6 })).address).toBe("2606:4700:4700::1111");
    expect((await run(async () => list, 4)).address).toBe("8.8.8.8");
  });

  it("blocks when any resolved address is private, even if others are public", async () => {
    const out = await run(
      async () => [
        { address: "8.8.8.8", family: 4 },
        { address: "10.0.0.5", family: 4 },
      ],
      { all: true },
    );
    expect(out.err).toBeInstanceOf(SsrfError);
    expect(out.address).toBeUndefined();
  });

  it("blocks a private address of the other family too", async () => {
    const out = await run(
      async () => [
        { address: "8.8.8.8", family: 4 },
        { address: "::1", family: 6 },
      ],
      { family: 4 },
    );
    expect(out.err).toBeInstanceOf(SsrfError);
  });

  it("blocks names that resolve to loopback, link-local or mapped addresses", async () => {
    for (const address of ["127.0.0.1", "169.254.169.254", "::1", "::ffff:10.0.0.1", "fe80::1"]) {
      const out = await run(async () => [{ address, family: address.includes(":") ? 6 : 4 }], {});
      expect(out.err).toBeInstanceOf(SsrfError);
    }
  });

  it("reports ENOTFOUND for an empty answer and passes resolver errors on", async () => {
    expect((await run(async () => [], {})).err?.code).toBe("ENOTFOUND");
    const failure = Object.assign(new Error("nope"), { code: "ESERVFAIL" });
    const out = await run(() => Promise.reject(failure), {});
    expect(out.err).toBe(failure);
  });

  it("asks the resolver exactly once per lookup", async () => {
    const resolve = jest.fn(async () => [{ address: "8.8.8.8", family: 4 }]);
    await run(resolve, {});
    expect(resolve).toHaveBeenCalledTimes(1);
  });
});
