variable "group_orders_enabled" {
  type    = bool
  default = false
}

variable "open_meteo_enabled" {
  type    = bool
  default = false
}

variable "retain_group_ttl" {
  description = "Keep cleanup active if group ordering is switched off after first use."
  type        = bool
  default     = false
}

resource "google_firestore_field" "group_expiry" {
  count      = var.group_orders_enabled || var.retain_group_ttl ? 1 : 0
  database   = google_firestore_database.app.name
  collection = "groups"
  field      = "expires"
  ttl_config {}

  # Keep cleanup running even if the application switch is later turned off.
  lifecycle {
    prevent_destroy = true
  }
}
