import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { Server } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { openDatabase } from "@mockrathon/db";
import { createControl } from "./control/health.js";
import { digestResponse, parseAuthParams } from "./ingress/digest.js";
import { createIngress } from "./ingress/app.js";
import { runSignedIn } from "./test-auth.js";
import { signJwt } from "./ingress/jwt.js";
import { pkceS256 } from "./ingress/oauth.js";
import { signatureHex } from "./ingress/signature.js";

const execFileAsync = promisify(execFile);

const LOOP = `function handle() {
  const box = { n: 0 };
  while (true) {
    box.n += 1;
  }
}`;

const OK = `function handle() {
  return { body: { ok: true } };
}`;

test("digest response matches the RFC 2617 test vector", () => {
  assert.equal(
    digestResponse({
      username: "Mufasa",
      realm: "testrealm@host.com",
      password: "Circle Of Life",
      method: "GET",
      uri: "/dir/index.html",
      nonce: "dcd98b7102dd2f0e8b11d0f600bfb0c093",
      nc: "00000001",
      cnonce: "0a4f113b",
      qop: "auth",
    }),
    "6629fae49393a05397450978507c4ef1",
  );
});

test("signature is HMAC-SHA256 over method, path, and body hash", () => {
  const body = Buffer.from("abc");
  const hex = createHash("sha256").update(body).digest("hex");
  const expected = createHmac("sha256", "sek").update(`PUT\n/p/acme/pay\n${hex}`).digest("hex");
  assert.equal(signatureHex("sek", "PUT", "/p/acme/pay", body), expected);
});

test("PKCE S256 matches the RFC 7636 test vector", () => {
  const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
  assert.equal(createHash("sha256").update(verifier).digest("base64url"), challenge);
  assert.equal(pkceS256(verifier), challenge);
});

