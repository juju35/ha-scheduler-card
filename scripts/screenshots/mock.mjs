// Mock Scheduler component entities for the screenshots and the tests: six neutral schedules (heating, blinds,
// garden lights, water heater, away mode) on a fixed clock (NOW, a Monday at 17:40), with the attributes the
// component's switch.schedule_* entities carry, and the full schedules its `scheduler` websocket command returns.
export const TIME_ZONE = "Europe/Paris";
export const NOW = Date.parse("2026-06-15T17:40:00+02:00");
// A moment of the mock day (local time "HH:MM", or the next day with `day: 1`).
export const at = (time, day = 0) => NOW + (Date.parse(`2026-06-15T${time}:00+02:00`) - NOW) + day * 86400000;
const SUNRISE = "05:47";
const SUNSET = "21:56";

const st = (entity_id, state, attributes = {}) => ({ entity_id, state: String(state), attributes, last_changed: new Date(NOW).toISOString() });

// The entities the schedules act on.
const TARGETS = {
  "climate.living_room": st("climate.living_room", "heat", {
    friendly_name: "Living room", icon: "mdi:fire", temperature: 20, current_temperature: 19.5, min_temp: 7, max_temp: 30,
    target_temp_step: 0.5, hvac_modes: ["off", "heat"],
  }),
  "climate.bedroom": st("climate.bedroom", "heat", {
    friendly_name: "Bedroom", icon: "mdi:fire", temperature: 17, current_temperature: 18, min_temp: 7, max_temp: 30, target_temp_step: 0.5,
    hvac_modes: ["off", "heat"], preset_modes: ["comfort", "eco", "away"], preset_mode: "eco",
  }),
  "cover.living_room_blinds": st("cover.living_room_blinds", "open", { friendly_name: "Living room blinds", icon: "mdi:blinds", current_position: 100 }),
  "light.garden": st("light.garden", "off", { friendly_name: "Garden lights", icon: "mdi:lightbulb" }),
  "light.terrace": st("light.terrace", "off", { friendly_name: "Terrace wall light", icon: "mdi:wall-sconce-flat" }),
  "light.porch": st("light.porch", "off", {
    friendly_name: "Porch light", icon: "mdi:outdoor-lamp", supported_color_modes: ["color_temp", "rgbw"], min_color_temp_kelvin: 2200,
    max_color_temp_kelvin: 6500, effect_list: ["Candlelight", "Cozy", "Night light", "Relax"],
  }),
  "water_heater.boiler": st("water_heater.boiler", "off", { friendly_name: "Water heater", icon: "mdi:water", operation_list: ["eco", "electric"] }),
  "input_boolean.away_mode": st("input_boolean.away_mode", "off", { friendly_name: "Away mode", icon: "mdi:home" }),
  // Entities of the schedules' conditions.
  "group.family": st("group.family", "home", { friendly_name: "Family" }),
  "sensor.outdoor_temperature": st("sensor.outdoor_temperature", "12", { friendly_name: "Outdoor temperature", unit_of_measurement: "°C" }),
};

// Conditions, dates and repetition of some schedules (the full schedule of the websocket command only).
const cond = (entity_id, match_type, value) => ({ entity_id, match_type, value });
const EXTRA = {
  living_room_heating: { conditions: [cond("group.family", "is", "home")] },
  garden_lights: { end_date: "2026-12-31" },
  water_heater: { conditions: [cond("sensor.outdoor_temperature", "below", 15)] },
  away_mode: { start_date: "2026-12-20", end_date: "2027-01-04", repeat_type: "pause" },
};

const temp = (entity_id, temperature) => ({ service: "climate.set_temperature", entity_id, service_data: { temperature } });
const preset = (entity_id, preset_mode) => ({ service: "climate.set_preset_mode", entity_id, service_data: { preset_mode } });
const call = (service, entity_id) => ({ service, entity_id, service_data: {} });

