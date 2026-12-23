variable "project_id" {
  type = string
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{4,28}[a-z0-9]$", var.project_id))
    error_message = "Supply a valid project ID."
  }
}
variable "project_number" {
  type = string
  validation {
    condition     = can(regex("^[0-9]{6,20}$", var.project_number))
    error_message = "Project numbers must be numeric."
  }
}
variable "region" {
  type    = string
  default = "asia-south1"
}
variable "image" {
  description = "Bootstrap image from the private registry. CD owns subsequent revisions."
  type        = string
  default     = ""
}
variable "model" {
  type    = string
  default = "gemini-3.5-flash-lite"
  validation {
    condition     = can(regex("^(rules|gemini-[a-z0-9.-]+)$", var.model))
    error_message = "Use rules or a Gemini model ID."
  }
}
variable "public" {
  type    = bool
  default = true
}
variable "alert_email" {
  type = string
}
variable "billing_account" {
  type      = string
  sensitive = true
}
variable "budget" {
  type    = number
  default = 0
  validation {
    condition     = var.budget >= 0 && var.budget == floor(var.budget)
    error_message = "Use whole units, or zero to skip budget creation."
  }
}
variable "currency" {
  type    = string
  default = "INR"
  validation {
    condition     = can(regex("^[A-Z]{3}$", var.currency))
    error_message = "Use the billing account's three-letter currency code."
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}

locals {
  service = "twiggy-genie"
  api = toset([
    "cloudresourcemanager.googleapis.com", "iam.googleapis.com", "iamcredentials.googleapis.com",
    "sts.googleapis.com", "artifactregistry.googleapis.com", "run.googleapis.com",
    "firestore.googleapis.com", "firebaserules.googleapis.com", "identitytoolkit.googleapis.com",
    "apikeys.googleapis.com", "secretmanager.googleapis.com", "aiplatform.googleapis.com",
    "storage.googleapis.com", "monitoring.googleapis.com", "logging.googleapis.com",
    "billingbudgets.googleapis.com"
  ])
  registry = "${var.region}-docker.pkg.dev/${var.project_id}/twiggy/${local.service}"
}

resource "google_project_service" "api" {
  for_each           = local.api
  service            = each.key
  disable_on_destroy = false
}

resource "google_artifact_registry_repository" "images" {
  location      = var.region
  repository_id = "twiggy"
  format        = "DOCKER"
  cleanup_policies {
    id     = "delete-old"
    action = "DELETE"
    condition {
      tag_state  = "ANY"
      older_than = "2592000s"
    }
  }
  cleanup_policies {
    id     = "keep-recent"
    action = "KEEP"
    most_recent_versions { keep_count = 10 }
  }
  depends_on = [google_project_service.api]
}

resource "google_storage_bucket" "private" {
  name                        = "${var.project_id}-twiggy-private"
  location                    = var.region
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = false
  depends_on                  = [google_project_service.api]
}

resource "google_firestore_database" "app" {
  name                    = "(default)"
  location_id             = var.region
  type                    = "FIRESTORE_NATIVE"
  delete_protection_state = "DELETE_PROTECTION_ENABLED"
  deletion_policy         = "ABANDON"
  depends_on              = [google_project_service.api]
}

resource "google_firestore_field" "token_expiry" {
  database   = google_firestore_database.app.name
  collection = "tokens"
  field      = "expires"
  ttl_config {}
}

resource "google_firebaserules_ruleset" "deny" {
  source {
    files {
      name    = "firestore.rules"
      content = file("${path.module}/../../firestore.rules")
    }
  }
  lifecycle { create_before_destroy = true }
  depends_on = [google_firestore_database.app]
}
resource "google_firebaserules_release" "deny" {
  name         = "cloud.firestore"
  ruleset_name = "projects/${var.project_id}/rulesets/${google_firebaserules_ruleset.deny.name}"
}

resource "google_identity_platform_config" "auth" {
  # Identity Platform returns these blocks even for email-only projects.
  # Keep them explicit so an unrelated rollout never plans to remove them.
  multi_tenant { allow_tenants = false }
  sign_in {
    phone_number {
      enabled            = false
      test_phone_numbers = {}
    }
    email {
      enabled           = true
      password_required = true
    }
    anonymous { enabled = false }
  }
  depends_on = [google_project_service.api]
}

resource "google_apikeys_key" "auth" {
  name         = "twiggy-identity-toolkit"
  display_name = "Twiggy email sign-in"
  restrictions {
    api_targets { service = "identitytoolkit.googleapis.com" }
  }
  depends_on = [google_identity_platform_config.auth]
}

resource "google_secret_manager_secret" "auth" {
  secret_id = "firebase-web-api-key"
  replication {
    auto {}
  }
  depends_on = [google_project_service.api]
}

resource "google_secret_manager_secret_version" "auth" {
  secret                 = google_secret_manager_secret.auth.id
  secret_data_wo         = google_apikeys_key.auth.key_string
  secret_data_wo_version = 1
  lifecycle { replace_triggered_by = [google_apikeys_key.auth] }
}

output "registry" { value = local.registry }
output "url" { value = google_cloud_run_v2_service.app.uri }
output "private_bucket" { value = google_storage_bucket.private.name }
output "initial_image" { value = google_cloud_run_v2_service.app.template[0].containers[0].image }