test(
  "integration: each auth kind rejects a missing credential before the script and accepts a valid one",
  { timeout: 60_000 },
  async () => {
    await withServers(async ({ control, ingress }) => {
      const basic = Buffer.from("ada:secret").toString("base64");
      const cases: {
        slug: string;
        kind: string;
        config: Record<string, unknown>;
        open?: boolean;
        headers?: Record<string, string>;
        challenge?: RegExp;
        query?: string;
        status?: number;
      }[] = [
        { slug: "none-auth", kind: "none", config: {}, open: true },
        {
          slug: "basic-auth",
          kind: "basic",
          config: { users: [{ username: "ada", password: "secret" }] },
          headers: { authorization: `Basic ${basic}` },
          challenge: /Basic realm="Mockrathon"/,
        },
        {
          slug: "bearer-auth",
          kind: "bearer",
          config: { tokens: ["opaque-token"] },
          headers: { authorization: "Bearer opaque-token" },
          challenge: /^Bearer$/,
        },
        {
          slug: "jwt-auth",
          kind: "jwt",
          config: { secret: "jwt-secret-value", iss: "mockrathon", aud: "shop" },
          challenge: /^Bearer$/,
        },
        {
          slug: "api-key-header",
          kind: "api_key",
          config: { in: "header", name: "X-Api-Key", keys: ["k-1"] },
          headers: { "x-api-key": "k-1" },
        },
        {
          slug: "api-key-query",
          kind: "api_key",
          config: { in: "query", name: "api_key", keys: ["k-1"] },
          query: "api_key=k-1",
        },
        {
          slug: "digest-auth",
          kind: "digest",
          config: {
            realm: "testrealm@host.com",
            users: [{ username: "Mufasa", password: "Circle Of Life" }],
          },
          challenge: /qop="auth"/,
        },
        {
          slug: "custom-header",
          kind: "custom_header",
          config: { headers: [{ name: "X-Token", value: "abc" }] },
          headers: { "x-token": "abc" },
        },
        {
          slug: "signature-auth",
          kind: "signature",
          config: { header: "X-Signature", secret: "topsecret" },
        },
        {
          slug: "basic-override",
          kind: "basic",
          config: {
            users: [{ username: "ada", password: "secret" }],
            unauthorized_status: 451,
          },
          headers: { authorization: `Basic ${basic}` },
          status: 451,
        },
      ];
      for (const item of cases) {
        const projectId = await createProject(control, item.slug);
        const profile = await api(`${control}/api/projects/${projectId}/auth-profiles`, "POST", {
          name: item.slug,
          kind: item.kind,
          config: item.config,
        });
        assert.equal(profile.status, 201, `${item.slug} profile ${JSON.stringify(profile.json)}`);
        const allow = await scriptMock(
          control,
          projectId,
          "Allow",
          item.kind === "signature" ? "POST" : "GET",
          "/allow",
          OK,
        );
        assert.equal(allow.status, 201, item.slug);
        let digestHeader: string | undefined;
        if (!item.open) {
          const deny = await scriptMock(control, projectId, "Deny", "GET", "/deny", LOOP);
          assert.equal(deny.status, 201, item.slug);
          const started = performance.now();
          const denied = await fetch(`${ingress}/p/${item.slug}/deny`);
          const elapsed = performance.now() - started;
          assert.equal(denied.status, item.status ?? 401, item.slug);
          assert.equal(denied.headers.get("x-mockrathon-matched"), "yes", item.slug);
          assert.equal(denied.headers.get("x-mockrathon-mock-id"), deny.json.id, item.slug);
          assert.equal(denied.headers.get("x-mockrathon-script-error"), null, item.slug);
          assert.deepEqual(await denied.json(), { error: "unauthorized" });
          assert.ok(elapsed < 1_500, `${item.slug} ran the script (${Math.round(elapsed)}ms)`);
          if (item.challenge !== undefined) {
            assert.match(denied.headers.get("www-authenticate") ?? "", item.challenge, item.slug);
          }
          if (item.kind === "digest") {
            digestHeader = authorizationDigest(
              denied.headers.get("www-authenticate") ?? "",
              "GET",
              `/p/${item.slug}/allow`,
            );
          }
          if (item.kind === "basic") {
            const wrong = await fetch(`${ingress}/p/${item.slug}/deny`, {
              headers: { authorization: `Basic ${Buffer.from("ada:nope").toString("base64")}` },
            });
            assert.equal(wrong.status, item.status ?? 401, `${item.slug} wrong password`);
          }
        }
        const headers: Record<string, string> = { ...(item.headers ?? {}) };
        let url = `${ingress}/p/${item.slug}/allow`;
        let method = "GET";
        let body: string | undefined;
        if (item.query !== undefined) {
          url += `?${item.query}`;
        }
        if (item.kind === "jwt") {
          const minted = await api(
            `${control}/api/projects/${projectId}/auth-profiles/${profile.json.id as string}/mint`,
            "POST",
            { sub: "ada" },
          );
          assert.equal(minted.status, 200, item.slug);
          const token = minted.json.token as string;
          const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()) as {
            iss: string;
            aud: string;
            sub: string;
          };
          assert.equal(claims.iss, "mockrathon");
          assert.equal(claims.aud, "shop");
          assert.equal(claims.sub, "ada");
          headers.authorization = `Bearer ${token}`;
          const now = Math.floor(Date.now() / 1000);
          const rejected = [
            signJwt("other-secret", { iss: "mockrathon", aud: "shop", sub: "ada", exp: now + 600 }),
            signJwt("jwt-secret-value", { iss: "mockrathon", aud: "shop", sub: "ada", exp: now - 10 }),
            signJwt("jwt-secret-value", { iss: "other", aud: "shop", sub: "ada", exp: now + 600 }),
            `${Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url")}.${Buffer.from(JSON.stringify({ iss: "mockrathon", aud: "shop", exp: now + 600 })).toString("base64url")}.x`,
          ];
          for (const bad of rejected) {
            const response = await fetch(url, { headers: { authorization: `Bearer ${bad}` } });
            assert.equal(response.status, 401, `${item.slug} bad token`);
          }
        }
        if (item.kind === "digest") {
          headers.authorization = digestHeader ?? "";
        }
        if (item.kind === "signature") {
          method = "POST";
          body = '{"a":1}';
          headers["x-signature"] = signatureHex(
            "topsecret",
            "POST",
            `/p/${item.slug}/allow`,
            Buffer.from(body),
          );
        }
        const allowed = await fetch(url, {
          method,
          headers: { ...headers, ...(body === undefined ? {} : { "content-type": "application/json" }) },
          body,
        });
        assert.equal(allowed.status, 200, `${item.slug} valid`);
        assert.equal(allowed.headers.get("x-mockrathon-mock-id"), allow.json.id, item.slug);
        assert.deepEqual(await allowed.json(), { ok: true });
        if (item.kind === "digest" && digestHeader !== undefined) {
          const replay = await fetch(url, { headers: { authorization: digestHeader } });
          assert.equal(replay.status, 401, "digest nonce replay");
        }
      }
      const again = await api(
        `${control}/api/projects/${await projectIdOf(control, "basic-auth")}/auth-profiles`,
        "POST",
        { name: "second", kind: "none", config: {} },
      );
      assert.equal(again.status, 409);
      assert.equal(again.json.error, "default_exists");
    });
  },
);