// [slug, name, weekdays, [start, stop | null, action], enabled]
const SCHEDULES = [
  ["living_room_heating", "Living room heating", ["workday"], [
    ["00:00:00", "06:30:00", temp("climate.living_room", 17)],
    ["06:30:00", "08:30:00", temp("climate.living_room", 20)],
    ["08:30:00", "17:30:00", temp("climate.living_room", 17)],
    ["17:30:00", "22:30:00", temp("climate.living_room", 20)],
    ["22:30:00", "00:00:00", temp("climate.living_room", 17)],
  ], true],
  ["bedroom_heating", "Bedroom heating", ["daily"], [
    ["06:00:00", null, preset("climate.bedroom", "comfort")],
    ["07:30:00", null, preset("climate.bedroom", "eco")],
    ["21:00:00", null, preset("climate.bedroom", "comfort")],
    ["23:00:00", null, preset("climate.bedroom", "eco")],
  ], true],
  ["living_room_blinds", "Living room blinds", ["daily"], [
    ["07:30:00", null, call("cover.open_cover", "cover.living_room_blinds")],
    ["18:45:00", null, call("cover.close_cover", "cover.living_room_blinds")],
  ], true],
  ["garden_lights", "Garden lights", ["daily"], [["18:00:00", "23:30:00", call("light.turn_on", "light.garden")]], true],
  ["water_heater", "Water heater", ["daily"], [["02:00:00", "06:00:00", call("water_heater.turn_on", "water_heater.boiler")]], true],
  ["away_mode", "Away mode", ["mon", "tue", "wed", "thu", "fri"], [["sunrise+03:13:00", "17:00:00", call("input_boolean.turn_on", "input_boolean.away_mode")]], false],
];

const ws = SCHEDULES.map(([slug, name, weekdays, slots, enabled], k) => ({
  schedule_id: `a1b2c${k}`,
  entity_id: `switch.schedule_${slug}`,
  name,
  weekdays,
  start_date: EXTRA[slug]?.start_date ?? null,
  end_date: EXTRA[slug]?.end_date ?? null,
  repeat_type: EXTRA[slug]?.repeat_type ?? "repeat",
  enabled,
  tags: k < 2 ? ["heating"] : [],
  timeslots: slots.map(([start, stop, action]) => ({
    start,
    stop,
    conditions: EXTRA[slug]?.conditions ?? [],
    condition_type: EXTRA[slug]?.conditions ? "and" : null,
    track_conditions: false,
    actions: [action],
  })),
  next_entries: [],
  timestamps: [],
}));

const minutes = (t) => {
  const r = /^(sunrise|sunset)([+-])(\d{2}):(\d{2})/.exec(t);
  if (r) return minutes(r[1] === "sunrise" ? SUNRISE : SUNSET) + (r[2] === "-" ? -1 : 1) * (Number(r[3]) * 60 + Number(r[4]));
  return Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
};
// Minutes of the day, local time of the mock.
const localMin = (ms) => {
  const local = new Date(ms + 2 * 3600000);
  return local.getUTCHours() * 60 + local.getUTCMinutes();
};

// The switch.schedule_* entities at `now`: `current_slot` is the slot (with an end) the clock is in, as the component
// sets it (the mock day is a Monday, a workday).
const schedulesAt = (now) =>
  Object.fromEntries(
    SCHEDULES.map(([slug, name, weekdays, slots, enabled], k) => {
      const id = `switch.schedule_${slug}`;
      const m = localMin(now);
      const current = enabled
        ? slots.findIndex(([start, stop]) => stop && m >= minutes(start) && m < (minutes(stop) || 1440))
        : -1;
      return [
        id,
        st(id, enabled ? "on" : "off", {
          weekdays,
          timeslots: slots.map(([start, stop]) => (stop ? `${start} - ${stop}` : start)),
          entities: [...new Set(slots.map(([, , a]) => a.entity_id))],
          actions: slots.map(([, , a]) => (Object.keys(a.service_data).length ? { service: a.service, data: a.service_data } : { service: a.service })),
          current_slot: current < 0 ? null : current,
          next_slot: null,
          next_trigger: null,
          tags: ws[k].tags,
          friendly_name: name,
          icon: "mdi:calendar-clock",
        }),
      ];
    }),
  );

