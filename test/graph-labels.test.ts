// Which graph nodes carry a label (lib/graph-labels.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { NARROW_LABEL_ZOOM, WIDE_TOPIC_ZOOM, showsLabel } from "../lib/graph-labels.ts";

const at = (kind: "project" | "person" | "topic", narrow: boolean, zoom: number, active = false) => showsLabel({ kind, narrow, zoom, active });

test("wide: projects and people always, topics once zoomed in a little (as before)", () => {
  for (const zoom of [0.3, 0.5, 1, 3]) {
    assert.equal(at("project", false, zoom), true);
    assert.equal(at("person", false, zoom), true);
  }
  assert.equal(at("topic", false, WIDE_TOPIC_ZOOM), false);
  assert.equal(at("topic", false, WIDE_TOPIC_ZOOM + 0.01), true);
  assert.equal(at("topic", false, 0.3, true), true);
});

test("narrow: only projects at the fitted zoom, the rest as you zoom in", () => {
  assert.equal(at("project", true, 0.3), true);
  assert.equal(at("person", true, 0.4), false);
  assert.equal(at("topic", true, 0.4), false);
  assert.equal(at("person", true, NARROW_LABEL_ZOOM.person), true);
  assert.equal(at("topic", true, NARROW_LABEL_ZOOM.person), false);
  assert.equal(at("topic", true, NARROW_LABEL_ZOOM.topic), true);
  assert.ok(NARROW_LABEL_ZOOM.person < NARROW_LABEL_ZOOM.topic);
});

test("narrow: the selected, hovered or tapped node and its neighbours are always named", () => {
  assert.equal(at("person", true, 0.3, true), true);
  assert.equal(at("topic", true, 0.3, true), true);
});