test(
  "integration: a mock inherits the project profile or overrides it with its own",
  { timeout: 30_000 },
  async () => {
    await withServers(async ({ control, ingress }) => {
      const projectId = await createProject(control, "inherit");
      const projectProfile = await api(`${control}/api/projects/${projectId}/auth-profiles`, "POST", {
        name: "project",
        kind: "bearer",
        config: { tokens: ["project-token"] },
      });
      assert.equal(projectProfile.status, 201);
      const open = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
        name: "Open",
        method: "GET",
        path_template: "/open",
        body: { from: "inherit" },
      });
      const pub = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
        name: "Public",
        method: "GET",
        path_template: "/public",
        body: { from: "public" },
      });
      const priv = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
        name: "Private",
        method: "GET",
        path_template: "/private",
        body: { from: "private" },
      });
      assert.equal(open.status, 201);
      assert.equal(pub.status, 201);
      assert.equal(priv.status, 201);
      const none = await api(`${control}/api/projects/${projectId}/auth-profiles`, "POST", {
        name: "public",
        kind: "none",
        mock_id: pub.json.id,
        config: {},
      });
      const owned = await api(`${control}/api/projects/${projectId}/auth-profiles`, "POST", {
        name: "private",
        kind: "bearer",
        mock_id: priv.json.id,
        config: { tokens: ["mock-token"] },
      });
      assert.equal(none.status, 201);
      assert.equal(owned.status, 201);
      assert.equal(
        (await patchAuth(control, projectId, pub.json.id as string, none.json.id as string)).status,
        200,
      );
      assert.equal(
        (await patchAuth(control, projectId, priv.json.id as string, owned.json.id as string)).status,
        200,
      );

      assert.equal((await fetch(`${ingress}/p/inherit/open`)).status, 401);
      assert.deepEqual(await (await authed(`${ingress}/p/inherit/open`, "project-token")).json(), {
        from: "inherit",
      });
      assert.equal((await authed(`${ingress}/p/inherit/open`, "mock-token")).status, 401);
      assert.deepEqual(await (await fetch(`${ingress}/p/inherit/public`)).json(), { from: "public" });
      assert.equal((await authed(`${ingress}/p/inherit/private`, "project-token")).status, 401);
      assert.deepEqual(await (await authed(`${ingress}/p/inherit/private`, "mock-token")).json(), {
        from: "private",
      });

      const removed = await fetch(
        `${control}/api/projects/${projectId}/auth-profiles/${owned.json.id as string}`,
        { method: "DELETE" },
      );
      assert.equal(removed.status, 204);
      const after = await api(`${control}/api/projects/${projectId}/mocks/${priv.json.id as string}`, "GET");
      assert.equal(after.json.auth_mode, "inherit");
      assert.equal(after.json.auth_profile_id, null);
      assert.equal((await authed(`${ingress}/p/inherit/private`, "mock-token")).status, 401);
      assert.deepEqual(await (await authed(`${ingress}/p/inherit/private`, "project-token")).json(), {
        from: "private",
      });

      const extra = await api(`${control}/api/projects/${projectId}/mocks`, "POST", {
        name: "Extra",
        method: "GET",
        path_template: "/extra",
        body: { from: "extra" },
      });
      const extraProfile = await api(`${control}/api/projects/${projectId}/auth-profiles`, "POST", {
        name: "extra",
        kind: "none",
        mock_id: extra.json.id,
        config: {},
      });
      assert.equal(extraProfile.status, 201);
      const deleted = await fetch(
        `${control}/api/projects/${projectId}/mocks/${extra.json.id as string}`,
        { method: "DELETE" },
      );
      assert.equal(deleted.status, 204);
      const remaining = await api(`${control}/api/projects/${projectId}/auth-profiles`, "GET");
      const rows = remaining.json as unknown as { id: string }[];
      assert.equal(
        rows.some((row) => row.id === extraProfile.json.id),
        false,
      );
    });
  },
);

