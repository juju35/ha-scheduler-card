// What a light turns on with: brightness, color temperature and effect (#67).
import assert from "node:assert/strict";
import { test } from "node:test";
import { LIGHT_SETTINGS, mockHass, NOW } from "../scripts/screenshots/mock.mjs";
import { load } from "./load.mjs";

const sc = load(["SchedulerCard", "domainActions", "actionInfo", "varsData", "matchVars"]);
const plain = (v) => JSON.parse(JSON.stringify(v));
const eq = (a, b, msg) => assert.deepEqual(plain(a), plain(b), msg);
const GARDEN = "switch.schedule_garden_lights";

const stored = (service_data, entity_id = "light.porch") => ({ garden_lights: [{ service: "light.turn_on", entity_id, service_data }] });
const open = async (actions, config = {}) => {
  const h = mockHass({ actions });
  h.callWS = async (msg) => (msg.type === "scheduler/item" ? h._ws.find((s) => s.schedule_id === msg.schedule_id) : h._ws);
  const el = new sc.SchedulerCard();
  el._nowMs = () => NOW;
  el.setConfig({ type: "custom:x", ...config });
  el._hass = h;
  el._update = () => {};
  el._render();
  await el._openSlot(GARDEN, 0);
  return el;
};
const set = (el, dataset, value) => el._input({ composedPath: () => [{ dataset, value, tagName: "INPUT" }] }, true);
const saved = (el) => el._slotsAfterEdit(el._edit).slots[0].actions[0];

test("only the settings the light supports are offered", () => {
  const h = mockHass();
  const fields = (id) => sc.domainActions(h, id)[0].vars?.map((x) => x.field);
  eq(fields("light.porch"), ["brightness_pct", "color_temp_kelvin", "effect"]);
  assert.equal(fields("light.garden"), undefined, "a light that says nothing is turned on and off");
  h.states["light.garden"].attributes.supported_color_modes = ["onoff"];
  assert.equal(fields("light.garden"), undefined);
  h.states["light.garden"].attributes.supported_color_modes = ["brightness"];
  eq(fields("light.garden"), ["brightness_pct"]);
  const temp = sc.domainActions(h, "light.porch")[0].vars[1];
  eq([temp.min, temp.max], [2200, 6500]);
});

test("a stored brightness out of 255 is shown in %, and sent back as it was when untouched", async () => {
  const el = await open(LIGHT_SETTINGS);
  const html = el._render();
  assert.match(html, /<label for="sc-var0">Brightness<\/label>/);
  assert.match(html, /data-var="brightness_pct"[^>]*min="1" max="100"[^>]*value="20"/);
  assert.match(html, /data-var="color_temp_kelvin"[^>]*value="2200"/);
  assert.match(html, /<option value="2">Night light<\/option>/);
  eq(saved(el), LIGHT_SETTINGS.garden_lights[0]);
});

test("a setting changed or emptied", async () => {
  const el = await open(LIGHT_SETTINGS);
  set(el, { var: "brightness_pct" }, "35");
  eq(saved(el).service_data, { brightness_pct: 35, color_temp_kelvin: 2200 });
  set(el, { var: "color_temp_kelvin" }, "");
  set(el, { var: "effect" }, "2");
  eq(saved(el).service_data, { brightness_pct: 35, effect: "Night light" });
  set(el, { var: "brightness_pct" }, "");
  set(el, { var: "effect" }, "");
  assert.equal(saved(el).service_data, undefined, "a plain On");
  set(el, { var: "brightness_pct" }, "140");
  assert.ok(el._slotsAfterEdit(el._edit).error);
});

test("a temperature replaces the stored color, never beside it; the other data is kept", async () => {
  const el = await open(stored({ brightness_pct: 50, rgb_color: [255, 0, 0], transition: 5 }));
  set(el, { var: "brightness_pct" }, "60");
  eq(saved(el).service_data, { rgb_color: [255, 0, 0], transition: 5, brightness_pct: 60 });
  set(el, { var: "color_temp_kelvin" }, "3000");
  eq(saved(el).service_data, { transition: 5, brightness_pct: 60, color_temp_kelvin: 3000 });
});

test("a temperature in mireds is read in kelvins", () => {
  const on = sc.domainActions(mockHass(), "light.porch")[0];
  eq(sc.matchVars(on, "light.turn_on", { color_temp: 400 }), { vals: { brightness_pct: "", color_temp_kelvin: "2500", effect: "" }, keep: {} });
  assert.equal(sc.matchVars(on, "light.turn_on", { effect: "Gone" }), null, "an effect the light no longer has stays as stored");
});

test("a fixed action of customize stays that one, without fields", async () => {
  const el = await open(stored({ brightness_pct: 20 }), { customize: { light: [{ name: "Dim", service: "light.turn_on", service_data: { brightness_pct: 20 } }] } });
  const opt = el._edit.options.find((o) => o.key === el._edit.draft.action);
  assert.equal(opt.key, 'light.turn_on|{"brightness_pct":20}');
  assert.equal(opt.vars, undefined);
});

test("in words", () => {
  const h = mockHass();
  const info = (data, service = "light.turn_on") => sc.actionInfo(h, (k) => ({ act_on: "On" })[k] ?? k, "en", { service, data }, "light.porch");
  assert.equal(info({ brightness_pct: 20, color_temp_kelvin: 2200 }).label, "On 20 % · 2200 K");
  assert.equal(info({ effect: "Night light" }).label, "On Night light");
  assert.equal(info({ brightness_pct: 20, color_temp_kelvin: 2200 }).short, "20 %");
  assert.equal(info({}).label, "On");
});

test("an effect's name is escaped", async () => {
  const el = await open(LIGHT_SETTINGS);
  const bad = "<img src=x>";
  el._hass.states["light.porch"].attributes.effect_list = [bad];
  await el._openSlot(GARDEN, 0);
  assert.ok(!el._render().includes(bad));
});

test("the default value of a schedule on a light can still be changed at once", async () => {
  const el = await open(LIGHT_SETTINGS);
  const e = el._edit;
  const m = { def: "k", slots: [{ i: 0 }], infos: new Map([[0, { key: "k" }]]), target: "light.porch" };
  const d = el._defaultDraft(m, e.item, e.options);
  eq(d.options.map((o) => o.label), ["On 20 % · 2200 K", "On", "Off"]);
  const slots = [{ actions: [{ ...LIGHT_SETTINGS.garden_lights[0] }] }];
  assert.equal(el._applyDefault({ dflt: { ...d, action: d.options[1].key } }, slots), null);
  eq(slots[0].actions, [{ service: "light.turn_on", entity_id: "light.porch" }]);
});
