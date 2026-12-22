locals {
  repository    = "yash-rai-93/twiggy-genie"
  repository_id = "1506668000"
  owner_id      = "132800857"
  allowed = join(" && ", [
    "assertion.repository_id == '${local.repository_id}'",
    "assertion.repository_owner_id == '${local.owner_id}'",
    "assertion.repository == '${local.repository}'",
    "assertion.ref == 'refs/heads/main'",
    "assertion.workflow_ref == '${local.repository}/.github/workflows/gcp.yml@refs/heads/main'",
    "assertion.event_name in ['push','workflow_dispatch']"
  ])
}
resource "google_service_account" "runtime" {
  account_id   = "twiggy-runtime"
  display_name = "Twiggy runtime"
  depends_on   = [google_project_service.api]
}
resource "google_service_account" "delivery" {
  account_id   = "twiggy-delivery"
  display_name = "Twiggy GitHub delivery"
  depends_on   = [google_project_service.api]
}
resource "google_project_iam_member" "runtime" {
  for_each = toset(["roles/datastore.user", "roles/aiplatform.user"])
  project  = var.project_id
  role     = each.key
  member   = google_service_account.runtime.member
}
resource "google_secret_manager_secret_iam_member" "read_auth" {
  secret_id = google_secret_manager_secret.auth.id
  role      = "roles/secretmanager.secretAccessor"
  member    = google_service_account.runtime.member
}
resource "google_iam_workload_identity_pool" "github" {
  workload_identity_pool_id = "twiggy-actions"
  display_name              = "Twiggy GitHub Actions"
  depends_on                = [google_project_service.api]
}
resource "google_iam_workload_identity_pool_provider" "github" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = "github"
  attribute_mapping = {
    "google.subject" = "assertion.repository_id"
  }
  attribute_condition = local.allowed
  oidc { issuer_uri = "https://token.actions.githubusercontent.com" }
}
resource "google_service_account_iam_member" "federation" {
  service_account_id = google_service_account.delivery.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principal://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/subject/${local.repository_id}"
  depends_on         = [google_iam_workload_identity_pool_provider.github]
}
resource "google_service_account_iam_member" "pass_runtime" {
  service_account_id = google_service_account.runtime.name
  role               = "roles/iam.serviceAccountUser"
  member             = google_service_account.delivery.member
}
resource "google_artifact_registry_repository_iam_member" "publish" {
  repository = google_artifact_registry_repository.images.repository_id
  location   = var.region
  role       = "roles/artifactregistry.writer"
  member     = google_service_account.delivery.member
}
resource "google_cloud_run_v2_service_iam_member" "release" {
  name     = google_cloud_run_v2_service.app.name
  location = var.region
  role     = "roles/run.developer"
  member   = google_service_account.delivery.member
}
resource "google_project_iam_member" "service_use" {
  project = var.project_id
  role    = "roles/serviceusage.serviceUsageConsumer"
  member  = google_service_account.delivery.member
}
# gcloud waits on regional operations, which are outside the service IAM resource.
resource "google_project_iam_custom_role" "wait" {
  role_id     = "twiggyReleaseObserver"
  title       = "Twiggy release operation reader"
  permissions = ["run.operations.get", "resourcemanager.projects.get"]
  depends_on  = [google_project_service.api]
}
resource "google_project_iam_member" "wait" {
  project = var.project_id
  role    = google_project_iam_custom_role.wait.name
  member  = google_service_account.delivery.member
}
output "github_config" {
  value = jsonencode({
    project  = var.project_id
    region   = var.region
    provider = google_iam_workload_identity_pool_provider.github.name
    account  = google_service_account.delivery.email
    public   = var.public
  })
}
