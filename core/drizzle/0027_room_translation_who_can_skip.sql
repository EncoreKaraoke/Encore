ALTER TABLE `room_settings` ADD `lyrics_translation` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `room_settings` ADD `who_can_skip` text DEFAULT 'everyone' NOT NULL;