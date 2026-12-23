mock_provider "google" {}

variables {
  project_id      = "twiggy-test-123"
  project_number  = "123456789012"
  billing_account = "000000-000000-000000"
  alert_email     = "alerts@example.com"
  budget          = 5000
  image           = "asia-south1-docker.pkg.dev/twiggy-test-123/twiggy/twiggy-genie@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
}

run "public_release" {
  command = plan
  assert {
    condition     = google_cloud_run_v2_service.app.invoker_iam_disabled && length(google_monitoring_uptime_check_config.app) == 1
    error_message = "Public installs need an HTTPS health check."
  }
  assert {
    condition     = google_firestore_database.app.delete_protection_state == "DELETE_PROTECTION_ENABLED" && google_storage_bucket.private.public_access_prevention == "enforced"
    error_message = "Storage protections must remain enabled."
  }
  assert {
    condition     = length(google_billing_budget.monthly[0].threshold_rules) == 3 && google_cloud_run_v2_service.app.template[0].scaling[0].max_instance_count == 5
    error_message = "Check spend alerts and scaling limits."
  }
  assert {
    condition     = alltrue([for phrase in ["assertion.repository_id == '1506668000'", "assertion.repository_owner_id == '132800857'", "assertion.ref == 'refs/heads/main'", "gcp.yml@refs/heads/main", "assertion.event_name in ['push','workflow_dispatch']"] : strcontains(google_iam_workload_identity_pool_provider.github.attribute_condition, phrase)])
    error_message = "Workflow trust must bind numeric IDs, main, path and event."
  }
  assert {
    condition     = google_cloud_run_v2_service_iam_member.release.role == "roles/run.developer" && google_service_account_iam_member.pass_runtime.role == "roles/iam.serviceAccountUser"
    error_message = "Delivery must use scoped roles."
  }
}

run "private_install" {
  command = plan
  variables {
    public = false
    budget = 0
    model  = "rules"
  }
  assert {
    condition     = !google_cloud_run_v2_service.app.invoker_iam_disabled && length(google_monitoring_alert_policy.availability) == 0 && length(google_billing_budget.monthly) == 0
    error_message = "Skip public probes and the optional budget."
  }
}

run "dashboard_disabled_by_default" {
  command = plan
  assert {
    condition = (
      length(google_monitoring_dashboard.observability) == 0 &&
      length(google_logging_metric.genie_turns) == 0 &&
      length(google_logging_metric.genie_tokens) == 0 &&
      length(google_logging_metric.stream_failures) == 0
    )
    error_message = "The dashboard and all four metrics require operator opt-in."
  }
}

