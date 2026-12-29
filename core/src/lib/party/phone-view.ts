// The phone's view of the room (#5852 layers: contract -> view -> parts -> screens). Phone screens read these names
// from here, never from $lib/contract, so a wire change lands in this one file. Today each is the wire shape or limit
// as it is. The TV's are in tv-view.ts.
export type {
	AddAllReport,
	ApiError,
	ArtistSongs,
	CheckId,
	Crate,
	CrateItemsOp,
	CrateSummary,
	ErrorCode,
	HostState,
	KeyChange,
	LoginPerson,
	LyricLine,
	Media,
	MeView,
	MyHostInvite,
	Now,
	PersonRef,
	Phase,
	PhaseState,
	PhoneCheers,
	Playlist,
	PlaylistItem,
	PlaylistItemOp,
	PlaylistSummary,
	RoomControl,
	RoomHistory,
	RoomSettings,
	RoomSettingsPatch,
	Screen,
	SearchLibraryResult,
	SeeAllShelfId,
	Shelf,
	ShelfId,
	ShelfPage,
	Slot,
	Song,
	SongDetail,
	TvBehind,
	TvLyricsSettings,
	TvOnScreenSettings,
	Turn
} from '$lib/contract';
export {
	DEFAULT_SHAME_PHRASES,
	HISTORY_MIN,
	NAME_MAX,
	PASSWORD_MAX,
	PASSWORD_MIN,
	USERNAME_MAX,
	heldEntryId,
	roundMarkersOf,
	signColourOf
} from '$lib/contract';
export { MAX_ADD_MANY } from '$lib/contract/crates';
export { songOf } from '$lib/contract/song-of';
export type { EndedView } from '$lib/contract/night';
export type { MeNights, MeSongs, MeStats, NightSummary, SongPrefs } from '$lib/contract/nights';
export { SCREEN_NAME_MAX, type ScreenInvite, type ScreenShows } from '$lib/contract/screens';
export { GRANTABLE_CONTROLS, type GrantableControl } from '$lib/contract/roles';
