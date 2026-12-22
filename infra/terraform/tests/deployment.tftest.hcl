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

run "reject_mutable_image" {
  command = plan
  variables { image = "docker.io/example:latest" }
  expect_failures = [google_cloud_run_v2_service.app]
}
