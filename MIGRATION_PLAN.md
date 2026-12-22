# Release, rollback and recovery

## Current release

There is no Firestore document migration, index creation, IAM update or change to the application image layout in this data sprint. Existing users and orders stay in place. The new local manifest is additive. The previous installer ignores it. The application still reads the same two catalogue files and the evaluation runner still reads the original fixture path.

1. Record the previous working revision, commit and input digest. Use a clean checkout and supported Linux build host. Verify `npm run doctor`, then `npm run data` twice. The second run must be unchanged. Check counts and source hash in the local marker.
2. Run the checks in [TESTING_REPORT.md](TESTING_REPORT.md). Compare the original and regenerated table digests. Reject partial output or digest drift. Never build from a workspace with an active or failed install.
3. A owns release sequencing. Promote only a checked revision. On regression restore traffic to the prior known-good revision through the manual workflow in [infra/README.md](infra/README.md). To recover build data, re-run the pinned release in a fresh workspace. No production document write is needed.
4. For future schema migrations, version the reader first. Accept legacy documents as v1, deploy an additive writer, and run a read-only inventory before any backfill. Require a verified restore point. Backfill only missing new fields using bounded cursor pages, update preconditions and recorded checkpoints. Repeating a page must be safe. Stop on unexpected shape or conflicting updates. Compare counts and sample snapshot totals. Retain old fields until rollback and retention windows close. Never bulk-replace existing documents.

## Backup proposal · disabled

The stack protects database deletion and versions the Terraform state bucket. Neither recovers overwritten user documents. [#32](https://github.com/yash-rai-93/twiggy-genie/issues/32) requires cost, privacy and retention approval. The [daily schedule](recovery/firestore-backups.tf.example) and [mock test](recovery/backup-plan.tftest.hcl.example) are deliberately outside the active Terraform root. No new resource will be provisioned by the existing installer.

For review, in a disposable checkout copy the example to `infra/terraform/backup.tf` and its test to `infra/terraform/tests/backup.tftest.hcl`. Use Terraform 1.12.2, the committed provider lock and backend-free init, fmt, validate and test as described in the infrastructure runbook. Before any future activation, A must review the diff and a plan in the **existing** state, confirm default database, daily recurrence, retention of 604800 seconds and zero replacements or deletes. Do not apply the disposable test configuration. Monitor successful backup creation and age of the latest restorable copy.

A daily backup suggests an initial recovery point objective of 24 hours, dependent on successful snapshots. Proposed recovery time objective is four hours after detection. Neither is a guarantee. Seven-day PITR is a separate option on the existing resource via point_in_time_recovery_enablement. Consider it for sub-day accidental overwrites after reviewing storage charges and retention. Confirm earliest restorable time rather than assuming a full week on activation. No change is proposed to the live database today.

## Recovery drill

`python3 tests/sprint-recovery.py` runs the pinned CLI after setup. It creates only a synthetic demo account, revokes the token, commits one order, exports from a local emulator, stops it, imports into a second cold process and checks the order total, item, empty cart, consumed confirmation and absence of sessions. The ephemeral snapshot leaves with the temporary directory. This validates the application data shape across restart. It does not validate managed backup availability, infrastructure, IAM or Firebase Authentication recovery.

For a real incident, stop new writes, preserve the original database, record incident time and select an earlier verified backup. Restore to an isolated **new** database under restricted IAM. Never import over production. Check counts, nested order ownership, timestamps and totals. Invalidate restored credentials, pending consents and leases before allowing access. Reconcile Firebase Authentication separately. The present Store selects the default database, so an alternate database needs a reviewed client configuration or a separate recovery environment. Test auth, checkout and cancellation against sandbox identities before any controlled cutover. Keep the previous service and database intact for rollback. Record actual data loss and recovery duration. Live restoration awaits explicit authorization.
