CREATE TABLE `account_merges` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`into_person_id` text NOT NULL,
	`payload` text NOT NULL,
	`created_at` integer NOT NULL,
	`applies_at` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	CONSTRAINT "account_merges_status" CHECK("account_merges"."status" IN ('pending', 'applied', 'undone'))
);
--> statement-breakpoint
CREATE INDEX `account_merges_person_idx` ON `account_merges` (`person_id`,`status`);--> statement-breakpoint
CREATE TABLE `admin_sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `crate_items` (
	`id` text PRIMARY KEY NOT NULL,
	`crate_id` text NOT NULL,
	`media_id` text NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`crate_id`) REFERENCES `crates`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`media_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `crate_items_song_idx` ON `crate_items` (`crate_id`,`media_id`);--> statement-breakpoint
CREATE INDEX `crate_items_media_idx` ON `crate_items` (`media_id`);--> statement-breakpoint
CREATE TABLE `crates` (
	`id` text PRIMARY KEY NOT NULL,
	`room_id` text NOT NULL,
	`name` text NOT NULL,
	`phase` text,
	`hidden` integer DEFAULT false NOT NULL,
	`position` integer NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `crates_room_live_idx` ON `crates` (`room_id`,`deleted_at`);--> statement-breakpoint
CREATE TABLE `global_settings` (
	`id` text PRIMARY KEY DEFAULT 'singleton' NOT NULL,
	`join_origin` text DEFAULT '' NOT NULL,
	`max_processes_per_singer` integer DEFAULT 10 NOT NULL,
	`max_phones` integer DEFAULT 20 NOT NULL,
	`save_music_videos` integer DEFAULT false NOT NULL,
	`banned_songs` text,
	`shame_phrases` text,
	`builtin_ban_allowed` integer DEFAULT false NOT NULL,
	`tv_extras` text,
	`proxy_origin` text DEFAULT '' NOT NULL,
	`lists_on` text
);
--> statement-breakpoint
CREATE TABLE `held_completions` (
	`job_id` text PRIMARY KEY NOT NULL,
	`media_id` text NOT NULL,
	`message` text NOT NULL,
	`held_at` integer NOT NULL,
	FOREIGN KEY (`media_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `held_completions_media_idx` ON `held_completions` (`media_id`);--> statement-breakpoint
CREATE TABLE `host_asks` (
	`room_id` text NOT NULL,
	`singer_id` text NOT NULL,
	`control` text NOT NULL,
	`at` integer NOT NULL,
	`cancelled` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`room_id`, `singer_id`, `control`),
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`singer_id`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `host_invites` (
	`id` text PRIMARY KEY NOT NULL,
	`room_id` text NOT NULL,
	`from_singer_id` text,
	`asked_by` text NOT NULL,
	`to_singer_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`from_singer_id`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`asked_by`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`to_singer_id`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "host_invites_status" CHECK("host_invites"."status" IN ('pending', 'accepted', 'declined', 'expired', 'cancelled'))
);
--> statement-breakpoint
CREATE INDEX `host_invites_room_idx` ON `host_invites` (`room_id`,`status`);--> statement-breakpoint
CREATE TABLE `job_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`job_id` text NOT NULL,
	`media_id` text NOT NULL,
	`processing_id` text NOT NULL,
	`job_type` text NOT NULL,
	`attempt` integer DEFAULT 1 NOT NULL,
	`worker_id` text,
	`enqueued_at` integer NOT NULL,
	`assigned_at` integer,
	`started_at` integer,
	`finished_at` integer,
	`outcome` text,
	`error` text,
	`engine` text,
	`model` text,
	`backend` text,
	`device` text,
	`threads` integer,
	`asr_model` text,
	`sync_mode` text,
	`aligner` text,
	`audio_sec` integer,
	`stages` text,
	`selection` text,
	`trail` text,
	`lyrics_note` text,
	`concurrency` integer,
	`demucs_jobs` integer,
	`asr_compute` text,
	`hand_set` text,
	`profile` text,
	`vad_threads` integer,
	`emission_threads` integer,
	`warm_separator` integer,
	`asr_threads` integer,
	`asr_batch` integer,
	`asr_engine` text,
	`warmup` integer,
	`cohere_batch` integer,
	FOREIGN KEY (`media_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `job_attempts_media_idx` ON `job_attempts` (`media_id`,`enqueued_at`);--> statement-breakpoint
CREATE INDEX `job_attempts_processing_idx` ON `job_attempts` (`processing_id`);--> statement-breakpoint
CREATE INDEX `job_attempts_job_idx` ON `job_attempts` (`job_id`);--> statement-breakpoint
CREATE INDEX `job_attempts_type_finished_idx` ON `job_attempts` (`job_type`,`finished_at`);--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`media_id` text NOT NULL,
	`processing_id` text DEFAULT '' NOT NULL,
	`singer_id` text,
	`job_type` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`priority` integer DEFAULT 0 NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`max_attempts` integer DEFAULT 3 NOT NULL,
	`worker_id` text,
	`stage` text,
	`progress_pct` integer DEFAULT 0 NOT NULL,
	`eta_sec` integer,
	`error` text,
	`lease_expires_at` integer,
	`pin_worker_id` text,
	`pin_engine` text,
	`pin_model` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`media_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`singer_id`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_live_media_type_idx` ON `jobs` (`media_id`,`job_type`) WHERE "jobs"."status" NOT IN ('failed', 'canceled');--> statement-breakpoint
CREATE INDEX `jobs_media_type_updated_idx` ON `jobs` (`media_id`,`job_type`,`updated_at`);--> statement-breakpoint
CREATE INDEX `jobs_singer_idx` ON `jobs` (`singer_id`);--> statement-breakpoint
CREATE TABLE `lyrics_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`media_id` text NOT NULL,
	`by_singer_id` text,
	`by_person_id` text,
	`kind` text NOT NULL,
	`line` text,
	`note` text,
	`created_at` integer NOT NULL,
	`closed_at` integer,
	`closed_by` text,
	`closed_reason` text,
	FOREIGN KEY (`media_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`by_singer_id`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`by_person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `lyrics_reports_created_idx` ON `lyrics_reports` (`created_at`);--> statement-breakpoint
CREATE INDEX `lyrics_reports_media_idx` ON `lyrics_reports` (`media_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `lyrics_reports_open_idx` ON `lyrics_reports` (`media_id`,`by_singer_id`) WHERE "lyrics_reports"."closed_at" IS NULL;--> statement-breakpoint
CREATE TABLE `media` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`source_ref` text NOT NULL,
	`title` text NOT NULL,
	`artist` text,
	`duration_sec` integer NOT NULL,
	`thumbnail` text,
	`view_count` integer,
	`lyrics_status` text,
	`stem_status` text DEFAULT 'none' NOT NULL,
	`original_ref` text,
	`original_bytes` integer,
	`instrumental_ref` text,
	`vocals_ref` text,
	`guide_mix_ref` text,
	`made_keys` text,
	`song_profile` text,
	`lyrics_ref` text,
	`lyrics_candidates` text,
	`lyrics_override_ref` text,
	`lyrics_override_text` text,
	`lyrics_edit_rev` integer,
	`lyrics_offset_ms` integer,
	`artist_canonical` text,
	`title_canonical` text,
	`artist_credit` text,
	`mbid` text,
	`annotation_source` text,
	`annotation_confidence` text,
	`album` text,
	`year` integer,
	`separator_engine` text,
	`separator_model` text,
	`provenance` text,
	`raw_title` text,
	`raw_uploader` text,
	`language` text,
	`added_at` integer NOT NULL,
	`fetched_at` integer NOT NULL,
	`play_count` integer DEFAULT 0 NOT NULL,
	`last_played_at` integer,
	`kept` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `media_lyrics_edits` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`media_id` text NOT NULL,
	`rev` integer NOT NULL,
	`at` integer NOT NULL,
	`ref` text,
	`text` text,
	FOREIGN KEY (`media_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `media_lyrics_edits_media_idx` ON `media_lyrics_edits` (`media_id`,`seq`);--> statement-breakpoint
CREATE TABLE `media_not_same` (
	`media_id` text NOT NULL,
	`other_id` text NOT NULL,
	PRIMARY KEY(`media_id`, `other_id`),
	FOREIGN KEY (`media_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`other_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `media_tags` (
	`media_id` text NOT NULL,
	`kind` text NOT NULL,
	`value` text NOT NULL,
	FOREIGN KEY (`media_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `media_tags_kind_value_idx` ON `media_tags` (`kind`,`value`);--> statement-breakpoint
CREATE INDEX `media_tags_media_idx` ON `media_tags` (`media_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `media_tags_unique_idx` ON `media_tags` (`media_id`,`kind`,`value`);--> statement-breakpoint
CREATE TABLE `model_profile` (
	`id` text PRIMARY KEY DEFAULT 'default' NOT NULL,
	`profile` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `needs_you_seen` (
	`item_id` text PRIMARY KEY NOT NULL,
	`seen_at` integer NOT NULL,
	`seen_by` text,
	FOREIGN KEY (`seen_by`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `night_discards` (
	`room_id` text NOT NULL,
	`night_id` text NOT NULL,
	`singer_id` text NOT NULL,
	`person_id` text,
	`why` text NOT NULL,
	`sang_before` integer DEFAULT false NOT NULL,
	`settled_at` integer,
	PRIMARY KEY(`night_id`, `singer_id`, `why`),
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`night_id`) REFERENCES `nights`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`singer_id`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `night_opt_outs` (
	`singer_id` text,
	`person_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`singer_id`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "night_opt_outs_one_subject" CHECK(("night_opt_outs"."singer_id" IS NULL) <> ("night_opt_outs"."person_id" IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `night_opt_outs_singer_idx` ON `night_opt_outs` (`singer_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `night_opt_outs_person_idx` ON `night_opt_outs` (`person_id`);--> statement-breakpoint
CREATE TABLE `nights` (
	`id` text PRIMARY KEY NOT NULL,
	`room_id` text NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`cheers_unit` text DEFAULT 'people' NOT NULL,
	`place` text,
	`closed_at` integer,
	`ended_by_singer_id` text,
	`ended_by_person_id` text,
	`status` text DEFAULT 'closed' NOT NULL,
	`party_started_at` integer,
	`phase` text DEFAULT 'warmup' NOT NULL,
	`phase_mode` text DEFAULT 'auto' NOT NULL,
	`last_call` integer DEFAULT false NOT NULL,
	`phase_since` integer,
	`phase_held` text,
	`ending_at` integer,
	`ended_paused` integer DEFAULT false NOT NULL,
	`end_after_turn_id` text,
	`end_after_by_singer_id` text,
	`end_after_at` integer,
	`end_after_staged_at` integer,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`ended_by_singer_id`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`ended_by_person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`end_after_by_singer_id`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "nights_status" CHECK("nights"."status" IN ('open', 'ending', 'closed')),
	CONSTRAINT "nights_ending_at" CHECK(("nights"."status" = 'ending') = ("nights"."ending_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `nights_room_idx` ON `nights` (`room_id`,`ended_at`);--> statement-breakpoint
CREATE INDEX `nights_ended_idx` ON `nights` (`ended_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `nights_open_idx` ON `nights` (`room_id`) WHERE "nights"."status" != 'closed';--> statement-breakpoint
CREATE TABLE `participants` (
	`id` text PRIMARY KEY NOT NULL,
	`display_name` text NOT NULL,
	`slot` integer NOT NULL,
	`session_token` text NOT NULL,
	`joined_at` integer NOT NULL,
	`last_sung_at` integer,
	`room_id` text NOT NULL,
	`person_id` text,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "participants_slot_range" CHECK("participants"."slot" BETWEEN 1 AND 10)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `participants_session_token_idx` ON `participants` (`session_token`);--> statement-breakpoint
CREATE INDEX `participants_room_idx` ON `participants` (`room_id`);--> statement-breakpoint
CREATE INDEX `participants_person_idx` ON `participants` (`person_id`);--> statement-breakpoint
CREATE TABLE `people` (
	`id` text PRIMARY KEY NOT NULL,
	`display_name` text NOT NULL,
	`slot` integer NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "people_slot_range" CHECK("people"."slot" BETWEEN 1 AND 10)
);
--> statement-breakpoint
CREATE TABLE `performance_cheers` (
	`performance_id` text NOT NULL,
	`singer_id` text NOT NULL,
	`person_id` text,
	`at` integer NOT NULL,
	PRIMARY KEY(`performance_id`, `singer_id`),
	FOREIGN KEY (`performance_id`) REFERENCES `performances`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`singer_id`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `performance_cheers_person_idx` ON `performance_cheers` (`performance_id`,`person_id`);--> statement-breakpoint
CREATE INDEX `performance_cheers_singer_idx` ON `performance_cheers` (`singer_id`);--> statement-breakpoint
CREATE TABLE `performances` (
	`id` text PRIMARY KEY NOT NULL,
	`room_id` text NOT NULL,
	`night_id` text NOT NULL,
	`singer_id` text NOT NULL,
	`person_id` text,
	`media_id` text NOT NULL,
	`entry_id` text NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer NOT NULL,
	`end` text NOT NULL,
	`key_shift` integer DEFAULT 0 NOT NULL,
	`key_changes` integer DEFAULT 0 NOT NULL,
	`guide_level` real,
	`cheers` integer DEFAULT 0 NOT NULL,
	`partner_singer_id` text,
	`partner_person_id` text,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`night_id`) REFERENCES `nights`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`singer_id`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`partner_singer_id`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`partner_person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `performances_entry_idx` ON `performances` (`entry_id`);--> statement-breakpoint
CREATE INDEX `performances_singer_idx` ON `performances` (`singer_id`);--> statement-breakpoint
CREATE INDEX `performances_person_idx` ON `performances` (`person_id`);--> statement-breakpoint
CREATE INDEX `performances_night_idx` ON `performances` (`night_id`);--> statement-breakpoint
CREATE INDEX `performances_ended_idx` ON `performances` (`ended_at`);--> statement-breakpoint
CREATE INDEX `performances_room_ended_idx` ON `performances` (`room_id`,`ended_at`);--> statement-breakpoint
CREATE INDEX `performances_song_person_idx` ON `performances` (`person_id`,`media_id`,`ended_at`);--> statement-breakpoint
CREATE TABLE `person_devices` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	`prev_token_hash` text,
	`prev_valid_until` integer,
	`rotation_salt` text,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `person_devices_token_idx` ON `person_devices` (`token_hash`);--> statement-breakpoint
CREATE INDEX `person_devices_person_idx` ON `person_devices` (`person_id`);--> statement-breakpoint
CREATE TABLE `person_logins` (
	`person_id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`password_hash` text NOT NULL,
	`failed_count` integer DEFAULT 0 NOT NULL,
	`locked_until` integer,
	`reset_code_hash` text,
	`reset_expires_at` integer,
	`admin` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `person_logins_username_idx` ON `person_logins` (`username`);--> statement-breakpoint
CREATE TABLE `playback_state` (
	`room_id` text PRIMARY KEY NOT NULL,
	`current_entry_id` text,
	`position_sec` integer DEFAULT 0 NOT NULL,
	`position_at` integer,
	`is_playing` integer DEFAULT false NOT NULL,
	`key_shift` integer DEFAULT 0 NOT NULL,
	`background` text,
	`guide_level` real,
	`intro_until` integer,
	`held_until_ms` integer,
	`paused_by` text,
	`key_by` text,
	`guide_by` text,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `playlist_items` (
	`id` text PRIMARY KEY NOT NULL,
	`playlist_id` text NOT NULL,
	`media_ref_source` text NOT NULL,
	`media_ref` text NOT NULL,
	`title` text NOT NULL,
	`artist` text,
	`position` integer NOT NULL,
	`added_at` integer NOT NULL,
	FOREIGN KEY (`playlist_id`) REFERENCES `playlists`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `playlist_items_song_idx` ON `playlist_items` (`playlist_id`,`media_ref_source`,`media_ref`);--> statement-breakpoint
CREATE TABLE `playlists` (
	`id` text PRIMARY KEY NOT NULL,
	`singer_id` text,
	`person_id` text,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`last_used_at` integer,
	FOREIGN KEY (`singer_id`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "playlists_one_owner" CHECK(("playlists"."singer_id" IS NULL) <> ("playlists"."person_id" IS NULL))
);
--> statement-breakpoint
CREATE INDEX `playlists_singer_idx` ON `playlists` (`singer_id`);--> statement-breakpoint
CREATE INDEX `playlists_person_idx` ON `playlists` (`person_id`);--> statement-breakpoint
CREATE TABLE `plays` (
	`id` text PRIMARY KEY NOT NULL,
	`media_id` text NOT NULL,
	`entry_id` text NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`media_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `plays_at_idx` ON `plays` (`at`);--> statement-breakpoint
CREATE INDEX `plays_media_idx` ON `plays` (`media_id`,`at`);--> statement-breakpoint
CREATE UNIQUE INDEX `plays_entry_idx` ON `plays` (`entry_id`);--> statement-breakpoint
CREATE TABLE `queue_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`media_id` text NOT NULL,
	`singer_id` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`rotation_seq` integer NOT NULL,
	`added_at` integer NOT NULL,
	`key_shift` integer DEFAULT 0 NOT NULL,
	`guide_level` real,
	`deferred` integer DEFAULT false NOT NULL,
	`retries` integer DEFAULT 0 NOT NULL,
	`for_room` integer DEFAULT false NOT NULL,
	`surprise` integer DEFAULT false NOT NULL,
	`ready` integer DEFAULT false NOT NULL,
	`out_at` integer,
	`partner_singer_id` text,
	`duet_state` text,
	`duet_to` text,
	`duet_expires_at` integer,
	`duet_asked` integer DEFAULT false NOT NULL,
	`room_id` text NOT NULL,
	FOREIGN KEY (`media_id`) REFERENCES `media`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `queue_entries_room_idx` ON `queue_entries` (`room_id`);--> statement-breakpoint
CREATE INDEX `queue_entries_out_idx` ON `queue_entries` (`room_id`,`out_at`);--> statement-breakpoint
CREATE INDEX `queue_entries_media_idx` ON `queue_entries` (`media_id`);--> statement-breakpoint
CREATE TABLE `room_check_state` (
	`room_id` text NOT NULL,
	`check_id` text NOT NULL,
	`hidden_by` text,
	`hidden_at` integer,
	`asked_by` text,
	`asked_at` integer,
	PRIMARY KEY(`room_id`, `check_id`),
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`hidden_by`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`asked_by`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `room_grants` (
	`room_id` text NOT NULL,
	`singer_id` text NOT NULL,
	`control` text NOT NULL,
	PRIMARY KEY(`room_id`, `singer_id`, `control`),
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`singer_id`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `room_locks` (
	`room_id` text NOT NULL,
	`control` text NOT NULL,
	PRIMARY KEY(`room_id`, `control`),
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `room_settings` (
	`room_id` text PRIMARY KEY NOT NULL,
	`queue_order` text DEFAULT 'fair' NOT NULL,
	`tv_progress_style` text DEFAULT 'edge' NOT NULL,
	`tv_behind` text DEFAULT 'beat' NOT NULL,
	`tv_dim_late` integer DEFAULT true NOT NULL,
	`tv_next_mode` text DEFAULT 'end' NOT NULL,
	`tv_qr_mode` text DEFAULT 'between' NOT NULL,
	`tv_code_shown` integer DEFAULT true NOT NULL,
	`lyrics_ball` text DEFAULT 'off' NOT NULL,
	`lyrics_highlight` text DEFAULT 'word' NOT NULL,
	`lyrics_lead_ms` integer DEFAULT 40 NOT NULL,
	`lyrics_scale_pct` integer DEFAULT 100 NOT NULL,
	`lyrics_font` text DEFAULT 'sign' NOT NULL,
	`lyrics_case` text DEFAULT 'natural' NOT NULL,
	`lyrics_romanization` integer DEFAULT true NOT NULL,
	`lyrics_translation` integer DEFAULT false NOT NULL,
	`lyrics_lines_before` integer DEFAULT 1 NOT NULL,
	`lyrics_lines_after` integer DEFAULT 2 NOT NULL,
	`guide_level_default` real DEFAULT 0.35 NOT NULL,
	`presence_grace_minutes` integer DEFAULT 5 NOT NULL,
	`tv_reactions` integer DEFAULT true NOT NULL,
	`up_for_grabs` integer DEFAULT true NOT NULL,
	`who_can_skip` text DEFAULT 'everyone' NOT NULL,
	`auto_start_sec` integer DEFAULT 5 NOT NULL,
	`call_wait_sec` integer DEFAULT 5 NOT NULL,
	`songs_per_guest` integer DEFAULT 10,
	`audio_output` text DEFAULT 'tv' NOT NULL,
	`phase_peak_at` integer DEFAULT 1320 NOT NULL,
	`phase_late_at` integer DEFAULT 1470 NOT NULL,
	`list_shelves` text DEFAULT '{"kinds":["editorial","chart"],"regions":[],"tags":[]}' NOT NULL,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `rooms` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`created_at` integer NOT NULL,
	`tv_seat` text,
	`room_tv` text,
	`code_expires_at` integer,
	`previous_code` text,
	`previous_code_until` integer,
	`host_singer_id` text,
	`host_since` integer,
	`host_lock_all` integer DEFAULT false NOT NULL,
	`featured_crate_id` text,
	`featured_by` text,
	`featured_at` integer,
	`featured_shelf` text,
	FOREIGN KEY (`host_singer_id`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`featured_by`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rooms_code_idx` ON `rooms` (`code`);--> statement-breakpoint
CREATE TABLE `search_log` (
	`id` text PRIMARY KEY NOT NULL,
	`room_id` text NOT NULL,
	`singer_id` text,
	`person_id` text,
	`q` text NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`singer_id`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `search_log_room_at_idx` ON `search_log` (`room_id`,`at`);--> statement-breakpoint
CREATE INDEX `search_log_singer_at_idx` ON `search_log` (`singer_id`,`at`);--> statement-breakpoint
CREATE INDEX `search_log_person_at_idx` ON `search_log` (`person_id`,`at`);--> statement-breakpoint
CREATE TABLE `song_prefs` (
	`singer_id` text,
	`person_id` text,
	`media_id` text NOT NULL,
	`key_shift` integer DEFAULT 0 NOT NULL,
	`guide_level` real,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`singer_id`) REFERENCES `participants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "song_prefs_one_owner" CHECK(("song_prefs"."singer_id" IS NULL) <> ("song_prefs"."person_id" IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `song_prefs_singer_idx` ON `song_prefs` (`singer_id`,`media_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `song_prefs_person_idx` ON `song_prefs` (`person_id`,`media_id`);--> statement-breakpoint
CREATE TABLE `track_matches` (
	`track_key` text PRIMARY KEY NOT NULL,
	`state` text NOT NULL,
	`source` text,
	`source_ref` text,
	`matched_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `track_matches_matched_at_idx` ON `track_matches` (`matched_at`);--> statement-breakpoint
CREATE TABLE `workers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`first_seen` integer NOT NULL,
	`last_seen` integer NOT NULL,
	`last_hello` text NOT NULL,
	`settings` text DEFAULT '{}' NOT NULL,
	`forgotten_at` integer
);
