import { randomBytes } from "node:crypto";

const KINDS = { internal: 1, server: 2, client: 3 };
const SEVERITY = { DEBUG: 5, INFO: 9, WARN: 13, ERROR: 17 };
const BOUNDS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
const MAX_BUFFER = 2048;
const SCOPE = { name: "canopy" };

const decode = (v) => {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
};

const pairs = (s) =>
  Object.fromEntries(
    (s || "")
      .split(",")
      .map((p) => p.trim())
      .filter((p) => p.includes("="))
      .map((p) => {
        const i = p.indexOf("=");
        return [decode(p.slice(0, i).trim()), decode(p.slice(i + 1).trim())];
      }),
  );

const anyValue = (v) => {
  if (typeof v === "boolean") return { boolValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { intValue: String(v) } : { doubleValue: v };
  return { stringValue: String(v) };
};
const attrList = (o) => Object.entries(o).map(([key, v]) => ({ key, value: anyValue(v) }));
const nano = (ms) => String(BigInt(Math.round(ms * 1000)) * 1000n);
const attrKey = (a) => JSON.stringify(Object.entries(a).sort(([x], [y]) => (x < y ? -1 : 1)));

function parseTraceparent(h) {
  const m = /^[0-9a-f]{2}-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/i.exec(String(h || "").trim());
  return m && !/^0+$/.test(m[1]) ? { traceId: m[1].toLowerCase(), spanId: m[2].toLowerCase() } : null;
}

export function createTelemetry({ env = process.env, fetch = globalThis.fetch, now = Date.now } = {}) {
  const protocol = env.OTEL_EXPORTER_OTLP_PROTOCOL;
  if (protocol && protocol !== "http/json") {
    throw new Error(`Unsupported OTEL_EXPORTER_OTLP_PROTOCOL "${protocol}": only "http/json" is supported`);
  }
  const disabled = String(env.OTEL_SDK_DISABLED).toLowerCase() === "true";
  const base = (env.OTEL_EXPORTER_OTLP_ENDPOINT || "").replace(/\/+$/, "");
  const signal = (name, specific, exporter) => ({
    url: env[specific] || (base ? `${base}/v1/${name}` : ""),
    on: (env[exporter] || "otlp") !== "none",
  });
  const sig = {
    traces: signal("traces", "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT", "OTEL_TRACES_EXPORTER"),
    logs: signal("logs", "OTEL_EXPORTER_OTLP_LOGS_ENDPOINT", "OTEL_LOGS_EXPORTER"),
    metrics: signal("metrics", "OTEL_EXPORTER_OTLP_METRICS_ENDPOINT", "OTEL_METRICS_EXPORTER"),
  };
  const active = (k) => !disabled && sig[k].on && Boolean(sig[k].url);
  const enabled = Object.keys(sig).some(active);

  const resource = {
    attributes: attrList({
      ...pairs(env.OTEL_RESOURCE_ATTRIBUTES),
      "service.name": env.OTEL_SERVICE_NAME || "canopy",
    }),
  };
  const headers = { "content-type": "application/json", ...pairs(env.OTEL_EXPORTER_OTLP_HEADERS) };
  const batchDelay = Number(env.OTEL_BSP_SCHEDULE_DELAY) || 5000;
  const metricInterval = Number(env.OTEL_METRIC_EXPORT_INTERVAL) || 60000;

  const spans = [];
  const logs = [];
  const instruments = [];
  const push = (buf, item) => {
    buf.push(item);
    if (buf.length > MAX_BUFFER) buf.shift();
  };

  let lastWarn = -Infinity;
  const warn = (msg) => {
    const t = now();
    if (t - lastWarn < 60000) return;
    lastWarn = t;
    try {
      process.stderr.write(`canopy otel: ${msg}\n`);
    } catch {}
  };

  async function post(kind, payload) {
    try {
      const res = await fetch(sig[kind].url, { method: "POST", headers, body: JSON.stringify(payload) });
      if (res && res.ok === false) warn(`${kind} export failed with HTTP ${res.status}`);
    } catch (err) {
      warn(`${kind} export failed: ${err?.message || err}`);
    }
  }

  async function flushTraces() {
    if (!active("traces") || !spans.length) return;
    const batch = spans.splice(0);
    await post("traces", { resourceSpans: [{ resource, scopeSpans: [{ scope: SCOPE, spans: batch }] }] });
  }
  async function flushLogs() {
    if (!active("logs") || !logs.length) return;
    const batch = logs.splice(0);
    await post("logs", { resourceLogs: [{ resource, scopeLogs: [{ scope: SCOPE, logRecords: batch }] }] });
  }
  async function flushMetrics() {
    if (!active("metrics")) return;
    const t = nano(now());
    const metrics = instruments.filter((i) => i.series.size).map((i) => i.toOtlp(t));
    if (!metrics.length) return;
    await post("metrics", { resourceMetrics: [{ resource, scopeMetrics: [{ scope: SCOPE, metrics }] }] });
  }
  const flushAll = () => Promise.all([flushTraces(), flushLogs(), flushMetrics()]);

  const timers = [];
  if (enabled) {
    for (const [fn, ms] of [[flushTraces, batchDelay], [flushLogs, batchDelay], [flushMetrics, metricInterval]]) {
      const t = setInterval(fn, ms);
      t.unref();
      timers.push(t);
    }
  }

  function startSpan(name, { attributes = {}, traceparent, parent, kind = "internal" } = {}) {
    const remote = parent ? { traceId: parent.traceId, spanId: parent.spanId } : parseTraceparent(traceparent);
    const traceId = remote?.traceId || randomBytes(16).toString("hex");
    const spanId = randomBytes(8).toString("hex");
    const attrs = { ...attributes };
    const start = now();
    let status;
    let ended = false;
    return {
      traceId,
      spanId,
      setAttribute(k, v) {
        attrs[k] = v;
      },
      setStatus(code, message) {
        status = { code: code === "ok" ? 1 : 2, ...(message ? { message } : {}) };
      },
      end() {
        if (ended) return;
        ended = true;
        if (!active("traces")) return;
        push(spans, {
          traceId,
          spanId,
          ...(remote ? { parentSpanId: remote.spanId } : {}),
          name,
          kind: KINDS[kind] || 1,
          startTimeUnixNano: nano(start),
          endTimeUnixNano: nano(now()),
          attributes: attrList(attrs),
          ...(status ? { status } : {}),
        });
      },
      traceparent() {
        return `00-${traceId}-${spanId}-01`;
      },
    };
  }

  function instrument(name, { unit, description } = {}, point, body) {
    const series = new Map();
    const inst = {
      series,
      toOtlp: (t) => ({
        name,
        ...(description ? { description } : {}),
        ...(unit ? { unit } : {}),
        ...body([...series.values()].map((s) => point(s, t))),
      }),
    };
    instruments.push(inst);
    return inst;
  }
  const seriesFor = (inst, attributes, init) => {
    const k = attrKey(attributes);
    let s = inst.series.get(k);
    if (!s) inst.series.set(k, (s = { attributes, start: nano(now()), ...init() }));
    return s;
  };

  return {
    enabled,
    startSpan,
    log(severity, body, attributes = {}, span) {
      if (!active("logs")) return;
      const sev = String(severity).toUpperCase();
      push(logs, {
        timeUnixNano: nano(now()),
        severityNumber: SEVERITY[sev] || SEVERITY.INFO,
        severityText: sev,
        body: { stringValue: String(body) },
        attributes: attrList(attributes),
        ...(span ? { traceId: span.traceId, spanId: span.spanId } : {}),
      });
    },
    counter(name, opts) {
      const inst = instrument(
        name,
        opts,
        (s, t) => ({ attributes: attrList(s.attributes), startTimeUnixNano: s.start, timeUnixNano: t, asDouble: s.value }),
        (dataPoints) => ({ sum: { aggregationTemporality: 2, isMonotonic: true, dataPoints } }),
      );
      return {
        add(n, attributes = {}) {
          if (!active("metrics") || !(n >= 0)) return;
          seriesFor(inst, attributes, () => ({ value: 0 })).value += n;
        },
      };
    },
    histogram(name, opts) {
      const inst = instrument(
        name,
        opts,
        (s, t) => ({
          attributes: attrList(s.attributes),
          startTimeUnixNano: s.start,
          timeUnixNano: t,
          count: String(s.count),
          sum: s.sum,
          bucketCounts: s.buckets.map(String),
          explicitBounds: BOUNDS,
          min: s.min,
          max: s.max,
        }),
        (dataPoints) => ({ histogram: { aggregationTemporality: 2, dataPoints } }),
      );
      return {
        record(value, attributes = {}) {
          if (!active("metrics") || !Number.isFinite(value)) return;
          const s = seriesFor(inst, attributes, () => ({
            count: 0,
            sum: 0,
            min: value,
            max: value,
            buckets: new Array(BOUNDS.length + 1).fill(0),
          }));
          let i = BOUNDS.findIndex((b) => value <= b);
          if (i < 0) i = BOUNDS.length;
          s.buckets[i]++;
          s.count++;
          s.sum += value;
          s.min = Math.min(s.min, value);
          s.max = Math.max(s.max, value);
        },
      };
    },
    flush: flushAll,
    async shutdown() {
      for (const t of timers) clearInterval(t);
      timers.length = 0;
      await flushAll();
    },
  };
}
