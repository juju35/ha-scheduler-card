// #40: a slot going on with the same actions as the slot ending as it starts (a slot stops at midnight, so the same
// value carried over the next day is a second slot) is not a next action, and the value runs until it really changes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { at, mockHass, NOW } from "../scripts/screenshots/mock.mjs";
import { load } from "./load.mjs";

const sc = load(["slotSignature", "slotRuns", "occurrences", "runOf", "upcoming", "scheduleModel", "zoned", "STRINGS", "SchedulerCard", "SchedulerMiniCard"]);
const plain = (v) => JSON.parse(JSON.stringify(v));
const eq = (a, b, msg) => assert.deepEqual(plain(a), plain(b), msg);

const HEATING = "switch.schedule_living_room_heating";
const tr = (k, v = {}) => String(sc.STRINGS.en[k]).replace(/\{(\w+)\}/g, (m, x) => (x in v ? v[x] : m));
const nowIn = (ms = NOW) => sc.zoned(ms, "Europe/Paris");
const hassWith = (opts = {}) => {
  const h = mockHass(opts);
  h.callWS = async () => null;
  h.formatEntityState = (s) => s.state.charAt(0).toUpperCase() + s.state.slice(1);
  return h;
};
const itemsOf = (h) => new Map(h._ws.map((x) => [x.entity_id, x]));
const card = (Cls, ms, items = true) => {
  const el = new Cls();
  el._nowMs = () => ms;
  el.setConfig({ type: "custom:x" });
  el._hass = hassWith({ now: ms });
  if (items) el._items = itemsOf(el._hass);
  el._update = function () {
    this._html = this._render();
  };
  return el;
};

// A schedule from [start, stop | null, service, data] slots, on one entity, with its full schedule (`item`: true
// builds it from the slots, null leaves the entity's attributes alone).
const sched = (slots, weekdays = ["daily"], item = true) => ({
  weekdays,
  entities: ["switch.heater"],
  item:
    item === true
      ? { timeslots: slots.map(([, , service, data = {}]) => ({ actions: [{ service, entity_id: "switch.heater", service_data: data }] })) }
      : item,
  slots: slots.map(([start, stop, service, data = {}], i) => ({ i, start, stop, action: { service, data } })),
});
const OFF_NIGHT = sched([
  [0, 420, "switch.turn_off"],
  [420, 1320, "switch.turn_on"],
  [1320, 1440, "switch.turn_off"],
]);

test("signature: service, entities and data, whatever the order of the data's keys", () => {
  const m = sched([
    [0, 60, "climate.set_temperature", { temperature: 17, hvac_mode: "heat" }],
    [60, 120, "climate.set_temperature", { hvac_mode: "heat", temperature: 17 }],
    [120, 180, "climate.set_temperature", { temperature: 18, hvac_mode: "heat" }],
  ]);
  const [a, b, c] = m.slots.map((s) => sc.slotSignature(m, s));
  assert.equal(a, b);
  assert.notEqual(a, c);
  // From the full schedule: every action's entities count, in any order.
  const item = {
    timeslots: [
      { actions: [{ service: "light.turn_on", entity_id: "light.a", service_data: { b: { y: 1, x: 2 } } }, { service: "light.turn_on", entity_id: "light.b" }] },
      { actions: [{ service: "light.turn_on", entity_id: "light.b", service_data: {} }, { service: "light.turn_on", entity_id: ["light.a"], service_data: { b: { x: 2, y: 1 } } }] },
      { actions: [{ service: "light.turn_on", entity_id: "light.c" }] },
    ],
  };
  const full = sched([[0, 60, "light.turn_on"], [60, 120, "light.turn_on"], [120, 180, "light.turn_on"]], ["daily"], item);
  const [x, y, z] = full.slots.map((s) => sc.slotSignature(full, s));
  assert.equal(x, y);
  assert.notEqual(x, z);
});

test("next actions: the midnight slot keeping the same value is left out, across the days", () => {
  // Monday 23:00: off since 22:00, the 00:00 off slot changes nothing, the next change is 07:00 tomorrow.
  const now = { wd: 0, min: 1380 };
  eq(sc.occurrences(OFF_NIGHT, now, null, 2).map((o) => [o.day, o.slot.start]), [[1, 420], [1, 1320]]);
  const run = sc.runOf(OFF_NIGHT, now, null, OFF_NIGHT.slots[2]);
  eq([run.next.day, run.next.slot.start], [1, 420]);
  // Another value at midnight is still a change.
  const warm = sched([
    [0, 420, "switch.turn_on"],
    [1320, 1440, "switch.turn_off"],
  ]);
  eq(sc.occurrences(warm, now, null, 2).map((o) => o.slot.start), [0, 1320]);
  // Two identical slots with a gap between them, or single actions (a script run twice), are both kept.
  const gap = sched([[60, 120, "switch.turn_off"], [180, 240, "switch.turn_off"], [300, null, "script.turn_on"], [400, null, "script.turn_on"]]);
  eq(sc.occurrences(gap, { wd: 0, min: 0 }, null, 1).map((o) => o.slot.start), [60, 180, 300, 400]);
});

