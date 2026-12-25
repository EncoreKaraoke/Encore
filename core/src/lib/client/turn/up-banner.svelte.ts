// The You're up banner's one state for the phone shell (ENC-NGSH-003): which turn it shows, if any.
import { createUpBanner } from './up-banner';

export const upBanner = $state<{ turnId: string | null }>({ turnId: null });

const banner = createUpBanner((turnId) => (upBanner.turnId = turnId), {
	after: (ms, run) => setTimeout(run, ms),
	cancel: (id) => clearTimeout(id as ReturnType<typeof setTimeout>)
});

export const showUpBanner = banner.show;
export const hideUpBanner = banner.hide;
