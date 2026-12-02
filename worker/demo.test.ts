import { describe, expect, it } from "bun:test";
import demo, { parseBasicAuth } from "./demo";
import type { DemoEnv } from "./env";

const USER = "tester";
// A ":" and "$" signs, as a real password may have.
const PASSWORD = "p@$$:w0rd_é";

function basic(user: string, password: string): string {
  const bytes = new TextEncoder().encode(`${user}:${password}`);
  return `Basic ${btoa(String.fromCharCode(...bytes))}`;
}

function env(overrides: Partial<DemoEnv> = {}): DemoEnv & { served: string[] } {
  const served: string[] = [];
  return {
    served,
    ASSETS: {
      async fetch(request: Request) {
        served.push(new URL(request.url).pathname);
        return new Response("<!doctype html>", {
          status: 200,
          headers: {
            "Content-Type": "text/html",
            "Cache-Control": "max-age=60",
          },
        });
      },
    },
    DEMO_USER: USER,
    DEMO_PASSWORD: PASSWORD,
    ...overrides,
  };
}

function request(
  path = "/",
  authorization?: string,
  origin = "https://demo.example.org",
) {
  return new Request(`${origin}${path}`, {
    headers: authorization ? { Authorization: authorization } : {},
  });
}

describe("parseBasicAuth", () => {
  it("splits at the first colon, so the password may hold one", () => {
    expect(parseBasicAuth(basic(USER, PASSWORD))).toEqual({
      user: USER,
      password: PASSWORD,
    });
  });

  it("rejects anything that isn't basic auth", () => {
    expect(parseBasicAuth(null)).toBeNull();
    expect(parseBasicAuth("Bearer abc")).toBeNull();
    expect(parseBasicAuth("Basic !!!")).toBeNull();
    expect(parseBasicAuth(`Basic ${btoa("no-colon")}`)).toBeNull();
  });
});

describe("demo Worker", () => {
  it("asks for the login when none is given", async () => {
    const e = env();
    const response = await demo.fetch(request(), e);
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toContain("Basic");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(e.served).toEqual([]);
  });

  it("refuses a wrong password or login", async () => {
    const e = env();
    for (const auth of [
      basic(USER, "wrong"),
      basic("other", PASSWORD),
      basic(USER, `${PASSWORD}x`),
    ]) {
      expect((await demo.fetch(request("/", auth), e)).status).toBe(401);
    }
    expect(e.served).toEqual([]);
  });

  it("serves the site with the right login, marked noindex", async () => {
    const e = env();
    const response = await demo.fetch(
      request("/about", basic(USER, PASSWORD)),
      e,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(response.headers.get("Cache-Control")).toBe("max-age=60");
    expect(e.served).toEqual(["/about"]);
  });

  it("stays closed until both secrets are set", async () => {
    for (const missing of [{ DEMO_USER: "" }, { DEMO_PASSWORD: undefined }]) {
      const e = env(missing);
      const response = await demo.fetch(request("/", basic(USER, PASSWORD)), e);
      expect(response.status).toBe(503);
      expect(e.served).toEqual([]);
    }
  });

  it("sends plain HTTP to HTTPS before asking for anything", async () => {
    const response = await demo.fetch(
      request("/a?b=1", undefined, "http://demo.example.org"),
      env(),
    );
    expect(response.status).toBe(301);
    expect(response.headers.get("Location")).toBe(
      "https://demo.example.org/a?b=1",
    );
  });

  it("lets wrangler dev on this machine use plain HTTP", async () => {
    const response = await demo.fetch(
      request("/", basic(USER, PASSWORD), "http://localhost:8787"),
      env(),
    );
    expect(response.status).toBe(200);
  });
});
