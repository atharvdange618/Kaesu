CREATE TABLE `activity_log` (
	`id` text PRIMARY KEY NOT NULL,
	`ledger_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`action` text NOT NULL,
	`snapshot_json` text,
	`changes_json` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`ledger_id`) REFERENCES `ledgers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "activity_log_entity_type_check" CHECK("activity_log"."entity_type" in ('expense', 'settlement')),
	CONSTRAINT "activity_log_action_check" CHECK("activity_log"."action" in ('created', 'updated', 'deleted'))
);
--> statement-breakpoint
CREATE INDEX `activity_log_ledger_idx` ON `activity_log` (`ledger_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `activity_log_entity_idx` ON `activity_log` (`entity_type`,`entity_id`);