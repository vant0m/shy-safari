/**
 * The demo Worker (`wrangler.demo.jsonc`): one shared tester login, asked
 * with HTTP basic auth before any file is sent. It runs for every request
 * (`run_worker_first: true`); there is no sync and no database. See
 * docs/adr/0017-demo-copy-basic-auth.md.
 *
 * The login and password are Worker secrets (`DEMO_USER`, `DEMO_PASSWORD`),
 * never in the repository. Until both are set, the demo answers 503.
 */

import type { DemoEnv } from "./env";

const REALM = 'Basic realm="Shy Safari demo", charset="UTF-8"';
/** `wrangler dev` serves over plain HTTP on this machine. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** `user:password` from an `Authorization: Basic …` header, or null. */
export function parseBasicAuth(
  header: string | null,
): { user: string; password: string } | null {
  if (!header) return null;
  const match = /^Basic\s+([A-Za-z0-9+/=]+)\s*$/i.exec(header);
  if (!match) return null;
  try {
    const bytes = Uint8Array.from(atob(match[1]), (c) => c.charCodeAt(0));
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    // The user name cannot contain ":"; the password can.
    const colon = decoded.indexOf(":");
    if (colon < 0) return null;
    return {
      user: decoded.slice(0, colon),
      password: decoded.slice(colon + 1),
    };
  } catch {
    return null;
  }
}

/**
 * Compares two strings without returning early on the first difference:
 * both are hashed first, so the time taken says nothing about either.
 */
async function sameText(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [x, y] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  const left = new Uint8Array(x);
  const right = new Uint8Array(y);
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i];
  return difference === 0;
}

/** Whether the request carries the demo's login and password. */
export async function authorized(
  request: Request,
  env: DemoEnv,
): Promise<boolean> {
  const given = parseBasicAuth(request.headers.get("Authorization"));
  if (!given || !env.DEMO_USER || !env.DEMO_PASSWORD) return false;
  const [user, password] = await Promise.all([
    sameText(given.user, env.DEMO_USER),
    sameText(given.password, env.DEMO_PASSWORD),
  ]);
  return user && password;
}

function plain(status: number, text: string, headers: HeadersInit = {}) {
  return new Response(text, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
      ...headers,
    },
  });
}

export default {
  async fetch(request: Request, env: DemoEnv): Promise<Response> {
    const url = new URL(request.url);
    // Never ask for the password over plain HTTP.
    if (url.protocol === "http:" && !LOCAL_HOSTS.has(url.hostname)) {
      url.protocol = "https:";
      return Response.redirect(url.toString(), 301);
    }
    if (!env.DEMO_USER || !env.DEMO_PASSWORD) {
      return plain(503, "The demo is not configured yet.");
    }
    if (!(await authorized(request, env))) {
      return plain(401, "Sign in with the demo login.", {
        "WWW-Authenticate": REALM,
      });
    }
    const response = await env.ASSETS.fetch(request);
    const headers = new Headers(response.headers);
    headers.set("X-Robots-Tag", "noindex");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },
};
