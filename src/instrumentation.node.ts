import { randomUUID } from "node:crypto";
import { context, diag, DiagConsoleLogger, DiagLogLevel, metrics, trace, type Histogram } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { OTLPMetricExporter as OTLPJsonMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { OTLPMetricExporter as OTLPProtoMetricExporter } from "@opentelemetry/exporter-metrics-otlp-proto";
import { registerInstrumentations } from "@opentelemetry/instrumentation";
import { RuntimeNodeInstrumentation } from "@opentelemetry/instrumentation-runtime-node";
import { defaultResource, detectResources, envDetector, resourceFromAttributes } from "@opentelemetry/resources";
import { MeterProvider, PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { AlwaysOnSampler, TracerProvider, type ReadableSpan, type SpanProcessor } from "@opentelemetry/sdk-trace";

/**
 * OpenTelemetry metrics, pushed over OTLP/HTTP. Everything about where they go comes from the standard
 * OTEL_* environment variables (see docs/operations.md, "Metrics"); nothing here names a backend.
 * Without an endpoint this does nothing at all.
 *
 * Exported: Node runtime metrics, `http.server.request.duration` per route pattern, and the app's own
 * counters (lib/metrics.ts). Traces are not exported: their URLs would name private posts.
 */
export function startTelemetry() {
  const env = process.env;
  if (env.OTEL_SDK_DISABLED === "true") return;
  if (!env.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT && !env.OTEL_EXPORTER_OTLP_ENDPOINT) return;
  // Export failures are silent unless OTEL_LOG_LEVEL asks for them (error, warn, info, debug, verbose).
  const logLevel = DiagLogLevel[(env.OTEL_LOG_LEVEL ?? "").toUpperCase() as keyof typeof DiagLogLevel];
  if (logLevel) diag.setLogger(new DiagConsoleLogger(), logLevel);

  // Later merges win: our defaults, then OTEL_SERVICE_NAME / OTEL_RESOURCE_ATTRIBUTES.
  const resource = defaultResource()
    .merge(
      resourceFromAttributes({
        "service.name": "bigtuna",
        "service.instance.id": randomUUID(),
        "deployment.environment.name": env.NODE_ENV === "production" ? "production" : "development",
      }),
    )
    .merge(detectResources({ detectors: [envDetector] }));

  const protocol = env.OTEL_EXPORTER_OTLP_METRICS_PROTOCOL ?? env.OTEL_EXPORTER_OTLP_PROTOCOL ?? "http/protobuf";
  if (protocol !== "http/protobuf" && protocol !== "http/json") {
    console.warn(`OTEL: protocol ${protocol} is not supported (http/protobuf or http/json); metrics are off`);
    return;
  }
  // The exporters read the endpoint, headers, timeout and TLS files from OTEL_EXPORTER_OTLP_* themselves.
  const exporter = protocol === "http/json" ? new OTLPJsonMetricExporter() : new OTLPProtoMetricExporter();
  const meterProvider = new MeterProvider({
    resource,
    readers: [
      new PeriodicExportingMetricReader({
        exporter,
        exportIntervalMillis: Number(env.OTEL_METRIC_EXPORT_INTERVAL) || 60_000,
        exportTimeoutMillis: Math.min(Number(env.OTEL_METRIC_EXPORT_TIMEOUT) || 30_000, Number(env.OTEL_METRIC_EXPORT_INTERVAL) || 60_000),
      }),
    ],
  });
  metrics.setGlobalMeterProvider(meterProvider);
  registerInstrumentations({ meterProvider, instrumentations: [new RuntimeNodeInstrumentation()] });

  // Next.js only reports requests as spans. A tracer provider that exports nothing makes it create them,
  // and RequestMetrics turns each finished request span into a histogram sample. The context manager
  // lets Next find the request's root span, which is where it puts the matched route.
  const meter = meterProvider.getMeter("bigtuna");
  const duration = meter.createHistogram("http.server.request.duration", {
    unit: "s",
    description: "Duration of HTTP server requests.",
    advice: { explicitBucketBoundaries: [0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10] },
  });
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(
    new TracerProvider({ resource, sampler: new AlwaysOnSampler(), spanProcessors: [new RequestMetrics(duration)] }),
  );

  const shutdown = () => void meterProvider.shutdown().catch(() => {});
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}

/**
 * Records Next's per-request span (`BaseServer.handleRequest`) as `http.server.request.duration`.
 * Labels are the route pattern (`/writing/[slug]`), never the path: a path can name a private post.
 */
class RequestMetrics implements SpanProcessor {
  constructor(private readonly duration: Histogram) {}

  onStart() {}

  onEnd(span: ReadableSpan) {
    const a = span.attributes;
    if (a["next.span_type"] !== "BaseServer.handleRequest") return;
    // The pass that ran proxy.ts and handed the response back to Next's router: its status is not the
    // one sent (a proxy redirect still reads 200), and a request the proxy lets through is counted when
    // it renders. Proxy redirects are therefore not counted.
    if (a["next.bubble"] === true) return;
    const [seconds, nanos] = span.duration;
    this.duration.record(seconds + nanos / 1e9, {
      "http.request.method": String(a["http.method"] ?? "_OTHER"),
      "http.response.status_code": Number(a["http.status_code"] ?? 0),
      "http.route": typeof a["next.route"] === "string" ? a["next.route"] : "(unmatched)",
      "next.rsc": a["next.rsc"] === true,
    });
  }

  async forceFlush() {}

  async shutdown() {}
}
