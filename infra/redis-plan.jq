# Input is sensitive. Return a boolean only. Fail closed on drift outside this rollout.
def redis_creation:
  .change.actions == ["create"] and (
    .address as $addr | [
      "google_project_service.redis[\"compute.googleapis.com\"]",
      "google_project_service.redis[\"redis.googleapis.com\"]",
      "google_compute_network.redis[0]",
      "google_compute_subnetwork.redis[0]",
      "google_compute_subnetwork_iam_member.delivery_redis[0]",
      "google_redis_instance.menu[0]",
      "google_secret_manager_secret.redis[0]",
      "google_secret_manager_secret_version.redis[0]",
      "google_secret_manager_secret_iam_member.read_redis[0]",
      "google_monitoring_alert_policy.redis_memory[0]",
      "google_monitoring_alert_policy.redis_fallback[0]"
    ] | index($addr) != null
  );
def stable_service:
  {name,location,project,ingress,invoker_iam_disabled,deletion_protection,traffic,
   template: (.template[0] | del(.revision,.vpc_access)
    | .containers[0].env |= map(select(.name|startswith("REDIS_")|not)))};
def attach:
  .address == "google_cloud_run_v2_service.app" and
  .change.actions == ["update"] and
  (.change.before | stable_service) == (.change.after | stable_service);
([.resource_changes[] | select(.address=="google_redis_instance.menu[0]")] | length == 1)
and all(.resource_changes[]; .change.actions == ["no-op"] or redis_creation or attach)