test(
  "integration: oauth authorization-code with PKCE completes over curl",
  { timeout: 30_000 },
  async () => {
    await withServers(async ({ control, ingress }) => {
      const projectId = await createProject(control, "oauth-shop");
      const profile = await api(`${control}/api/projects/${projectId}/auth-profiles`, "POST", {
        name: "oauth",
        kind: "oauth2",
        config: { secret: "oauth-secret", scopes: ["read", "write"] },
      });
      assert.equal(profile.status, 201);
      const redirect = "http://127.0.0.1/callback";
      const created = await api(`${control}/api/projects/${projectId}/oauth-clients`, "POST", {
        client_id: "demo",
        redirect_uris: [redirect],
      });
      assert.equal(created.status, 201);
      const secret = created.json.client_secret as string;
      assert.equal(typeof secret, "string");
      const listed = await api(`${control}/api/projects/${projectId}/oauth-clients`, "GET");
      assert.equal(JSON.stringify(listed.json).includes(secret), false);
      const deny = await scriptMock(control, projectId, "Deny", "GET", "/deny", LOOP);
      const allow = await scriptMock(control, projectId, "Allow", "GET", "/allow", OK);
      assert.equal(deny.status, 201);
      assert.equal(allow.status, 201);

      const started = performance.now();
      const missing = await fetch(`${ingress}/p/oauth-shop/deny`);
      assert.equal(missing.status, 401);
      assert.equal(missing.headers.get("x-mockrathon-script-error"), null);
      assert.ok(performance.now() - started < 1_500, "oauth missing credential ran the script");
      assert.deepEqual(await missing.json(), { error: "unauthorized" });

      const narrow = await clientCredentials(ingress, secret, "read");
      const tooNarrow = await fetch(`${ingress}/p/oauth-shop/deny`, {
        headers: { authorization: `Bearer ${narrow}` },
      });
      assert.equal(tooNarrow.status, 403);
      assert.match(tooNarrow.headers.get("www-authenticate") ?? "", /insufficient_scope/);
      assert.deepEqual(await tooNarrow.json(), { error: "forbidden" });

      const full = await clientCredentials(ingress, secret);
      const served = await fetch(`${ingress}/p/oauth-shop/allow`, {
        headers: { authorization: `Bearer ${full}` },
      });
      assert.equal(served.status, 200);
      assert.deepEqual(await served.json(), { ok: true });

      const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
      const challenge = createHash("sha256").update(verifier).digest("base64url");
      const authorize = new URL(`${ingress}/p/oauth-shop/.mockrathon/oauth/authorize`);
      authorize.searchParams.set("response_type", "code");
      authorize.searchParams.set("client_id", "demo");
      authorize.searchParams.set("redirect_uri", redirect);
      authorize.searchParams.set("state", "xyz");
      authorize.searchParams.set("code_challenge", challenge);
      authorize.searchParams.set("code_challenge_method", "S256");
      const login = await curl([authorize.toString()]);
      assert.equal(login.status, 302);
      const location = login.headers.get("location");
      assert.ok(location);
      const redirected = new URL(location);
      assert.equal(redirected.searchParams.get("state"), "xyz");
      const code = redirected.searchParams.get("code");
      assert.ok(code);
      const exchanged = await curl([
        "-X",
        "POST",
        "--data-urlencode",
        "grant_type=authorization_code",
        "--data-urlencode",
        `code=${code}`,
        "--data-urlencode",
        `redirect_uri=${redirect}`,
        "--data-urlencode",
        "client_id=demo",
        "--data-urlencode",
        `client_secret=${secret}`,
        "--data-urlencode",
        `code_verifier=${verifier}`,
        `${ingress}/p/oauth-shop/.mockrathon/oauth/token`,
      ]);
      assert.equal(exchanged.status, 200, exchanged.body);
      const token = (JSON.parse(exchanged.body) as { access_token: string }).access_token;
      const called = await curl([
        "-H",
        `Authorization: Bearer ${token}`,
        `${ingress}/p/oauth-shop/allow`,
      ]);
      assert.equal(called.status, 200, called.body);
      assert.deepEqual(JSON.parse(called.body), { ok: true });
      const reused = await curl([
        "-X",
        "POST",
        "--data-urlencode",
        "grant_type=authorization_code",
        "--data-urlencode",
        `code=${code}`,
        "--data-urlencode",
        `redirect_uri=${redirect}`,
        "--data-urlencode",
        "client_id=demo",
        "--data-urlencode",
        `client_secret=${secret}`,
        "--data-urlencode",
        `code_verifier=${verifier}`,
        `${ingress}/p/oauth-shop/.mockrathon/oauth/token`,
      ]);
      assert.equal(reused.status, 400);
      assert.equal((JSON.parse(reused.body) as { error: string }).error, "invalid_grant");

      const patched = await api(
        `${control}/api/projects/${projectId}/auth-profiles/${profile.json.id as string}`,
        "PATCH",
        { config: { secret: "oauth-secret", scopes: ["read", "write"], auto_approve: false } },
      );
      assert.equal(patched.status, 200);
      const denied = await curl([authorize.toString()]);
      assert.equal(denied.status, 302);
      assert.equal(new URL(denied.headers.get("location") ?? "").searchParams.get("error"), "access_denied");

      const jwks = await fetch(`${ingress}/p/oauth-shop/.mockrathon/jwks`);
      assert.equal(jwks.status, 404);
      assert.equal(jwks.headers.get("x-mockrathon-matched"), "no");
      const wrongMethod = await fetch(`${ingress}/p/oauth-shop/.mockrathon/oauth/authorize`, {
        method: "POST",
      });
      assert.equal(wrongMethod.status, 405);
    });
  },
);

