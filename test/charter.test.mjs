// The ha-* charter: no filled button (an outline on a see-through face, the accent outline and icon for the main
// action and Delete only), tiles with a 10 px radius.
import assert from "node:assert/strict";
import { test } from "node:test";
import { load } from "./load.mjs";
import { source } from "./source.mjs";

const { STYLE, MINI_STYLE, ZOOM_STYLE } = load(["STYLE", "MINI_STYLE", "ZOOM_STYLE"]);
const css = `${STYLE}\n${MINI_STYLE}\n${ZOOM_STYLE}`.replace(/\/\*[\s\S]*?\*\//g, "");
const rules = (sel) =>
  [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => m[1].split(",").map((s) => s.trim()).includes(sel)).map((m) => m[2]);

test("charter: no filled button", () => {
  const base = rules(".btn").join(";");
  assert.match(base, /background: transparent/);
  assert.match(base, /border: 1px solid/);
  assert.match(base, /border-radius: 18px/);
  for (const sel of [".btn.primary", ".btn.danger", ".btn.small", ".btn.plain", ".legend .btn", ".foot .btn"])
    for (const r of rules(sel)) assert.doesNotMatch(r, /background(-color)?:/, sel);
  // Only hover tints the face, lightly.
  for (const r of rules(".btn:hover")) assert.match(r, /background: color-mix\(in srgb, var\(--bc\) 8%, transparent\)/);
});

test("charter: the main action of a block is the only primary button, Delete the only danger one", () => {
  const classes = [...source.matchAll(/<button class="(btn[^"]*)" data-action="([\w-]+)"/g)].map((m) => [m[2], m[1].split(" ")]);
  const primary = classes.filter(([, c]) => c.includes("primary")).map(([a]) => a).sort();
  assert.deepEqual(primary, ["add-slot", "new", "save"]);
  assert.deepEqual(classes.filter(([, c]) => c.includes("danger")).map(([a]) => a), ["delete"]);
  assert.ok(!/class="btn[^"]*"[^>]*style=/.test(source), "no inline colour on a button");
});

test("charter: tiles with a 10 px radius", () => {
  assert.match(rules(".row").join(";"), /border-radius: 10px/);
});

test("select options follow the theme colours, readable on a dark list (#54)", () => {
  const opt = rules(".form select option").join(";");
  assert.match(opt, /color: var\(--primary-text-color\)/);
  assert.match(opt, /background-color: var\(--primary-background-color/);
  assert.match(rules(":host([dark]) .form select").join(";"), /color-scheme: dark/);
  assert.doesNotMatch(opt, /#212121/);
});

test("the card says the theme's dark mode on its host, for the popups' native lists (#54)", () => {
  const { SchedulerCard } = load(["SchedulerCard"]);
  const el = new SchedulerCard();
  const set = new Set();
  el.toggleAttribute = (name, on) => (on ? set.add(name) : set.delete(name));
  el.hass = { themes: { darkMode: true }, states: {} };
  assert.ok(set.has("dark"));
  el.hass = { themes: { darkMode: false }, states: {} };
  assert.ok(!set.has("dark"));
});
