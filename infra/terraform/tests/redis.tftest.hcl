mock_provider "google" {}

variables {
  project_id      = "twiggy-test-123"
  project_number  = "123456789012"
  billing_account = "000000-000000-000000"
  alert_email     = "alerts@example.com"
  image           = "asia-south1-docker.pkg.dev/twiggy-test-123/twiggy/twiggy-genie@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
}

run "default_no_redis" {
  command = plan
  assert {
    condition = (
      length(google_project_service.redis) == 0 &&
      length(google_compute_network.redis) == 0 &&
      length(google_compute_subnetwork.redis) == 0 &&
      length(google_compute_subnetwork_iam_member.delivery_redis) == 0 &&
      length(google_redis_instance.menu) == 0 &&
      length(google_secret_manager_secret.redis) == 0 &&
      length(google_monitoring_alert_policy.redis_fallback) == 0 &&
      length(google_monitoring_alert_policy.redis_memory) == 0 &&
      length(google_cloud_run_v2_service.app.template[0].vpc_access) == 0 &&
      !anytrue([for e in google_cloud_run_v2_service.app.template[0].containers[0].env : startswith(e.name, "REDIS_")])
    )
    error_message = "Default plans must have no Redis resources, VPC attachment or connection settings."
  }
}

run "private_redis" {
  command = plan
  variables { redis_enabled = true }
  assert {
    condition = (
      google_redis_instance.menu[0].auth_enabled &&
      google_compute_subnetwork_iam_member.delivery_redis[0].role == "roles/compute.networkUser" &&
      google_compute_subnetwork_iam_member.delivery_redis[0].subnetwork == "twiggy-run" &&
      google_redis_instance.menu[0].transit_encryption_mode == "SERVER_AUTHENTICATION" &&
      google_redis_instance.menu[0].connect_mode == "DIRECT_PEERING" &&
      google_redis_instance.menu[0].redis_configs["maxmemory-policy"] == "noeviction" &&
      google_cloud_run_v2_service.app.template[0].vpc_access[0].egress == "PRIVATE_RANGES_ONLY" &&
      google_cloud_run_v2_service.app.template[0].vpc_access[0].network_interfaces[0].subnetwork == "twiggy-run" &&
      length(google_monitoring_alert_policy.redis_fallback) == 1 &&
      google_monitoring_alert_policy.redis_memory[0].conditions[0].condition_threshold[0].threshold_value == 0.8
    )
    error_message = "Require authenticated TLS, protected counters, fallback alerts and Direct VPC egress."
  }
  assert {
    condition = (
      google_secret_manager_secret_iam_member.read_redis[0].role == "roles/secretmanager.secretAccessor" &&
      length([for e in google_cloud_run_v2_service.app.template[0].containers[0].env : e if startswith(e.name, "REDIS_")]) == 4 &&
      one([for e in google_cloud_run_v2_service.app.template[0].containers[0].env : e.value_source[0].secret_key_ref[0].secret if e.name == "REDIS_PASSWORD"]) == "twiggy-redis-auth"
    )
    error_message = "The runtime must receive credentials from a dedicated Secret Manager reference."
  }
}
