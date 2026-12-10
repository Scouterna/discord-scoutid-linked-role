/**
 * The /metrics surface: the exposition format, and that adoption leaves this
 * process as counts only.
 *
 * Metrics land in the same organisation-wide store as stdout, so the case that
 * matters most is the last-but-one: real names and member numbers go into
 * `computeAdoption`, and none of them may come out in the rendered text.
 */
import test from "node:test";
import assert from "node:assert/strict";

process.env.DOTENV_CONFIG_QUIET = "true";
process.env.TABLE_CONNECTION_STRING =
  "DefaultEndpointsProtocol=https;AccountName=unittest;AccountKey=dGVzdA==;EndpointSuffix=core.windows.net";
process.env.TABLE_NAME = "unittest";

const { Registry, escapeLabelValue, serveMetrics } =
  await import("../../src/metrics.js");
const { computeAdoption } = await import("../../src/adoption.js");
const { adoptionSeries, startAdoptionMetrics } =
  await import("../../src/adoptionmetrics.js");

const CFG = {
  SCOUTNET_FEE_ROLES: { 100: "deltagare", 200: "ledare" },
  SCOUTNET_DIVISION_ROLES: {
    deltagare: {
      questionId: "88168",
      withDiv: "Deltagare-{div}",
      withoutDiv: "Deltagare-Väntande",
    },
  },
  SCOUTNET_CATEGORY_ROLES: { ledare: ["Ledare"] },
};

const P = (fee, answers = {}, extra = {}) => ({
  fee_id: fee,
  cancelled_date: null,
  first_name: "Hemlig",
  last_name: "Persson",
  questions: answers,
  ...extra,
});

const silenced = async (fn) => {
  const { log, error } = console;
  console.log = console.error = () => {};
  try {
    return await fn();
  } finally {
    console.log = log;
    console.error = error;
  }
};

test("a counter renders HELP, TYPE and one line per label set", () => {
  const r = new Registry();
  const c = r.counter("x_total", "Things", ["area"]);
  c.inc({ area: "a" });
  c.inc({ area: "a" }, 2);
  assert.equal(
    r.render(),
    '# HELP x_total Things\n# TYPE x_total counter\nx_total{area="a"} 3\n',
  );
});

test("label values escape backslash, quote and newline", () => {
  assert.equal(escapeLabelValue('a\\b"c\nd'), 'a\\\\b\\"c\\nd');
});

test("replace drops label sets that are gone, so a removed group stops reporting", () => {
  const r = new Registry();
  const g = r.gauge("g", "G", ["group"]);
  g.replace([{ labels: { group: "A" }, value: 1 }]);
  g.replace([{ labels: { group: "B" }, value: 2 }]);
  assert.doesNotMatch(r.render(), /group="A"/);
  assert.match(r.render(), /g\{group="B"\} 2/);
});

test("adoption becomes one registered and one linked series per group", () => {
  const result = computeAdoption({
    cfg: CFG,
    linkedUsers: [{ scoutId: "1001", discordUserId: "d1" }],
    participants: {
      1001: P(100, { 88168: "7" }),
      1002: P(100, { 88168: "7" }),
      1003: P(200),
    },
  });
  const s = adoptionSeries(result);
  const find = (rows, group) => rows.find((r) => r.labels.group === group);
  assert.deepEqual(find(s.registered, "Deltagare-07"), {
    labels: { category: "deltagare", group: "Deltagare-07" },
    value: 2,
  });
  assert.equal(find(s.linked, "Deltagare-07").value, 1);
  assert.equal(find(s.registered, "Ledare").value, 1);
  assert.equal(find(s.linked, "Ledare").value, 0);
  assert.equal(s.links, 1);
});

test("every outside reason is reported, also when it is zero", () => {
  const result = computeAdoption({
    cfg: CFG,
    linkedUsers: [{ scoutId: "9999", discordUserId: "d9" }],
    participants: { 1: P(999), 2: P(null) },
  });
  const byReason = Object.fromEntries(
    adoptionSeries(result).outside.map((r) => [r.labels.reason, r.value]),
  );
  assert.deepEqual(byReason, {
    cancelled: 0,
    noFee: 1,
    unmappedFee: 1,
    notRegistered: 1,
  });
});

test("no name, member number or Discord id reaches the rendered metrics", async () => {
  const run = async () =>
    computeAdoption({
      cfg: CFG,
      linkedUsers: [
        { scoutId: "3141592", discordUserId: "271828182845" },
        { scoutId: "7777777", discordUserId: "161803398874" },
      ],
      participants: {
        3141592: P(100, { 88168: "7" }),
        2718281: P(100, { 88168: "7" }),
        1414213: P(999),
      },
    });
  const r = new Registry();
  const { done, stop } = startAdoptionMetrics(r, { run });
  await done;
  stop();
  const out = r.render();
  assert.match(out, /scoutid_adoption_linked\{.*group="Deltagare-07"\} 1/);
  // Both links count, the one without a registration included.
  assert.match(out, /^scoutid_links 2$/m);
  for (const secret of [
    "Hemlig",
    "Persson",
    "3141592",
    "2718281",
    "1414213",
    "7777777",
    "271828182845",
    "161803398874",
  ]) {
    assert.ok(!out.includes(secret), `${secret} leaked into /metrics`);
  }
});

test("a failed computation keeps the last values and counts the failure", async () => {
  let fail = false;
  const run = async () => {
    if (fail) throw new Error("ScoutNet down");
    return computeAdoption({
      cfg: CFG,
      linkedUsers: [],
      participants: { 1: P(200) },
    });
  };
  const r = new Registry();
  const { done, refresh, stop } = startAdoptionMetrics(r, {
    run,
    now: () => 1_000_000,
  });
  await done;
  stop();
  fail = true;
  await silenced(refresh);
  const out = r.render();
  assert.match(out, /scoutid_adoption_registered\{.*group="Ledare"\} 1/);
  assert.match(out, /scoutid_adoption_failures_total 1/);
  assert.match(out, /scoutid_adoption_last_success_timestamp_seconds 1000/);
});

test("the server answers /metrics and nothing else", async () => {
  const r = new Registry();
  r.gauge("up", "Up").set({}, 1);
  const server = await silenced(() => serveMetrics(r, 0));
  await new Promise((resolve) =>
    server.listening ? resolve() : server.once("listening", resolve),
  );
  const { port } = server.address();
  try {
    const ok = await fetch(`http://127.0.0.1:${port}/metrics`);
    assert.equal(ok.status, 200);
    assert.match(await ok.text(), /^up 1$/m);
    assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 404);
  } finally {
    server.close();
  }
});
