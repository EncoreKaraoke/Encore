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
export declare const RESET_NAMESPACES: string[];
export declare const SHADCN_THEME: string[];
export declare function collect(tree: unknown): Map<string, Token>;
export declare function cssName(path: string[]): string;
export declare function build(): string;
export declare function themeNames(css: string): Set<string>;
export declare function themeEntries(tokens: Map<string, Token>): Map<string, Token>;
export declare function buildTheme(tokens: Map<string, Token>): string;
export declare function buildTs(tokens: Map<string, Token>): string;
export declare function outputs(): [string, string][];
