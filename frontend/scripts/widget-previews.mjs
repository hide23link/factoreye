// 「＋ ウィジェット」などで出す見本の画像（public/widget-previews/）を撮り直す。
//
// 手元の使い捨ての環境にサンプルデータを入れ、本物の部品を 1 つずつ置いて撮る。
// 撮影用の DB は中身を消してから入れるので、本番や実データのある環境には絶対に向けないこと
// （DB の名前に "preview" があり、API と画面が localhost で、API がその DB を見ているときだけ動く）。
//
// 使い方（リポジトリの直下で）:
//   1. 別名で立てる: docker compose -p fe-preview -f docker-compose.yml -f <ポートを変える yml> up -d postgres backend
//      （yml では backend を 127.0.0.1:8055、FRONTEND_URL=http://localhost:3055、INGEST_AUTH=off にする）
//   2. cd frontend && VITE_API_URL=http://localhost:8055 npx vite --port 3055 --strictPort
//   3. node frontend/scripts/widget-previews.mjs   （e2e/ で npm ci 済みであること）
//   4. 片付け: docker compose -p fe-preview down -v
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(new URL("../../e2e/package.json", import.meta.url));
const { chromium } = require("@playwright/test");

const API = process.env.PREVIEW_API ?? "http://localhost:8055";
const APP = process.env.PREVIEW_APP ?? "http://localhost:3055";
const PG_CONTAINER = process.env.PG_CONTAINER ?? "fe-preview-postgres-1";
const OUT = fileURLToPath(new URL("../public/widget-previews/", import.meta.url));
if (!PG_CONTAINER.includes("preview")) throw new Error("撮影用（名前に preview を含む）の DB だけに使います");
for (const url of [API, APP]) {
  if (!["localhost", "127.0.0.1"].includes(new URL(url).hostname)) throw new Error(`手元の環境だけに使います: ${url}`);
}