// The mock's sun: day between sunrise and sunset of the mock day.
const sunState = (ms) => (localMin(ms) >= minutes(SUNRISE) && localMin(ms) < minutes(SUNSET) ? "above_horizon" : "below_horizon");

// The garden lights on two lights with their own brightness (#23): the main lights at full, the terrace's wall light
// dimmed, for the entity by entity editor.
export const MULTI_ACTIONS = {
  garden_lights: [
    { service: "light.turn_on", entity_id: "light.garden", service_data: { brightness: 255 } },
    { service: "light.turn_on", entity_id: "light.terrace", service_data: { brightness: 38.25 } },
  ],
};

// The porch light as a night light: its brightness and its color temperature (#67).
export const LIGHT_SETTINGS = {
  garden_lights: [{ service: "light.turn_on", entity_id: "light.porch", service_data: { brightness: 51, color_temp_kelvin: 2200 } }],
};

// `values`: entity states to change ({ entity_id: state }); `conditions`: per schedule slug, conditions to put on
// its slots and whether they are tracked ({ slug: { conditions?, track? } }), for the condition status capture;
// `actions`: per schedule slug, the actions of every one of its slots ({ slug: [action, …] }).
export const mockHass = ({ language = "en", dark = false, now = NOW, schedules: only, sun = true, values = {}, conditions = null, actions = null } = {}) => {
  const schedules = schedulesAt(now);
  let items = conditions
    ? ws.map((item) => {
        const c = conditions[item.entity_id.replace("switch.schedule_", "")];
        if (!c) return item;
        const conds = c.conditions ?? item.timeslots[0]?.conditions ?? [];
        return { ...item, timeslots: item.timeslots.map((ts) => ({ ...ts, conditions: conds, condition_type: conds.length ? "and" : null, track_conditions: !!c.track })) };
      })
    : ws;
  if (actions) {
    items = items.map((item) => {
      const a = actions[item.entity_id.replace("switch.schedule_", "")];
      return a ? { ...item, timeslots: item.timeslots.map((ts) => ({ ...ts, actions: a.map((x) => ({ ...x })) })) } : item;
    });
    for (const [slug, a] of Object.entries(actions)) {
      const s = schedules[`switch.schedule_${slug}`];
      if (!s) continue;
      const first = a[0];
      schedules[`switch.schedule_${slug}`] = {
        ...s,
        attributes: {
          ...s.attributes,
          entities: [...new Set(a.map((x) => x.entity_id))],
          actions: s.attributes.actions.map(() => ({ service: first.service, ...(first.service_data ? { data: first.service_data } : {}) })),
        },
      };
    }
  }
  const states = { ...TARGETS, ...(only ? Object.fromEntries(Object.entries(schedules).filter(([id]) => only.includes(id))) : schedules) };
  states["binary_sensor.workday_sensor"] = st("binary_sensor.workday_sensor", "on", { workdays: ["mon", "tue", "wed", "thu", "fri"] });
  if (sun)
    states["sun.sun"] = st("sun.sun", sunState(now), {
      next_rising: `2026-06-16T${SUNRISE}:00+02:00`,
      next_setting: `2026-06-15T${SUNSET}:00+02:00`,
    });
  for (const [id, value] of Object.entries(values)) states[id] = { ...states[id], state: value };
  return {
    states,
    entities: {},
    language,
    locale: { language, time_format: "24", time_zone: "server" },
    config: { time_zone: TIME_ZONE, unit_system: { temperature: "°C" } },
    themes: { darkMode: dark },
    // The `scheduler` websocket command's answer (plain data: the harness wraps it in callWS).
    _ws: items,
  };
};
