import test from "node:test";
import assert from "node:assert/strict";
import { createTelemetry } from "./otel.mjs";

function setup(env = {}) {
  const posts = [];
  const fetch = async (url, init) => {
    posts.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return { ok: true, status: 200 };
  };
  const t = createTelemetry({ env: { OTEL_EXPORTER_OTLP_ENDPOINT: "http://col:4318/", ...env }, fetch });
  return { t, posts };
}
const attr = (list, key) => list.find((a) => a.key === key)?.value;

test("spans export to /v1/traces with headers and resource", async () => {
  const { t, posts } = setup({
    OTEL_SERVICE_NAME: "svc",
    OTEL_RESOURCE_ATTRIBUTES: "env=prod,team=a%20b",
    OTEL_EXPORTER_OTLP_HEADERS: "authorization=Bearer%20x,k=v",
  });
  const span = t.startSpan("GET /x", { kind: "server", attributes: { "http.route": "/x", n: 3, ok: true, f: 1.5 } });
  span.setAttribute("http.response.status_code", 200);
  span.setStatus("error", "boom");
  span.end();
  await t.flush();
  assert.equal(posts.length, 1);
  const p = posts[0];
  assert.equal(p.url, "http://col:4318/v1/traces");
  assert.equal(p.headers.authorization, "Bearer x");
  assert.equal(p.headers.k, "v");
  const rs = p.body.resourceSpans[0];
  assert.equal(attr(rs.resource.attributes, "service.name").stringValue, "svc");
  assert.equal(attr(rs.resource.attributes, "team").stringValue, "a b");
  const s = rs.scopeSpans[0].spans[0];
  assert.match(s.traceId, /^[0-9a-f]{32}$/);
  assert.match(s.spanId, /^[0-9a-f]{16}$/);
  assert.equal(s.kind, 2);
  assert.equal(typeof s.startTimeUnixNano, "string");
  assert.equal(typeof s.endTimeUnixNano, "string");
  assert.deepEqual(s.status, { code: 2, message: "boom" });
  assert.equal(attr(s.attributes, "n").intValue, "3");
  assert.equal(attr(s.attributes, "f").doubleValue, 1.5);
  assert.equal(attr(s.attributes, "ok").boolValue, true);
  assert.equal(attr(s.attributes, "http.response.status_code").intValue, "200");
});

test("traceparent continues a trace and parent spans link", async () => {
  const { t, posts } = setup();
  const tp = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";
  const server = t.startSpan("req", { traceparent: tp, kind: "server" });
  const child = t.startSpan("child", { parent: server, kind: "client" });
  assert.equal(server.traceId, "0af7651916cd43dd8448eb211c80319c");
  assert.equal(child.traceId, server.traceId);
  assert.equal(child.traceparent(), `00-${child.traceId}-${child.spanId}-01`);
  child.end();
  server.end();
  await t.flush();
  const spans = posts[0].body.resourceSpans[0].scopeSpans[0].spans;
  assert.equal(spans.find((s) => s.name === "req").parentSpanId, "b7ad6b7169203331");
  assert.equal(spans.find((s) => s.name === "child").parentSpanId, server.spanId);
  assert.equal(spans.find((s) => s.name === "child").kind, 3);
});

test("logs carry severity and trace ids", async () => {
  const { t, posts } = setup();
  const span = t.startSpan("s");
  t.log("WARN", "careful", { a: "b" }, span);
  t.log("ERROR", "bad");
  await t.flush();
  const p = posts.find((x) => x.url.endsWith("/v1/logs"));
  const recs = p.body.resourceLogs[0].scopeLogs[0].logRecords;
  assert.equal(recs[0].severityNumber, 13);
  assert.equal(recs[0].severityText, "WARN");
  assert.deepEqual(recs[0].body, { stringValue: "careful" });
  assert.equal(recs[0].traceId, span.traceId);
  assert.equal(recs[0].spanId, span.spanId);
  assert.equal(recs[1].severityNumber, 17);
  assert.equal(recs[1].traceId, undefined);
  assert.equal(typeof recs[0].timeUnixNano, "string");
});

