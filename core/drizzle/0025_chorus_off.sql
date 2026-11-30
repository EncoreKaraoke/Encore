PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_room_settings` (
	`room_id` text PRIMARY KEY NOT NULL,
	`queue_order` text DEFAULT 'fair' NOT NULL,
	`tv_progress_style` text DEFAULT 'edge' NOT NULL,
	`tv_background_style` text DEFAULT 'off' NOT NULL,
	`tv_background_color` text DEFAULT '#001d31' NOT NULL,
	`tv_background_dim` real DEFAULT 0 NOT NULL,
	`tv_visualizer` text DEFAULT 'plasma' NOT NULL,
	`song_intro_enabled` integer DEFAULT true NOT NULL,
	`song_intro_ms` integer DEFAULT 2500 NOT NULL,
	`max_quality_rank` integer,
	`lyrics_ball` text DEFAULT 'off' NOT NULL,
	`lyrics_highlight` text DEFAULT 'word' NOT NULL,
	`lyrics_lead_ms` integer DEFAULT 40 NOT NULL,
	`lyrics_scale_pct` integer DEFAULT 100 NOT NULL,
	`lyrics_font` text DEFAULT 'system' NOT NULL,
	`lyrics_case` text DEFAULT 'natural' NOT NULL,
	`lyrics_lines_before` integer DEFAULT 2 NOT NULL,
	`lyrics_lines_after` integer DEFAULT 2 NOT NULL,
	`guide_level_default` real DEFAULT 0 NOT NULL,
	`loudness_normalization` integer DEFAULT false NOT NULL,
	`presence_grace_minutes` integer DEFAULT 90 NOT NULL,
	`tv_reactions` integer DEFAULT true NOT NULL,
	`tv_chorus` integer DEFAULT false NOT NULL,
	`up_for_grabs` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_room_settings`("room_id", "queue_order", "tv_progress_style", "tv_background_style", "tv_background_color", "tv_background_dim", "tv_visualizer", "song_intro_enabled", "song_intro_ms", "max_quality_rank", "lyrics_ball", "lyrics_highlight", "lyrics_lead_ms", "lyrics_scale_pct", "lyrics_font", "lyrics_case", "lyrics_lines_before", "lyrics_lines_after", "guide_level_default", "loudness_normalization", "presence_grace_minutes", "tv_reactions", "tv_chorus", "up_for_grabs") SELECT "room_id", "queue_order", "tv_progress_style", "tv_background_style", "tv_background_color", "tv_background_dim", "tv_visualizer", "song_intro_enabled", "song_intro_ms", "max_quality_rank", "lyrics_ball", "lyrics_highlight", "lyrics_lead_ms", "lyrics_scale_pct", "lyrics_font", "lyrics_case", "lyrics_lines_before", "lyrics_lines_after", "guide_level_default", "loudness_normalization", "presence_grace_minutes", "tv_reactions", "tv_chorus", "up_for_grabs" FROM `room_settings`;--> statement-breakpoint
DROP TABLE `room_settings`;--> statement-breakpoint
ALTER TABLE `__new_room_settings` RENAME TO `room_settings`;--> statement-breakpoint
-- HAND-ADDED, as in 0001: the new default reaches no room that already exists, because every save writes the whole
-- row and a stored `true` cannot tell a host's choice from the old default. The owner's ruling (#1513) is that every
-- saved room starts off; a host who wants the chorus turns it back on.
UPDATE `room_settings` SET `tv_chorus` = false;--> statement-breakpoint
PRAGMA foreign_keys=ON;