test("run: until the day the schedule does not run, held for good, ended by a single action", () => {
  const work = { ...OFF_NIGHT, weekdays: ["mon", "tue", "wed", "thu", "fri"] };
  // Friday 23:00: Saturday is not a day of the schedule, the value stops at midnight.
  eq(plain(sc.runOf(work, { wd: 4, min: 1380 }, null, work.slots[2])), { end: 1440, next: null });
  // One slot over the whole day, every day: it never ends.
  const always = sched([[0, 1440, "switch.turn_off"]]);
  eq(plain(sc.runOf(always, { wd: 0, min: 600 }, null, always.slots[0])), { end: null, next: null });
  eq(sc.occurrences(always, { wd: 0, min: 600 }, null), []);
  // Off until midnight, then the same off as a single action: off until the next change.
  const point = sched([[1320, 1440, "switch.turn_off"], [0, null, "switch.turn_off"], [420, null, "switch.turn_on"]]);
  const run = sc.runOf(point, { wd: 0, min: 1380 }, null, point.slots[0]);
  eq([run.end, run.next.day, run.next.slot.start], [null, 1, 420]);
});

test("cards: the full card's state line and weekly stats, the mini card's list", () => {
  // Monday 23:00 in the mock: 17 °C since 22:30; tomorrow 00:00 is 17 °C again, 20 °C at 06:30.
  const late = at("23:00");
  const el = card(sc.SchedulerCard, late);
  el._models();
  const m = el._all.find((x) => x.id === HEATING);
  assert.equal(el._stateLine(m, nowIn(late)), "17 °C now · 20 °C Tue at 06:30");
  eq(el._weekStats(m, nowIn(late)), ["17 °C", "until Tue 06:30"]);
  // Mid-afternoon the change at 17:30 is the same day, as before.
  const day = card(sc.SchedulerCard, NOW);
  day._models();
  assert.equal(day._stateLine(day._all.find((x) => x.id === HEATING), nowIn()), "20 °C now · 17 °C at 22:30");
  // The mini card lists 06:30, not the 00:00 slot.
  const h = hassWith({ now: late });
  const models = Object.keys(h.states)
    .filter((id) => id.startsWith("switch.schedule_"))
    .map((id) => sc.scheduleModel(h, {}, id, tr, "en", itemsOf(h).get(id) || null));
  const next = sc.upcoming(models, nowIn(late), h, 10).filter((o) => o.m.id === HEATING);
  eq(next.map((o) => [o.day, o.slot.start]), [[1, 390], [1, 510], [1, 1050]]);
  const mini = card(sc.SchedulerMiniCard, late);
  assert.ok(!/data-key="nx-switch\.schedule_living_room_heating-1440"/.test(mini._render()));
});

test("without the full schedule, slots are never merged: the attributes do not tell what a slot does", () => {
  // light.a off until midnight, then light.b off: the `actions` attribute shows the same light.turn_off twice.
  const attrs = {
    weekdays: ["daily"],
    entities: ["light.a", "light.b"],
    item: null,
    slots: [
      { i: 0, start: 1320, stop: 1440, action: { service: "light.turn_off", data: {} } },
      { i: 1, start: 0, stop: 120, action: { service: "light.turn_off", data: {} } },
    ],
  };
  const now = { wd: 0, min: 1380 };
  assert.equal(sc.slotSignature(attrs, attrs.slots[0]), null);
  eq(sc.occurrences(attrs, now, null, 2).map((o) => [o.day, o.slot.start]), [[1, 0], [1, 1320]]);
  eq(plain(sc.runOf(attrs, now, null, attrs.slots[0])).end, 1440);
  // With the full schedule, the two slots act on other entities: still two changes.
  const off = (e) => ({ actions: [{ service: "light.turn_off", entity_id: e, service_data: {} }] });
  const full = { ...attrs, item: { timeslots: [off("light.a"), off("light.b")] } };
  eq(sc.occurrences(full, now, null, 2).map((o) => [o.day, o.slot.start]), [[1, 0], [1, 1320]]);
  // Same first action, another second one: not the same slot.
  const two = (t) => ({
    actions: [
      { service: "climate.set_hvac_mode", entity_id: "climate.x", service_data: { hvac_mode: "heat" } },
      { service: "climate.set_temperature", entity_id: "climate.x", service_data: { temperature: t } },
    ],
  });
  const climate = { ...attrs, entities: ["climate.x"], item: { timeslots: [two(17), two(20)] } };
  eq(sc.occurrences(climate, now, null, 2).map((o) => [o.day, o.slot.start]), [[1, 0], [1, 1320]]);
  // The same single entity and action, from the attributes alone: kept too, the full schedule decides.
  const one = sched([[0, 420, "switch.turn_off"], [420, 1320, "switch.turn_on"], [1320, 1440, "switch.turn_off"]], ["daily"], null);
  eq(sc.occurrences(one, now, null, 2).map((o) => [o.day, o.slot.start]), [[1, 0], [1, 420], [1, 1320]]);
});

