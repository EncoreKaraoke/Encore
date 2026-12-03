import { defineConfig } from 'drizzle-kit';

// `bun run db:generate` rebuilds ./drizzle as one baseline from the schema; `bun run db:reset` remakes the dev database.
// There are no migrations to author (docs/SERVER.md#schema-and-migrations); the baseline is applied at boot.
export default defineConfig({
	dialect: 'sqlite',
	schema: './src/lib/server/db/schema.ts',
	out: './drizzle',
	dbCredentials: { url: process.env.DATA_DIR ? `${process.env.DATA_DIR}/encore.sqlite` : './data/encore.sqlite' }
});
