CREATE TABLE `template_participants` (
	`template_id` text NOT NULL,
	`user_id` text NOT NULL,
	`position` integer NOT NULL,
	`share_paise` integer,
	PRIMARY KEY(`template_id`, `user_id`),
	FOREIGN KEY (`template_id`) REFERENCES `templates`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "template_participants_share_check" CHECK("template_participants"."share_paise" is null or "template_participants"."share_paise" > 0)
);
--> statement-breakpoint
CREATE INDEX `template_participants_user_idx` ON `template_participants` (`user_id`);--> statement-breakpoint
CREATE TABLE `template_runs` (
	`template_id` text NOT NULL,
	`due_date` text NOT NULL,
	`expense_id` text NOT NULL,
	`logged_at` integer NOT NULL,
	PRIMARY KEY(`template_id`, `due_date`),
	FOREIGN KEY (`template_id`) REFERENCES `templates`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`expense_id`) REFERENCES `expenses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `template_runs_expense_idx` ON `template_runs` (`expense_id`);--> statement-breakpoint
CREATE TABLE `templates` (
	`id` text PRIMARY KEY NOT NULL,
	`ledger_id` text NOT NULL,
	`mode` text NOT NULL,
	`due_day` integer NOT NULL,
	`amount_paise` integer,
	`split_mode` text DEFAULT 'equal' NOT NULL,
	`paid_by_id` text NOT NULL,
	`category` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`paused` integer DEFAULT false NOT NULL,
	`created_by_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`ledger_id`) REFERENCES `ledgers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`paid_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "templates_mode_check" CHECK("templates"."mode" in ('fixed', 'variable')),
	CONSTRAINT "templates_due_day_check" CHECK("templates"."due_day" between 1 and 28),
	CONSTRAINT "templates_amount_check" CHECK(("templates"."mode" = 'fixed' and "templates"."amount_paise" > 0) or ("templates"."mode" = 'variable' and "templates"."amount_paise" is null)),
	CONSTRAINT "templates_split_mode_check" CHECK("templates"."split_mode" in ('equal', 'exact')),
	CONSTRAINT "templates_category_check" CHECK("templates"."category" in ('rent', 'electricity', 'water', 'internet', 'groceries', 'eating_out', 'household', 'maid', 'transport', 'other'))
);
--> statement-breakpoint
CREATE INDEX `templates_ledger_idx` ON `templates` (`ledger_id`);