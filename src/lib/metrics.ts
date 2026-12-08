import { metrics, type Counter } from "@opentelemetry/api";

/**
 * The app's own OpenTelemetry counters. They do nothing unless instrumentation.node.ts registered a
 * meter provider (an OTLP endpoint is configured).
 *
 * Labels must stay low-cardinality and must never name a post (slug, title, id) or a person: the
 * metrics backend is outside the read rule, so a label would leak private posts and readers.
 */
export type AppMetrics = {
  /** A post view recorded (one per post page load). `viewer`: anonymous | reader; `visibility`: public | private. */
  postViews: Counter;
  /** A view beacon not recorded. `reason`: owner | bot | unreadable | rate_limited. */
  postViewsIgnored: Counter;
  /** Reading time reported by engage beacons, in seconds. */
  readingTime: Counter;
  /** A comment posted. `viewer`: owner | reader. */
  comments: Counter;
  /** An emailed sign-in link asked for. `outcome`: sent | refused. */
  signInLinks: Counter;
  /** A writing-assistant turn. `agent`: the agent's id (its Kerby prompt is `writer/<agent>`). */
  writerTurns: Counter;
  /** Model tokens the writing assistant used (from Kerby's per-call usage). `model`, `type`: input | output. */
  writerTokens: Counter;
};

let instruments: AppMetrics | undefined;

/**
 * Created on first use, not at import: a meter taken before the provider is registered stays a no-op
 * for good, and register() runs before any request but after some modules may have been loaded.
 */
export function appMetrics(): AppMetrics {
  if (instruments) return instruments;
  const meter = metrics.getMeter("bigtuna");
  instruments = {
    postViews: meter.createCounter("blog.post.views", { description: "Post page views recorded" }),
    postViewsIgnored: meter.createCounter("blog.post.views.ignored", { description: "View beacons not recorded" }),
    readingTime: meter.createCounter("blog.post.reading_time", { unit: "s", description: "Reading time reported by readers" }),
    comments: meter.createCounter("blog.comments", { description: "Comments posted" }),
    signInLinks: meter.createCounter("blog.sign_in.links", { description: "Emailed sign-in links asked for" }),
    writerTurns: meter.createCounter("blog.writer.turns", { description: "Writing assistant turns" }),
    writerTokens: meter.createCounter("blog.writer.tokens", { unit: "{token}", description: "Writing assistant model tokens" }),
  };
  return instruments;
}
