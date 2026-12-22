resource "google_cloud_run_v2_service" "app" {
  name                 = local.service
  location             = var.region
  deletion_protection  = true
  ingress              = "INGRESS_TRAFFIC_ALL"
  invoker_iam_disabled = var.public

  template {
    service_account                  = google_service_account.runtime.email
    timeout                          = "300s"
    max_instance_request_concurrency = 40
    scaling {
      min_instance_count = 0
      max_instance_count = 5
    }
    containers {
      image = var.image
      ports { container_port = 8080 }
      resources {
        limits            = { cpu = "1", memory = "1Gi" }
        cpu_idle          = true
        startup_cpu_boost = true
      }
      dynamic "env" {
        for_each = {
          STORE                = "firestore"
          GOOGLE_CLOUD_PROJECT = var.project_id
          GENIE_MODEL          = var.model
          NODE_ENV             = "production"
        }
        content {
          name  = env.key
          value = env.value
        }
      }
      env {
        name = "FIREBASE_WEB_API_KEY"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.auth.secret_id
            version = google_secret_manager_secret_version.auth.version
          }
        }
      }
      startup_probe {
        initial_delay_seconds = 1
        period_seconds        = 5
        timeout_seconds       = 3
        failure_threshold     = 20
        http_get {
          port = 8080
          path = "/healthz"
        }
      }
    }
  }
  lifecycle {
    precondition {
      condition     = startswith(var.image, "${local.registry}@sha256:") && can(regex("@sha256:[a-f0-9]{64}$", var.image))
      error_message = "Supply the immutable digest of the initial Twiggy release."
    }
    # Later deployments and traffic shifts belong to GitHub Actions.
    ignore_changes = [template[0].containers[0].image, template[0].revision, traffic, client, client_version]
  }
  depends_on = [
    google_project_iam_member.runtime, google_secret_manager_secret_iam_member.read_auth,
    google_firebaserules_release.deny, google_identity_platform_config.auth
  ]
}