const sql = (text) => execFileSync("docker", ["exec", "-i", PG_CONTAINER, "psql", "-U", "factoreye", "-q", "-v", "ON_ERROR_STOP=1"], { input: text });
async function api(method, path, body) {
  const res = await fetch(`${API}${path}`, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

// ── サンプルデータ ──
sql("TRUNCATE sensors, dashboards, line_configs, ingest_devices CASCADE;");
// 消した直後なのにセンサーが返るなら、API は別の DB を見ている。何も書かずにやめる
if ((await api("GET", "/api/sensors")).length > 0) throw new Error("API が撮影用の DB を見ていません");

const sensors = {};
async function sensor(key, name, unit, extra = {}) {
  sensors[key] = (await api("POST", "/api/sensors", { name, ingestKey: key, unit, ...extra })).id;
}

/**
 * 過去 6 時間分の測定値を入れる。value は SQL の式（t = 今から何分前か）、every は秒、skip は欠かす時間（分前の範囲）。
 * 撮影の間に「受信なし」にならないよう、2 分先まで入れる
 */
function readings(key, value, every = 10, skip = []) {
  const holes = skip.map(([from, to]) => `AND NOT (t <= ${from} AND t > ${to})`).join(" ");
  sql(`INSERT INTO readings (sensor_id, value, recorded_at)
       SELECT '${sensors[key]}', ${value}, at FROM (
         SELECT at, extract(epoch FROM now() - at) / 60 AS t
         FROM generate_series(date_trunc('minute', now()) - interval '6 hours', date_trunc('minute', now()) + interval '3 minutes', interval '${every} seconds') AS at
       ) s WHERE true ${holes};`);
}
const wave = (base, amp, period) => `round((${base} + ${amp} * sin(t / ${period}) + ${amp} * 0.35 * sin(t / ${period / 5.3}) + ${amp} * 0.06 * random())::numeric, 2)`;

await sensor("temp", "第1ライン 温度", "°C", { thresholdMinWarning: 20, thresholdMaxWarning: 28, thresholdMaxCritical: 31 });
await sensor("hum", "第1ライン 湿度", "%", { thresholdMaxWarning: 60 });
await sensor("pres", "コンプレッサー 圧力", "MPa", { thresholdMaxWarning: 0.75, thresholdMaxCritical: 0.9 });
await sensor("press2", "プレス2 温度", "°C", { thresholdMaxWarning: 55, thresholdMaxCritical: 65 });
await sensor("furnace", "恒温槽 温度", "°C", { thresholdMaxWarning: 30 });
readings("temp", wave(25.5, 1.6, 55));
readings("hum", wave(48, 6, 70));
readings("pres", wave(0.64, 0.05, 30));
readings("press2", `CASE WHEN t < 25 THEN 68.4 - t * 0.2 ELSE ${wave(47, 4, 40)} END`);
readings("furnace", wave(23, 0.8, 90));

for (const [key, name] of [["run1", "プレス1 稼働"], ["run2", "プレス2 稼働"], ["run3", "コンベア 稼働"], ["run4", "梱包機 稼働"]]) await sensor(key, name, "0/1");
readings("run1", "CASE WHEN t BETWEEN 40 AND 46 THEN 0 ELSE 1 END");
readings("run2", "CASE WHEN t BETWEEN 22 AND 32 THEN 0 ELSE 1 END", 10, [[55, 48]]);
readings("run3", "CASE WHEN t BETWEEN 35 AND 52 OR t < 6 THEN 0 ELSE 1 END");
readings("run4", "1", 10, [[30, 18]]);

await sensor("count", "第1ライン 生産数", "個");
await sensor("count2", "第2ライン 生産数", "個");
readings("count", "1", 30, [[190, 165], [62, 50]]);
readings("count2", "1", 45, [[260, 235], [110, 100]]);

for (const n of [1, 2, 3, 4]) await sensor(`hb${n}`, `ノード0${n} ハートビート`, "回");
readings("hb1", "1", 60);
readings("hb2", "1", 60, [[40, 34]]);
readings("hb3", "1", 60, [[52, 49], [25, 14]]);
readings("hb4", "1", 60, [[10, -3]]);

// グラフの種類の見本（5 分ごとの値にして、棒や階段の形が分かるようにする）
await sensor("kw1", "第1ライン 電力", "kW");
await sensor("kw2", "第2ライン 電力", "kW");
readings("kw1", wave(42, 9, 9), 300);
readings("kw2", wave(26, 7, 6), 300);

// ライン（投入 → 洗浄 → 加工 3 台 → 出口）
const stations = [
  ["in", "投入", 30, [[62, 50]]],
  ["wash", "洗浄", 30, [[190, 182]]],
  ["m1", "加工 1号", 90, []],
  ["m2", "加工 2号", 90, [[190, 165], [62, 50]]],
  ["m3", "加工 3号", 90, [[120, 112]]],
  ["out", "出口", 30, [[188, 165], [60, 50]]],
];
const station = {};
for (const [id, name, base, skip] of stations) {
  await sensor(`${id}-n`, `${name} 個数`, "個");
  await sensor(`${id}-s`, `${name} 間隔`, "秒");
  readings(`${id}-n`, "1", base, skip);
  // 加工 2号は、直近 25 分が遅れ
  readings(`${id}-s`, id === "m2" ? `CASE WHEN t < 25 THEN 112 + 8 * random() ELSE 88 + 5 * random() END` : `${base} - 1 + 2.5 * random()`, base, skip);
  station[id] = { id, name, countSensorId: sensors[`${id}-n`], cycleSensorId: sensors[`${id}-s`], perSignal: 1, baseSeconds: base, items: [] };
}
await sensor("m2-temp", "加工 2号 温度", "°C", { thresholdMaxWarning: 60 });
await sensor("m2-amp", "加工 2号 電流", "A", { thresholdMaxWarning: 16 });
await sensor("m2-run", "加工 2号 運転", "0/1");
await sensor("m2-err", "加工 2号 異常コード", "番");
readings("m2-temp", wave(48, 2.5, 8));
readings("m2-amp", wave(12.4, 0.8, 5));
readings("m2-run", "1");
readings("m2-err", "0");
station.m2.items = [["temp", "value", "温度"], ["amp", "value", "電流"], ["run", "run", "運転"], ["err", "alarm", "異常"]].map(([id, kind, name]) => ({
  id, kind, name, sensorId: sensors[`m2-${id}`], codes: kind === "alarm" ? "1=過負荷, 2=扉が開" : "",
}));

const stage = (id, name, ids) => ({ id, name, stations: ids.map((s) => station[s]) });
const simpleLine = (id, name, countKey, base) => ({
  id, name, baseSeconds: base, stopSeconds: 180, offlineSeconds: 0, shiftTarget: 900,
  stages: [{ id: "a", name: "出口", stations: [{ id: `${id}-1`, name: "出口", countSensorId: sensors[countKey], cycleSensorId: null }] }],
});
await api("PUT", "/api/lines", {
  revision: 0,
  definition: {
    shifts: [],
    lines: [
      {
        id: "l1", name: "第1ライン", baseSeconds: 30, stopSeconds: 180, offlineSeconds: 0, shiftTarget: 1200, outputStageId: "s4",
        stages: [stage("s1", "投入", ["in"]), stage("s2", "洗浄", ["wash"]), stage("s3", "加工", ["m1", "m2", "m3"]), stage("s4", "出口", ["out"])],
      },
      simpleLine("l2", "第2ライン", "count", 30),
      simpleLine("l3", "第3ライン", "count2", 45),
    ],
  },
});

// 機器（配置図・機器の系統）
const devices = {};
for (const [key, name, keys] of [
  ["press", "プレス", ["press2", "run1", "run2"]],
  ["comp", "コンプレッサー", ["pres", "furnace"]],
  ["env", "環境センサー", ["temp", "hum", "hb1", "hb2", "hb3", "run3", "run4"]],
  ["node4", "ノード04", ["hb4"]],
  ["line", "ライン装置", [...Object.keys(sensors).filter((k) => /^(in|wash|m1|m2|m3|out)-/.test(k)), "count", "count2", "kw1", "kw2"]],
]) {
  const device = await api("POST", "/api/devices", { name, line: "第1工場" });
  await api("POST", `/api/devices/${device.id}/sensors`, { ingestKeys: keys });
  devices[key] = device.id;
}

// 登録した直後だと、登録より前の時間は帯の対象外になる
sql("UPDATE sensors SET created_at = now() - interval '7 days';");

const alarm = (key, value, severity, minutes) =>
  sql(`INSERT INTO alarms (id, sensor_id, triggered_at, value, status, threshold_breached, severity)
       SELECT gen_random_uuid(), '${sensors[key]}', now() - interval '${minutes} minutes', ${value}, 'ACTIVE', 'MAX', '${severity}'
       WHERE NOT EXISTS (SELECT 1 FROM alarms WHERE sensor_id = '${sensors[key]}' AND resolved_at IS NULL);`);
alarm("press2", 68.4, "CRITICAL", 25);
alarm("pres", 0.78, "WARNING", 40);
alarm("hum", 61, "WARNING", 95);

// ── 撮るもの（名前は、画面の部品の種類と、グラフの種類） ──
const hour = new Date().getHours();
const single = (key, config = {}) => ({ sensorId: sensors[key], config });
const multi = (keys, config = {}) => ({ sensorId: sensors[keys[0]], config: { sensorIds: keys.map((k) => sensors[k]), ...config } });
const line = (config = {}) => ({ config: { lineId: "l1", ...config } });
const widgets = {
  SensorGraph: [6, 7, multi(["temp", "hum"], { showLegendTable: false })],
  StatValue: [3, 4, single("temp", { timeRangeHours: 1, decimals: 1 })],
  TapeGauge: [3, 3, single("temp", { decimals: 1 })],
  Gauge: [4, 6, single("pres", { decimals: 2, gaugeMin: 0, gaugeMax: 1 })],
  FloorPlan: [6, 8, { config: {
    floorRooms: [{ id: "room-1", name: "加工室", x: 3, y: 5, w: 45, h: 55 }, { id: "room-2", name: "検査室", x: 52, y: 5, w: 45, h: 55 }, { id: "room-3", name: "出荷場", x: 3, y: 65, w: 94, h: 30 }],
    floorPlacements: {
      [`device:${devices.press}`]: { x: 8, y: 18 }, [`device:${devices.line}`]: { x: 22, y: 40 }, [`device:${devices.env}`]: { x: 60, y: 25 },
      [`device:${devices.comp}`]: { x: 10, y: 76 }, [`device:${devices.node4}`]: { x: 62, y: 76 },
    },
  } }],
  DeviceTree: [8, 6, { config: {} }],
  AlarmAlert: [4, 7, { config: {} }],
  ProductionStatus: [4, 4, single("run1", { onThreshold: 0 })],
  ProductionPlan: [6, 9, single("count", { dailyTarget: 1200, workStartHour: Math.max(0, hour - 5), workEndHour: Math.min(24, hour + 4) })],
  StateTimeline: [6, 5, multi(["run1", "run2", "run3", "run4"])],
  TargetStrip: [6, 5, multi(["hb1", "hb2", "hb3", "hb4"], { stripJudge: "interval", stripMaxGapSeconds: 90, stripBucketMinutes: 1 })],
  LineKpi: [7, 7, line()],
  LineFlow: [8, 6, line()],
  LineChart: [6, 9, line()],
  LineHistory: [4, 10, line()],
  LineMeasure: [4, 6, line({ lineStationId: "m2" })],
  LineList: [6, 5, line()],
};
const graph = (config) => [5, 6, multi(["kw1", "kw2"], { showLegendTable: false, axisMode: "shared", ...config })];
Object.assign(widgets, {
  "graph-line": graph({ lineShape: "linear" }),
  "graph-smooth": graph({ lineShape: "smooth" }),
  "graph-step": graph({ lineShape: "step" }),
  "graph-area": graph({ graphType: "area", lineShape: "linear" }),
  "graph-bar": graph({ graphType: "bar" }),
  "graph-areaStack": graph({ graphType: "area", lineShape: "linear", stack: "normal" }),
  "graph-areaPercent": graph({ graphType: "area", lineShape: "linear", stack: "percent" }),
  "graph-barStack": graph({ graphType: "bar", stack: "normal" }),
  "graph-barPercent": graph({ graphType: "bar", stack: "percent" }),
});

// ── 撮影 ──
const boards = {};
for (const [name, [width, height, rest]] of Object.entries(widgets)) {
  const dashboard = await api("POST", "/api/dashboards", { name: `見本 ${name}` });
  const widget = await api("POST", `/api/dashboards/${dashboard.id}/widgets`, {
    type: name.startsWith("graph-") ? "SensorGraph" : name,
    gridColumn: 1, gridRow: 1, gridWidth: width, gridHeight: height, ...rest,
  });
  boards[name] = [dashboard.id, widget.id];
}

const only = process.argv.slice(2);
const browser = await chromium.launch();
for (const theme of ["dark", "light"]) {
  mkdirSync(`${OUT}${theme}`, { recursive: true });
  for (const [name, [dashboardId, widgetId]] of Object.entries(boards)) {
    if (only.length && !only.includes(name)) continue;
    const context = await browser.newContext({ viewport: { width: 1440, height: 1300 }, locale: "ja-JP", timezoneId: "Asia/Tokyo" });
    await context.addInitScript(([t, id]) => {
      localStorage.setItem("factoreye.theme", t);
      localStorage.setItem("factoreye.lastDashboardId", id);
    }, [theme, dashboardId]);
    const page = await context.newPage();
    await page.goto(APP);
    const card = page.locator(`[data-widget-id="${widgetId}"]`);
    await card.waitFor();
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.waitForTimeout(2500);
    await card.screenshot({ path: `${OUT}${theme}/${name}.jpg`, type: "jpeg", quality: 85, animations: "disabled" });
    console.log(theme, name);
    await context.close();
  }
}
await browser.close();