test("cards: until the full schedules come, the midnight slot is listed as it was", () => {
  const late = at("23:00");
  const el = card(sc.SchedulerCard, late, false);
  el._models();
  assert.equal(el._stateLine(el._all.find((x) => x.id === HEATING), nowIn(late)), "17 °C now · 17 °C Tue at 00:00");
  const mini = card(sc.SchedulerMiniCard, late, false);
  assert.ok(/data-key="nx-switch\.schedule_living_room_heating-1440"/.test(mini._render()));
});

test("pause or single: nothing runs after the last slot, the value ends with it", () => {
  const slots = [
    [0, 420, "switch.turn_off"],
    [420, 1320, "switch.turn_on"],
    [1320, 1440, "switch.turn_off"],
  ];
  const now = { wd: 0, min: 1380 };
  for (const repeat of ["pause", "single"]) {
    const m = { ...sched(slots), opts: { repeat } };
    eq(plain(sc.runOf(m, now, null, m.slots[2])), { end: 1440, next: null }, repeat);
    eq(sc.occurrences(m, now, null), [], repeat);
    // Earlier in the day: the slots left today, then nothing.
    eq(sc.occurrences(m, { wd: 0, min: 300 }, null).map((o) => [o.day, o.slot.start]), [[0, 420], [0, 1320]], repeat);
  }
  // Repeated: the next day goes on.
  const m = { ...sched(slots), opts: { repeat: "repeat" } };
  eq([sc.runOf(m, now, null, m.slots[2]).next.day, sc.runOf(m, now, null, m.slots[2]).next.slot.start], [1, 420]);
  // A last slot that is a single action ends the schedule when it runs.
  const point = { ...sched([[60, 120, "switch.turn_on"], [600, null, "script.turn_on"]]), opts: { repeat: "pause" } };
  eq(sc.occurrences(point, { wd: 0, min: 0 }, null).map((o) => [o.day, o.slot.start]), [[0, 60], [0, 600]]);
  // With an end date ahead, it goes on every day up to that date, then ends with the last slot of that day.
  const dated = { ...sched(slots), opts: { repeat: "pause" }, to: "2026-12-10" };
  const mon = { wd: 0, min: 1380, date: "2026-12-07" };
  eq([sc.runOf(dated, mon, null, dated.slots[2]).next.day, sc.runOf(dated, mon, null, dated.slots[2]).next.slot.start], [1, 420]);
  const lastRun = sc.slotRuns(dated, mon, null).at(-1);
  eq([lastRun.day, lastRun.slot.start, sc.slotRuns(dated, mon, null).final], [3, 1320, true]);
  // On the end date itself: ends with today's last slot.
  eq(plain(sc.runOf(dated, { wd: 3, min: 1380, date: "2026-12-10" }, null, dated.slots[2])), { end: 1440, next: null });
});

test("a full schedule not matching the entity's slots (just edited) is not used", () => {
  const m = sched([[1320, 1440, "switch.turn_off"], [0, 120, "switch.turn_off"], [120, 600, "switch.turn_on"]]);
  m.item = { timeslots: m.item.timeslots.slice(0, 2) };
  assert.equal(m.slots.map((s) => sc.slotSignature(m, s)).every((x) => x === null), true);
});

test("runs and signatures are worked out once per model and moment", () => {
  const m = sched([[0, 420, "switch.turn_off"], [420, 1320, "switch.turn_on"], [1320, 1440, "switch.turn_off"]]);
  const now = { wd: 0, min: 1380 };
  const runs = sc.slotRuns(m, now, null);
  assert.equal(sc.slotRuns(m, { ...now }, null), runs);
  assert.notEqual(sc.slotRuns(m, { wd: 0, min: 1381 }, null), runs);
  assert.notEqual(sc.slotRuns(m, now, {}), runs);
  // One signature per slot, not one per day: the full schedule's actions are read once.
  let reads = 0;
  const actions = m.item.timeslots[0].actions;
  const item = { timeslots: [{ get actions() { reads++; return actions; } }, ...m.item.timeslots.slice(1)] };
  const counted = { ...m, item };
  sc.slotRuns(counted, now, null);
  sc.slotRuns(counted, { wd: 1, min: 0 }, null);
  assert.equal(reads, 1);
  // Another full schedule (read again from the component): worked out again.
  const next = { timeslots: m.item.timeslots.map((ts) => ({ actions: ts.actions.map((a) => ({ ...a, service: "switch.toggle" })) })) };
  counted.item = next;
  assert.notEqual(sc.slotRuns(counted, now, null), sc.slotRuns({ ...m }, now, null));
  assert.equal(sc.slotSignature(counted, counted.slots[0]), sc.slotSignature({ ...m, item: next }, m.slots[0]));
});
