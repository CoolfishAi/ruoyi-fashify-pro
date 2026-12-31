CREATE INDEX "idx_infra_loginlog_create_time" ON "infra_login_log" USING btree ("create_time");--> statement-breakpoint
CREATE INDEX "idx_infra_oplog_create_time" ON "infra_operate_log" USING btree ("create_time");--> statement-breakpoint
CREATE INDEX "idx_infra_file_tenant_path" ON "infra_file" USING btree ("tenant_id","path");--> statement-breakpoint
CREATE INDEX "idx_infra_job_log_create_time" ON "infra_job_log" USING btree ("create_time");