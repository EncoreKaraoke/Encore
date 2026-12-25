// The cheer kinds' icons on the TV: the header slot, the margin particles and the tally share them. An emoji cheer
// (#5933) shows its own glyph instead.
import type { Component } from 'svelte';
import type { ReactionKind } from '$lib/contract';
import Clap from '$lib/components/enc/icons/Clap.svelte';
import Flame from '$lib/components/enc/icons/Flame.svelte';
import Heart from '$lib/components/enc/icons/Heart.svelte';
import Restart from '$lib/components/enc/icons/Restart.svelte';
import Star from '$lib/components/enc/icons/Star.svelte';

export const ICON: Record<ReactionKind, Component> = {
	clap: Clap,
	love: Heart,
	fire: Flame,
	star: Star,
	again: Restart
};
