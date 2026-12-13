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
  ])
    assert.equal(httpUrl(bad), null, String(bad));
});
