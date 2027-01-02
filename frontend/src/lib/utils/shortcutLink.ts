/**
 * The iCloud share link of the "Add to Perspectize" iPhone Shortcut. `null` until the owner
 * builds the Shortcut (see docs/add-from-ios.md) and pastes its link here; while null, the
 * Settings help stays hidden.
 */
export const IOS_SHORTCUT_URL: string | null = null;

type DeviceHints = Pick<Navigator, 'userAgent' | 'maxTouchPoints'>;

/**
 * True on iPhone, iPod and iPad. iPadOS Safari reports a Mac user agent by default, so a
 * "Macintosh" agent with a touch screen counts as an iPad; a MacBook has no touch points.
 */
export function isIosDevice(nav: DeviceHints | null | undefined = globalThis.navigator): boolean {
	if (!nav) return false;
	if (/iPhone|iPad|iPod/.test(nav.userAgent)) return true;
	return /Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1;
}
