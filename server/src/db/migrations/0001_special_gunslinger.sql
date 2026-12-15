PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_expense_participants` (
	`expense_id` text NOT NULL,
	`user_id` text NOT NULL,
	`position` integer NOT NULL,
	`share_paise` integer NOT NULL,
	PRIMARY KEY(`expense_id`, `user_id`),
	FOREIGN KEY (`expense_id`) REFERENCES `expenses`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "expense_participants_share_check" CHECK("__new_expense_participants"."share_paise" > 0)
);
--> statement-breakpoint
INSERT INTO `__new_expense_participants`("expense_id", "user_id", "position", "share_paise") SELECT p."expense_id", p."user_id", p."position", (e."amount_paise" / cnt."c") + CASE WHEN p."position" < (e."amount_paise" % cnt."c") THEN 1 ELSE 0 END FROM `expense_participants` p JOIN `expenses` e ON e."id" = p."expense_id" JOIN (SELECT "expense_id", COUNT(*) AS "c" FROM `expense_participants` GROUP BY "expense_id") cnt ON cnt."expense_id" = p."expense_id";--> statement-breakpoint
DROP TABLE `expense_participants`;--> statement-breakpoint
ALTER TABLE `__new_expense_participants` RENAME TO `expense_participants`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `expense_participants_user_idx` ON `expense_participants` (`user_id`);