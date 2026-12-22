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
def resource($addr):
  [.resource_changes[] | select(.address==$addr) | .change] |
  if length==1 then .[0] else error("Missing or duplicate rollout resource") end;
def valid_attachment($redis; $secret):
  .after.template[0] as $t |
  .after_unknown.template[0].containers[0].env as $unknown |
  $t.vpc_access[0] as $v |
  ($t.vpc_access | length)==1 and $v.egress=="PRIVATE_RANGES_ONLY" and
  ($v.network_interfaces | length)==1 and
  $v.network_interfaces[0].network=="twiggy-cache" and
  $v.network_interfaces[0].subnetwork=="twiggy-run" and
  (($t.containers[0].env | to_entries | map(select(.value.name|startswith("REDIS_")))) as $bindings |
    ($bindings|map(.value.name)|sort)==["REDIS_CA","REDIS_HOST","REDIS_PASSWORD","REDIS_PORT"] and
    all($bindings[];
      .key as $i | .value as $e |
      if $e.name=="REDIS_PASSWORD" then
        $e.value_source[0].secret_key_ref[0] as $ref |
        ($e.value // "")=="" and $ref.secret=="twiggy-redis-auth" and
        (if $secret.after_unknown.version==true then
           $unknown[$i].value_source[0].secret_key_ref[0].version==true
         else ($ref.version|length)>0 and $ref.version==($secret.after.version|tostring) end)
      else
        ({"REDIS_HOST":"host","REDIS_PORT":"port","REDIS_CA":"server_ca_certs"}[$e.name]) as $attr |
        ($e.value_source|length)==0 and
        (if $redis.after_unknown[$attr]==true then $unknown[$i].value==true
         else ($e.value|length)>0 and $e.value==(
           if $attr=="server_ca_certs" then [$redis.after.server_ca_certs[].cert]|join("\n")
           else $redis.after[$attr]|tostring end) end)
      end));
resource("google_cloud_run_v2_service.app") as $app |
resource("google_redis_instance.menu[0]") as $redis |
resource("google_secret_manager_secret_version.redis[0]") as $secret |
$redis.after.name=="twiggy-cache" and $redis.after.auth_enabled==true and
$redis.after.transit_encryption_mode=="SERVER_AUTHENTICATION" and
($app | valid_attachment($redis;$secret)) and
all(.resource_changes[];
  .change.actions == ["no-op"] or redis_creation or
  (.address=="google_cloud_run_v2_service.app" and .change.actions==["update"] and
   (.change.before|stable_service)==(.change.after|stable_service)))
