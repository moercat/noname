/** Optional platform content preparation after saved configuration has been loaded. */
declare global {
	interface Window {
		nonamePlatformContent?: {
			configure(config: Record<string, any>): void | Promise<void>;
		};
	}
}

export {};
