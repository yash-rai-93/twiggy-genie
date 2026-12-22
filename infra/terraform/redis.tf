# Optional. Disabled installations retain the existing Firestore-only network.
variable "redis_enabled" {
  description = "Create private Memorystore and configure the Cloud Run service. Requires a reviewed paid infrastructure plan."
  type        = bool
  default     = false
}

resource "google_project_service" "redis" {
  for_each           = var.redis_enabled ? toset(["compute.googleapis.com", "redis.googleapis.com"]) : toset([])
  project            = var.project_id
  service            = each.key
  disable_on_destroy = false
}

resource "google_compute_network" "redis" {
  count                   = var.redis_enabled ? 1 : 0
  name                    = "twiggy-cache"
  auto_create_subnetworks = false
  depends_on              = [google_project_service.redis]
}

resource "google_compute_subnetwork" "redis" {
  count         = var.redis_enabled ? 1 : 0
  name          = "twiggy-run"
  region        = var.region
  network       = google_compute_network.redis[0].id
  ip_cidr_range = "10.70.0.0/24"
}

resource "google_redis_instance" "menu" {
  count                   = var.redis_enabled ? 1 : 0
  name                    = "twiggy-cache"
  region                  = var.region
  tier                    = "STANDARD_HA"
  memory_size_gb          = 1
  redis_version           = "REDIS_7_2"
  authorized_network      = google_compute_network.redis[0].id
  connect_mode            = "DIRECT_PEERING"
  reserved_ip_range       = "10.70.1.0/29"
  auth_enabled            = true
  transit_encryption_mode = "SERVER_AUTHENTICATION"
  deletion_protection     = true
  # Cache writes may fail under pressure. Never evict a live quota for a menu.
  redis_configs = { "maxmemory-policy" = "noeviction" }
  lifecycle {
    prevent_destroy = true
  }
}

resource "google_secret_manager_secret" "redis" {
  count     = var.redis_enabled ? 1 : 0
  secret_id = "twiggy-redis-auth"
  replication {
    auto {}
  }
  depends_on = [google_project_service.api]
}

resource "google_secret_manager_secret_version" "redis" {
  count                  = var.redis_enabled ? 1 : 0
  secret                 = google_secret_manager_secret.redis[0].id
  secret_data_wo         = google_redis_instance.menu[0].auth_string
  secret_data_wo_version = 1
  lifecycle {
    replace_triggered_by = [google_redis_instance.menu[0].auth_string]
  }
}

resource "google_secret_manager_secret_iam_member" "read_redis" {
  count     = var.redis_enabled ? 1 : 0
  secret_id = google_secret_manager_secret.redis[0].id
  role      = "roles/secretmanager.secretAccessor"
  member    = google_service_account.runtime.member
}

resource "google_monitoring_alert_policy" "redis_fallback" {
  count                 = var.redis_enabled ? 1 : 0
  display_name          = "Twiggy rate limiter or menu cache degraded"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.email.name]
  conditions {
    display_name = "Redis fallback on Cloud Run"
    condition_matched_log {
      filter = "resource.type=\"cloud_run_revision\" AND resource.labels.service_name=\"${local.service}\" AND jsonPayload.event=\"redis-fallback\""
    }
  }
  alert_strategy {
    auto_close = "1800s"
    notification_rate_limit { period = "1800s" }
  }
}

resource "google_monitoring_alert_policy" "redis_memory" {
  count                 = var.redis_enabled ? 1 : 0
  display_name          = "Twiggy Redis memory pressure"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.email.name]
  conditions {
    display_name = "Redis memory above 80% for five minutes"
    condition_threshold {
      filter = join(" AND ", [
        "resource.type = \"redis_instance\"",
        "metric.type = \"redis.googleapis.com/stats/memory/usage_ratio\"",
        "resource.labels.region = \"${var.region}\"",
        "resource.labels.instance_id = monitoring.regex.full_match(\"(.*/)?${google_redis_instance.menu[0].name}\")"
      ])
      duration        = "300s"
      comparison      = "COMPARISON_GT"
      threshold_value = 0.8
      aggregations {
        alignment_period   = "60s"
        per_series_aligner = "ALIGN_MAX"
      }
    }
  }
}

# Delivery must be able to reuse just this subnet on later image updates.
resource "google_compute_subnetwork_iam_member" "delivery_redis" {
  count      = var.redis_enabled ? 1 : 0
  region     = var.region
  subnetwork = google_compute_subnetwork.redis[0].name
  role       = "roles/compute.networkUser"
  member     = google_service_account.delivery.member
}
