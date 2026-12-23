# Only the two opt-ins and TTL on groups.expires may change.
def flags: ["GROUP_ORDERS_ENABLED", "OPEN_METEO_ENABLED"];
def feature: .name as $n | flags | index($n) != null;
# Google 7.14.0 output-only fields. New configurable fields are compared by default.
def without_outputs:
  del(.conditions,.create_time,.creator,.delete_time,.effective_annotations,
      .effective_labels,.etag,.expire_time,.generation,.last_modifier,
      .latest_created_revision,.latest_ready_revision,.observed_generation,
      .reconciling,.terminal_condition,.terraform_labels,.traffic_statuses,
      .uid,.update_time,.uri,.urls,.template[0].containers[0].build_info);
def stable:
  without_outputs | del(.template[0].revision) |
  .template[0].containers[0].env |= map(select(feature|not));
def expiry:
  .address=="google_firestore_field.group_expiry[0]" and
  (.change.actions==["create"] or .change.actions==["no-op"]) and
  (.change.after | .database=="(default)" and .collection=="groups" and
    .field=="expires" and (.ttl_config|length)==1);
def service:
  .address=="google_cloud_run_v2_service.app" and
  (.change.actions==["update"] or .change.actions==["no-op"]) and
  # Cloud Run generates a revision name when the previous CD suffix is cleared.
  ((.change.after.template[0].revision // "") == "" or
    .change.after.template[0].revision == .change.before.template[0].revision) and
  ((.change.after_unknown // {}) | without_outputs | all(..; . != true)) and
  (.change.before|stable)==(.change.after|stable) and
  ([.change.after.template[0].containers[0].env[] | select(feature) |
    if .value=="true" and (.value_source|length)==0 then .name else null end] | sort)==flags;
any(.resource_changes[]; expiry) and any(.resource_changes[]; service) and
all(.resource_changes[]; .change.actions==["no-op"] or expiry or service)