test("counters and histograms export cumulative metrics per attribute set", async () => {
  const { t, posts } = setup();
  const c = t.counter("canopy.http.requests", { unit: "1", description: "reqs" });
  c.add(1, { m: "GET" });
  c.add(2, { m: "GET" });
  c.add(1, { m: "POST" });
  const h = t.histogram("canopy.http.duration", { unit: "ms" });
  h.record(3);
  h.record(30);
  h.record(20000);
  await t.flush();
  const p = posts.find((x) => x.url.endsWith("/v1/metrics"));
  const metrics = p.body.resourceMetrics[0].scopeMetrics[0].metrics;
  const sum = metrics.find((m) => m.name === "canopy.http.requests").sum;
  assert.equal(sum.aggregationTemporality, 2);
  assert.equal(sum.isMonotonic, true);
  assert.equal(sum.dataPoints.length, 2);
  assert.equal(sum.dataPoints.find((d) => attr(d.attributes, "m").stringValue === "GET").asDouble, 3);
  const hist = metrics.find((m) => m.name === "canopy.http.duration").histogram;
  const dp = hist.dataPoints[0];
  assert.equal(hist.aggregationTemporality, 2);
  assert.equal(dp.count, "3");
  assert.equal(dp.sum, 20033);
  assert.deepEqual(dp.explicitBounds, [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000]);
  assert.equal(dp.bucketCounts.length, 12);
  assert.equal(dp.bucketCounts[0], "1");
  assert.equal(dp.bucketCounts[3], "1");
  assert.equal(dp.bucketCounts[11], "1");
});

test("per-signal endpoints are used as-is and exporters can be none", async () => {
  const { t, posts } = setup({
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "http://traces/custom",
    OTEL_LOGS_EXPORTER: "none",
  });
  t.startSpan("a").end();
  t.log("INFO", "x");
  await t.flush();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].url, "http://traces/custom");
});

test("unsupported protocol throws naming the value", () => {
  assert.throws(
    () => createTelemetry({ env: { OTEL_EXPORTER_OTLP_PROTOCOL: "grpc", OTEL_EXPORTER_OTLP_ENDPOINT: "http://c" } }),
    /grpc/,
  );
  assert.doesNotThrow(() => createTelemetry({ env: { OTEL_EXPORTER_OTLP_PROTOCOL: "http/json" } }));
});

test("disabled and unconfigured modes are no-ops with working spans", async () => {
  for (const env of [{ OTEL_SDK_DISABLED: "true", OTEL_EXPORTER_OTLP_ENDPOINT: "http://c" }, {}]) {
    let called = false;
    const t = createTelemetry({ env, fetch: async () => { called = true; return { ok: true }; } });
    assert.equal(t.enabled, false);
    const s = t.startSpan("x");
    assert.match(s.traceId, /^[0-9a-f]{32}$/);
    assert.match(s.spanId, /^[0-9a-f]{16}$/);
    s.setAttribute("a", 1);
    s.setStatus("ok");
    s.end();
    t.log("INFO", "x", {}, s);
    t.counter("c").add(1);
    t.histogram("h").record(1);
    await t.flush();
    await t.shutdown();
    assert.equal(called, false);
  }
});

test("export failures never throw and warn once per minute", async () => {
  const writes = [];
  const orig = process.stderr.write;
  process.stderr.write = (s) => { writes.push(String(s)); return true; };
  try {
    let clock = 1000;
    const t = createTelemetry({
      env: { OTEL_EXPORTER_OTLP_ENDPOINT: "http://c" },
      fetch: async () => { throw new Error("down"); },
      now: () => clock,
    });
    t.startSpan("a").end();
    await t.flush();
    t.startSpan("b").end();
    await t.flush();
    clock += 61000;
    t.startSpan("c").end();
    await t.flush();
  } finally {
    process.stderr.write = orig;
  }
  assert.equal(writes.length, 2);
  assert.match(writes[0], /down/);
});

test("buffer drops oldest past 2048 spans", async () => {
  const { t, posts } = setup();
  for (let i = 0; i < 2100; i++) t.startSpan(`s${i}`).end();
  await t.flush();
  const spans = posts[0].body.resourceSpans[0].scopeSpans[0].spans;
  assert.equal(spans.length, 2048);
  assert.equal(spans[0].name, "s52");
});
