/**
 * Prometheus metrics, in the text exposition format (version 0.0.4).
 *
 * Written by hand rather than with prom-client: counters and gauges with a few
 * labels are all that is needed, and a dependency is one more thing to keep
 * patched for a format that fits in a page.
 *
 * **What may become a label:** counts by category, group or reason. Never a
 * member number, a name or a Discord id — metrics land in the same
 * organisation-wide store as stdout (see test/unit/stdout.test.mjs).
 */

import http from "node:http";

// Prometheus' metric name grammar: [a-zA-Z_:][a-zA-Z0-9_:]*.
const NAME = /^[a-z_:][\w:]*$/i;

/** Label values may hold any text; these three characters must be escaped. */
export function escapeLabelValue(value) {
  return String(value)
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/"/g, '\\"');
}

function formatLabels(labelNames, values) {
  if (labelNames.length === 0) return "";
  const pairs = labelNames.map(
    (name, i) => `${name}="${escapeLabelValue(values[i])}"`,
  );
  return `{${pairs.join(",")}}`;
}

function formatValue(value) {
  if (Number.isNaN(value)) return "NaN";
  if (value === Infinity) return "+Inf";
  if (value === -Infinity) return "-Inf";
  return String(value);
}

class Metric {
  constructor(type, name, help, labelNames = []) {
    if (!NAME.test(name)) throw new Error(`invalid metric name: ${name}`);
    this.type = type;
    this.name = name;
    this.help = help;
    this.labelNames = labelNames;
    /** JSON of the label values → { values, value } */
    this.series = new Map();
  }

  key(labels) {
    const missing = this.labelNames.filter((name) => !(name in labels));
    if (missing.length > 0)
      throw new Error(`${this.name}: missing label(s) ${missing.join(", ")}`);
    const values = this.labelNames.map((name) => String(labels[name]));
    return { key: JSON.stringify(values), values };
  }

  entry(labels) {
    const { key, values } = this.key(labels);
    if (!this.series.has(key)) this.series.set(key, { values, value: 0 });
    return this.series.get(key);
  }

  render() {
    const lines = [
      `# HELP ${this.name} ${this.help.replace(/\\/g, "\\\\").replace(/\n/g, "\\n")}`,
      `# TYPE ${this.name} ${this.type}`,
    ];
    for (const { values, value } of this.series.values()) {
      lines.push(
        `${this.name}${formatLabels(this.labelNames, values)} ${formatValue(value)}`,
      );
    }
    return lines.join("\n");
  }
}

export class Counter extends Metric {
  constructor(name, help, labelNames) {
    super("counter", name, help, labelNames);
  }

  /** A counter only goes up; a negative step is a bug in the caller. */
  inc(labels = {}, by = 1) {
    if (by < 0) throw new Error(`${this.name}: a counter cannot decrease`);
    this.entry(labels).value += by;
  }
}

export class Gauge extends Metric {
  constructor(name, help, labelNames) {
    super("gauge", name, help, labelNames);
  }

  set(labels, value) {
    this.entry(labels).value = value;
  }

  /** Replace every series at once, so a label set that disappeared stops being reported. */
  replace(rows) {
    this.series.clear();
    for (const { labels, value } of rows) this.set(labels, value);
  }
}

export class Registry {
  constructor() {
    this.metrics = [];
    this.collectors = [];
  }

  counter(name, help, labelNames = []) {
    return this.add(new Counter(name, help, labelNames));
  }

  gauge(name, help, labelNames = []) {
    return this.add(new Gauge(name, help, labelNames));
  }

  add(metric) {
    if (this.metrics.some((m) => m.name === metric.name))
      throw new Error(`duplicate metric: ${metric.name}`);
    this.metrics.push(metric);
    return metric;
  }

  /** `fn()` runs before every scrape, for gauges read off live state. */
  collect(fn) {
    this.collectors.push(fn);
  }

  render() {
    for (const fn of this.collectors) {
      try {
        fn();
      } catch (error) {
        // A broken collector must not take the other metrics down with it.
        console.error("metrics: a collector threw:", error);
      }
    }
    return `${this.metrics.map((m) => m.render()).join("\n")}\n`;
  }
}

/**
 * Serves `GET /metrics` on its own port, never the app's: the public Ingress
 * routes the app's port, and the metrics must not be reachable from outside.
 */
export function serveMetrics(registry, port) {
  const server = http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/metrics") {
      res.writeHead(200, {
        "Content-Type": "text/plain; version=0.0.4; charset=utf-8",
      });
      res.end(registry.render());
      return;
    }
    res.writeHead(404).end();
  });
  server.listen(port, () => console.log(`Metrics on port ${port}`));
  return server;
}
