export interface Token {
	path: string[];
	type: string | undefined;
	value: unknown;
	description: string | undefined;
	ext: Record<string, unknown> | undefined;
}

export declare const LOCAL_SCOPE: string;
export declare const JSON_PATH: string;
export declare const CSS_PATH: string;
export declare const THEME_PATH: string;
export declare const TS_PATH: string;
export declare const APP_CSS_PATH: string;
export declare const OLD_TOKENS_PATH: string;
export declare const TAILWIND_THEME_PATH: string;
export declare function collect(tree: unknown): Map<string, Token>;
export declare function cssName(path: string[]): string;
export declare function build(): string;
export declare function themeNames(css: string): Set<string>;
export declare function reservedNames(): Set<string>;
export declare function themeEntries(tokens: Map<string, Token>, reserved: Set<string>): Map<string, Token>;
export declare function buildTheme(tokens: Map<string, Token>, reserved?: Set<string>): string;
export declare function buildTs(tokens: Map<string, Token>): string;
export declare function outputs(): [string, string][];
