import { test } from "node:test";
import assert from "node:assert/strict";
import { httpUrl } from "../lib/links.ts";

test("only absolute http(s) URLs are links", () => {
  assert.equal(httpUrl("https://example.com/meetings/42?x=1#notes"), "https://example.com/meetings/42?x=1#notes");
  assert.equal(httpUrl("  http://localhost:3000/a  "), "http://localhost:3000/a");
  assert.equal(httpUrl("HTTPS://Example.com"), "https://example.com/");
  for (const bad of [
    null,
    undefined,
    "",
    "meeting-77",
    "3f2a9c1e-7b4d-4e8a-9c21-5d6e7f8a9b01@2026-12-01",
    "javascript:alert(1)",
    "JavaScript://example.com/%0Aalert(1)",
    "data:text/html,<script>alert(1)</script>",
    "file:///etc/passwd",
    "//example.com/x",
    "https://",
    "https://exa mple.com",
    'https://example.com/"onmouseover="x',
    "https://example.com/\njavascript:alert(1)",
    "see https://example.com",
    "https://user@example.com/x",
    "https://user:secret@example.com/x",
    "https://bank.example@evil.example/login",
    "https://:pw@example.com/",
  ])
    assert.equal(httpUrl(bad), null, String(bad));
});

test("a context item opens at its url, or at its source_ref when that is a link", async () => {
  const { sourceUrl } = await import("../lib/links.ts");
  assert.equal(sourceUrl({ url: "https://notes.example.com/m/1", source_ref: "meeting-1" }), "https://notes.example.com/m/1");
  assert.equal(sourceUrl({ url: null, source_ref: "https://chat.example.com/p/2" }), "https://chat.example.com/p/2");
  assert.equal(sourceUrl({ url: "javascript:alert(1)", source_ref: "https://chat.example.com/p/2" }), "https://chat.example.com/p/2");
  assert.equal(sourceUrl({ url: "javascript:alert(1)", source_ref: "meeting-1" }), null);
  assert.equal(sourceUrl({ source_ref: null }), null);
  assert.equal(sourceUrl(null), null);
});

test("a session ref gives its session id; other refs do not", async () => {
  const { sessionIdOf } = await import("../lib/links.ts");
  const id = "3f2a9c1e-7b4d-4e8a-9c21-5d6e7f8a9b01";
  assert.equal(sessionIdOf(id), id);
  assert.equal(sessionIdOf(`${id}@2026-12-01`), id);
  assert.equal(sessionIdOf(`${id}@2026-12-01#decision-1`), id);
  for (const no of [null, "", "meeting-77", `x${id}`, `${id}abc`, "https://example.com/" + id]) assert.equal(sessionIdOf(no), null, String(no));
});

test("the host shown next to a link is the one it opens", async () => {
  const { linkHost } = await import("../lib/links.ts");
  assert.equal(linkHost("https://www.example.com/a/b?c=1"), "example.com");
  assert.equal(linkHost("https://notes.example.com:8443/m/1"), "notes.example.com");
  assert.equal(linkHost("https://bank.example@evil.example/login"), null);
  assert.equal(linkHost("meeting-77"), null);
  assert.equal(linkHost(null), null);
});