run "live_observability_dashboard" {
  command = plan
  variables {
    observability_dashboard_enabled = true
    public                          = false
    region                          = "europe-west1"
    image                           = "europe-west1-docker.pkg.dev/twiggy-test-123/twiggy/twiggy-genie@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  }
  assert {
    condition = (
      length(google_monitoring_dashboard.observability) == 1 &&
      length(google_logging_metric.genie_turns) == 1 &&
      length(google_logging_metric.genie_tokens) == 2 &&
      length(google_logging_metric.stream_failures) == 1
    )
    error_message = "The dashboard works with private services and adds four log metrics."
  }
  assert {
    condition = alltrue([
      for filter in concat(
        [google_logging_metric.genie_turns[0].filter, google_logging_metric.stream_failures[0].filter],
        [for m in google_logging_metric.genie_tokens : m.filter]
        ) : (
        strcontains(filter, "resource.type=\"cloud_run_revision\"") &&
        strcontains(filter, "resource.labels.project_id=\"twiggy-test-123\"") &&
        strcontains(filter, "resource.labels.location=\"europe-west1\"") &&
        strcontains(filter, "resource.labels.service_name=\"twiggy-genie\"") &&
        strcontains(filter, "log_id(\"run.googleapis.com/stdout\")")
      )
    ])
    error_message = "Each metric must only match this service's structured stdout logs."
  }
  assert {
    condition = (
      google_logging_metric.genie_turns[0].label_extractors == tomap({ model = "EXTRACT(jsonPayload.usage.model)" }) &&
      strcontains(google_logging_metric.genie_turns[0].filter, "jsonPayload.event=\"genie-turn\"") &&
      strcontains(google_logging_metric.stream_failures[0].filter, "jsonPayload.stream_error>=400") &&
      alltrue([
        for name, metric in google_logging_metric.genie_tokens : (
          metric.metric_descriptor[0].value_type == "DISTRIBUTION" &&
          metric.value_extractor == "EXTRACT(jsonPayload.usage.${name})" &&
          strcontains(metric.filter, "jsonPayload.usage.${name}>0") &&
          strcontains(metric.filter, "^(gemini-") && strcontains(metric.filter, "gpt-5[.]4-2026-03-05")
        )
      ])
    )
    error_message = "Keep token metrics confined to recorded provider usage and use model as the sole extracted label."
  }
  assert {
    condition = (
      length(jsondecode(google_monitoring_dashboard.observability[0].dashboard_json).mosaicLayout.tiles) == 7 &&
      alltrue(flatten([
        for tile in jsondecode(google_monitoring_dashboard.observability[0].dashboard_json).mosaicLayout.tiles : [
          for series in tile.widget.xyChart.dataSets : (
            strcontains(series.timeSeriesQuery.prometheusQuery, "monitored_resource=\"cloud_run_revision\"") &&
            strcontains(series.timeSeriesQuery.prometheusQuery, "service_name=\"twiggy-genie\"") &&
            strcontains(series.timeSeriesQuery.prometheusQuery, "project_id=\"twiggy-test-123\"") &&
            strcontains(series.timeSeriesQuery.prometheusQuery, "location=\"europe-west1\"")
          )
        ]
      ]))
    )
    error_message = "All seven panels must be scoped to the project's selected Cloud Run service and region."
  }
  assert {
    condition = alltrue([
      for metric in [
        "run.googleapis.com/request_count",
        "run.googleapis.com/request_latencies_bucket",
        "logging.googleapis.com/user/twiggy_stream_failures",
        "logging.googleapis.com/user/twiggy_genie_input_tokens_sum",
        "logging.googleapis.com/user/twiggy_genie_output_tokens_sum",
        "logging.googleapis.com/user/twiggy_genie_turns",
        "rules-fallback",
        ] : anytrue(flatten([
          for tile in jsondecode(google_monitoring_dashboard.observability[0].dashboard_json).mosaicLayout.tiles : [
            for series in tile.widget.xyChart.dataSets : strcontains(series.timeSeriesQuery.prometheusQuery, metric)
          ]
      ]))
    ])
    error_message = "Charts must include traffic, latency, stream failures, token totals and Genie turn and fallback counters."
  }
}

run "reject_mutable_image" {
  command = plan
  variables { image = "docker.io/example:latest" }
  expect_failures = [google_cloud_run_v2_service.app]
}

run "features_off" {
  command = plan
  assert {
    condition     = length(google_firestore_field.group_expiry) == 0 && !anytrue([for e in google_cloud_run_v2_service.app.template[0].containers[0].env : contains(["GROUP_ORDERS_ENABLED", "OPEN_METEO_ENABLED"], e.name)])
    error_message = "New installs must opt into both features."
  }
}

run "email_only_defaults" {
  command = plan
  assert {
    condition = (
      google_identity_platform_config.auth.multi_tenant[0].allow_tenants == false &&
      google_identity_platform_config.auth.sign_in[0].phone_number[0].enabled == false &&
      length(google_identity_platform_config.auth.sign_in[0].phone_number[0].test_phone_numbers) == 0 &&
      google_identity_platform_config.auth.sign_in[0].email[0].password_required
    )
    error_message = "Preserve disabled tenancy and phone sign-in without modifying email login."
  }
}

run "demo_features" {
  command = plan
  variables {
    group_orders_enabled = true
    open_meteo_enabled   = true
  }
  assert {
    condition = (
      google_firestore_field.group_expiry[0].collection == "groups" &&
      google_firestore_field.group_expiry[0].field == "expires" &&
      length(google_firestore_field.group_expiry[0].ttl_config) == 1 &&
      length([for e in google_cloud_run_v2_service.app.template[0].containers[0].env : e.name if contains(["GROUP_ORDERS_ENABLED", "OPEN_METEO_ENABLED"], e.name) && e.value == "true"]) == 2 &&
      length(google_redis_instance.menu) == 0
    )
    error_message = "Enable expiry and both flags without adding Redis."
  }
}
