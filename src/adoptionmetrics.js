import { runAdoption } from "./adoption.js";

/**
 * Adoption as Prometheus gauges: the numbers `/adoption-scoutid` shows, for a
 * dashboard to draw over time.
 *
 * Only the counts leave `computeAdoption`'s result. Its `missing` lists and the
 * people under `outside` carry names and member numbers; those stay here, which
 * is what `adoptionSeries` is tested for.
 *
 * Recomputed on a timer rather than per scrape: a scrape every 30 seconds per
 * replica would read the whole link table that often. Every replica computes
 * its own copy, so the values are the same on each — a dashboard takes `max`,
 * not `sum`.
 */

export const ADOPTION_INTERVAL_MS = 10 * 60 * 1000;

/** The four reasons under `outside`, as `computeAdoption` names them. */
const OUTSIDE_KEYS = ["cancelled", "noFee", "unmappedFee", "notRegistered"];

/** `computeAdoption`'s result → gauge rows. Counts only. */
export function adoptionSeries(result) {
  const registered = [];
  const linked = [];
  for (const c of result.categories) {
    for (const g of c.groups) {
      const labels = { category: c.category, group: g.label };
      registered.push({ labels, value: g.total });
      linked.push({ labels, value: g.linked });
    }
  }
  const outside = OUTSIDE_KEYS.map((reason) => ({
    labels: { reason },
    value: result.outside?.[reason]?.length ?? 0,
  }));
  return { registered, linked, outside, links: result.links ?? 0 };
}

export function registerAdoptionMetrics(registry) {
  return {
    registered: registry.gauge(
      "scoutid_adoption_registered",
      "Registered (not cancelled) members, per category and group",
      ["category", "group"],
    ),
    linked: registry.gauge(
      "scoutid_adoption_linked",
      "Registered members who have linked Discord, per category and group",
      ["category", "group"],
    ),
    outside: registry.gauge(
      "scoutid_adoption_outside",
      "Members the grouping could not place, per reason",
      ["reason"],
    ),
    lastSuccess: registry.gauge(
      "scoutid_adoption_last_success_timestamp_seconds",
      "When adoption was last computed successfully, unix seconds",
    ),
    links: registry.gauge(
      "scoutid_links",
      "Linked Discord accounts (link rows in storage, registered or not)",
    ),
    failures: registry.counter(
      "scoutid_adoption_failures_total",
      "Adoption computations that failed (ScoutNet or storage unreachable)",
    ),
  };
}

/**
 * Computes once now and then every `intervalMs`. A failure keeps the previous
 * values — a dashboard then shows the last known figures, and the age of
 * `last_success` says how old they are.
 */
export function startAdoptionMetrics(
  registry,
  { intervalMs = ADOPTION_INTERVAL_MS, run = runAdoption, now = Date.now } = {},
) {
  const m = registerAdoptionMetrics(registry);
  const refresh = async () => {
    try {
      const series = adoptionSeries(await run());
      m.registered.replace(series.registered);
      m.linked.replace(series.linked);
      m.outside.replace(series.outside);
      m.links.set({}, series.links);
      m.lastSuccess.set({}, Math.floor(now() / 1000));
    } catch (e) {
      m.failures.inc();
      console.error(`Adoption metrics failed: ${e.message}`);
    }
  };
  const done = refresh();
  const timer = setInterval(refresh, intervalMs);
  timer.unref();
  return { refresh, done, stop: () => clearInterval(timer) };
}
