variable "observability_dashboard_enabled" {
  description = "Opt in to the Cloud Monitoring dashboard and its project-scoped log-based metrics."
  type        = bool
  default     = false
}

locals {
  dashboard_log_scope = join("\n", [
    "resource.type=\"cloud_run_revision\"",
    "resource.labels.project_id=${jsonencode(var.project_id)}",
    "resource.labels.location=${jsonencode(var.region)}",
    "resource.labels.service_name=${jsonencode(local.service)}",
    "log_id(\"run.googleapis.com/stdout\")",
  ])
  dashboard_resource = "monitored_resource=\"cloud_run_revision\", project_id=${jsonencode(var.project_id)}, location=${jsonencode(var.region)}, service_name=${jsonencode(local.service)}"
  dashboard_requests = "{\"run.googleapis.com/request_count\", ${local.dashboard_resource}}"
  dashboard_latency  = "{\"run.googleapis.com/request_latencies_bucket\", ${local.dashboard_resource}}"
  dashboard_turns    = "logging.googleapis.com/user/twiggy_genie_turns"
  dashboard_streams  = "logging.googleapis.com/user/twiggy_stream_failures"
}

resource "google_logging_metric" "genie_turns" {
  count       = var.observability_dashboard_enabled ? 1 : 0
  name        = "twiggy_genie_turns"
  description = "Recorded Genie replies by model, including local rules and attributed fallbacks."
  filter      = <<-FILTER
    ${local.dashboard_log_scope}
    jsonPayload.event="genie-turn"
    jsonPayload.usage.model=~"^(gemini-[a-z0-9.-]+|gpt-5[.]4-2026-03-05|rules|rules-fallback)$"
  FILTER

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"
    labels {
      key         = "model"
      value_type  = "STRING"
      description = "Configured extraction model or a fixed local rule label."
    }
  }
  label_extractors = { model = "EXTRACT(jsonPayload.usage.model)" }
  depends_on       = [google_project_service.api["logging.googleapis.com"]]
}

resource "google_logging_metric" "genie_tokens" {
  for_each    = var.observability_dashboard_enabled ? toset(["input", "output"]) : toset([])
  name        = "twiggy_genie_${each.key}_tokens"
  description = "Reported model ${each.key} tokens per logged turn with positive usage metadata."
  filter      = <<-FILTER
    ${local.dashboard_log_scope}
    jsonPayload.event="genie-turn"
    jsonPayload.usage.model=~"^(gemini-[a-z0-9.-]+|gpt-5[.]4-2026-03-05)$"
    jsonPayload.usage.${each.key}>0
  FILTER

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "DISTRIBUTION"
    unit        = "1"
  }
  value_extractor = "EXTRACT(jsonPayload.usage.${each.key})"
  bucket_options {
    exponential_buckets {
      num_finite_buckets = 18
      growth_factor      = 2
      scale              = 1
    }
  }
  depends_on = [google_project_service.api["logging.googleapis.com"]]
}

resource "google_logging_metric" "stream_failures" {
  count       = var.observability_dashboard_enabled ? 1 : 0
  name        = "twiggy_stream_failures"
  description = "HTTP request logs with an application stream failure, including failures after HTTP 200."
  filter      = <<-FILTER
    ${local.dashboard_log_scope}
    jsonPayload.event="http-request"
    jsonPayload.stream_error>=400
  FILTER

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"
  }
  depends_on = [google_project_service.api["logging.googleapis.com"]]
}

locals {
  dashboard_charts = [
    {
      title = "Traffic · requests per minute"
      axis  = "Requests/min"
      series = [{
        legend = "Requests"
        query  = "60 * sum(rate(${local.dashboard_requests}[5m]))"
      }]
    },
    {
      title = "HTTP errors · responses per minute"
      axis  = "Errors/min"
      series = [for code in ["4", "5"] : {
        legend = "${code}xx"
        query  = "60 * sum(rate({\"run.googleapis.com/request_count\", ${local.dashboard_resource}, response_code=~\"${code}..\"}[5m]))"
      }]
    },
    {
      title = "Request latency · p50, p95, p99"
      axis  = "Milliseconds"
      series = [for percentile in [50, 95, 99] : {
        legend = "p${percentile}"
        query  = "histogram_quantile(${percentile / 100}, sum by (le) (rate(${local.dashboard_latency}[5m])))"
      }]
    },
    {
      title = "Stream failures · events per minute"
      axis  = "Failures/min"
      series = [{
        legend = "Stream failures"
        query  = "60 * sum(rate({${jsonencode(local.dashboard_streams)}, ${local.dashboard_resource}}[5m]))"
      }]
    },
    {
      title = "Provider turns by model · rolling 5 minutes"
      axis  = "Turns"
      series = [{
        legend = null
        query  = "sum by (model) (increase({${jsonencode(local.dashboard_turns)}, ${local.dashboard_resource}, model=~\"gemini-.*|gpt-.*\"}[5m]))"
      }]
    },
    {
      title = "Reported model tokens · rolling 5 minutes"
      axis  = "Tokens"
      series = [for direction in ["input", "output"] : {
        legend = title(direction)
        query  = "sum(increase({\"logging.googleapis.com/user/twiggy_genie_${direction}_tokens_sum\", ${local.dashboard_resource}}[5m]))"
      }]
    },
    {
      title = "Rules fallback turns · rolling 5 minutes"
      axis  = "Fallback turns"
      series = [{
        legend = "Rules fallback"
        query  = "sum(increase({${jsonencode(local.dashboard_turns)}, ${local.dashboard_resource}, model=\"rules-fallback\"}[5m]))"
      }]
    },
  ]
}

resource "google_monitoring_dashboard" "observability" {
  count   = var.observability_dashboard_enabled ? 1 : 0
  project = var.project_id

  dashboard_json = jsonencode({
    displayName = "Twiggy Genie · Live observability"
    mosaicLayout = {
      columns = 12
      tiles = [for index, chart in local.dashboard_charts : {
        xPos   = (index % 2) * 6
        yPos   = floor(index / 2) * 4
        width  = 6
        height = 4
        widget = {
          title = chart.title
          xyChart = {
            yAxis = { label = chart.axis, scale = "LINEAR" }
            dataSets = [for series in chart.series : merge({
              plotType           = "LINE"
              minAlignmentPeriod = "60s"
              timeSeriesQuery    = { prometheusQuery = series.query }
            }, series.legend == null ? {} : { legendTemplate = series.legend })]
          }
        }
      }]
    }
  })

  depends_on = [
    google_project_service.api["monitoring.googleapis.com"],
    google_logging_metric.genie_turns,
    google_logging_metric.genie_tokens,
    google_logging_metric.stream_failures,
  ]
}
