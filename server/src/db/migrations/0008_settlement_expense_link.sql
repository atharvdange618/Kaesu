ALTER TABLE `settlements` ADD `expense_id` text REFERENCES `expenses`(`id`) ON DELETE set null;--> statement-breakpoint
CREATE INDEX `settlements_expense_idx` ON `settlements` (`expense_id`);
