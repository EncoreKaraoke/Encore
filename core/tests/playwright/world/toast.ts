import type { Locator, Page } from '@playwright/test';
import { splitDots } from '$lib/copy/sep';

/** The toast saying `text`. A toast's line is a DotLine (DL-BLD-78, #4111): each dot is a `::before` with empty alt
 *  text, so the toast's text is its items run together, and `getByText` on the dotted copy finds nothing. */
export const toastSaying = (page: Page, text: string): Locator =>
	page.locator('[data-sonner-toast]').filter({ hasText: splitDots(text).join('') });
