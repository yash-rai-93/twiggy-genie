# Only the two opt-ins and TTL on groups.expires may change.
def flags: ["GROUP_ORDERS_ENABLED", "OPEN_METEO_ENABLED"];
def feature: .name as $n | flags | index($n) != null;
def stable:
  {name,location,project,ingress,invoker_iam_disabled,deletion_protection,traffic,
   template: (.template[0] | del(.revision) | .containers[0].env |= map(select(feature|not)))};
def expiry:
  .address=="google_firestore_field.group_expiry[0]" and
  (.change.actions==["create"] or .change.actions==["no-op"]) and
  (.change.after | .database=="(default)" and .collection=="groups" and
    .field=="expires" and (.ttl_config|length)==1);
def service:
  .address=="google_cloud_run_v2_service.app" and
  (.change.actions==["update"] or .change.actions==["no-op"]) and
  (.change.before|stable)==(.change.after|stable) and
  ([.change.after.template[0].containers[0].env[] | select(feature) |
    if .value=="true" and (.value_source|length)==0 then .name else null end] | sort)==flags;
any(.resource_changes[]; expiry) and any(.resource_changes[]; service) and
all(.resource_changes[]; .change.actions==["no-op"] or expiry or service)