function authorizationDigest(header: string, method: string, uri: string): string {
  const params = parseAuthParams(header);
  const nc = "00000001";
  const cnonce = "0a4f113b";
  const response = digestResponse({
    username: "Mufasa",
    realm: "testrealm@host.com",
    password: "Circle Of Life",
    method,
    uri,
    nonce: params.nonce ?? "",
    nc,
    cnonce,
    qop: "auth",
  });
  return `Digest username="Mufasa", realm="${params.realm}", nonce="${params.nonce}", uri="${uri}", qop=auth, nc=${nc}, cnonce="${cnonce}", response="${response}", opaque="${params.opaque}"`;
}

async function clientCredentials(ingress: string, secret: string, scope?: string): Promise<string> {
  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: "demo",
    client_secret: secret,
  });
  if (scope !== undefined) {
    body.set("scope", scope);
  }
  const response = await fetch(`${ingress}/p/oauth-shop/.mockrathon/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  assert.equal(response.status, 200);
  return ((await response.json()) as { access_token: string }).access_token;
}

function authed(url: string, token: string): Promise<Response> {
  return fetch(url, { headers: { authorization: `Bearer ${token}` } });
}

function patchAuth(control: string, projectId: string, mockId: string, profileId: string) {
  return api(`${control}/api/projects/${projectId}/mocks/${mockId}`, "PATCH", {
    auth_mode: "profile",
    auth_profile_id: profileId,
  });
}

async function projectIdOf(control: string, slug: string): Promise<string> {
  const listed = await api(`${control}/api/projects`, "GET");
  const rows = listed.json as unknown as { id: string; slug: string }[];
  const found = rows.find((row) => row.slug === slug);
  if (found === undefined) {
    throw new Error(`missing project ${slug}`);
  }
  return found.id;
}

async function curl(args: string[]): Promise<{ status: number; headers: Headers; body: string }> {
  const bin = process.platform === "win32" ? "curl.exe" : "curl";
  const { stdout } = await execFileAsync(bin, ["-sS", "-i", "--http1.1", ...args], {
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 1024 * 1024,
  });
  return splitHttp(String(stdout));
}

function splitHttp(raw: string): { status: number; headers: Headers; body: string } {
  const text = raw.replace(/\r\n/g, "\n");
  const splitAt = text.indexOf("\n\n");
  const head = splitAt === -1 ? text : text.slice(0, splitAt);
  const body = splitAt === -1 ? "" : text.slice(splitAt + 2);
  const lines = head.split("\n");
  const status = Number(/^HTTP\/\d(?:\.\d)?\s+(\d+)/.exec(lines[0] ?? "")?.[1] ?? 0);
  const headers = new Headers();
  for (const line of lines.slice(1)) {
    const index = line.indexOf(":");
    if (index > 0) {
      headers.append(line.slice(0, index).trim(), line.slice(index + 1).trim());
    }
  }
  return { status, headers, body };
}

async function createProject(control: string, slug: string): Promise<string> {
  const project = await api(`${control}/api/projects`, "POST", {
    name: slug,
    slug,
    settings: { script_timeout_ms: 2000 },
  });
  assert.equal(project.status, 201, slug);
  return project.json.id as string;
}

function scriptMock(
  control: string,
  projectId: string,
  name: string,
  method: string,
  pathTemplate: string,
  source: string,
) {
  return api(`${control}/api/projects/${projectId}/mocks`, "POST", {
    name,
    method,
    path_template: pathTemplate,
    response_mode: "script",
    script_source: source,
  });
}

async function withServers(
  fn: (urls: { control: string; ingress: string }) => Promise<void>,
): Promise<void> {
  const dir = mkdtempSync(path.join(tmpdir(), "mockrathon-"));
  const db = openDatabase(`sqlite://${path.join(dir, "mockrathon.db")}`);
  const control = createControl(db);
  const ingress = createIngress(db);
  try {
    await control.listen({ host: "127.0.0.1", port: 0 });
    await ingress.listen({ host: "127.0.0.1", port: 0 });
    const urls = {
      control: `http://127.0.0.1:${portOf(control.server)}`,
      ingress: `http://127.0.0.1:${portOf(ingress.server)}`,
    };
    await runSignedIn(urls.control, () => fn(urls));
  } finally {
    await ingress.close();
    await control.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

function portOf(server: Server): number {
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("expected a TCP port");
  }
  return address.port;
}

async function api(
  url: string,
  method: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const json = text === "" ? {} : (JSON.parse(text) as Record<string, unknown>);
  return { status: response.status, json };
}
