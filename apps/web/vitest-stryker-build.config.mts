import { defineConfig } from 'vitest/config';

// `ng test` only compiles the specs for StrykerJS, whose own first run is the one that runs them.
export default defineConfig({ test: { exclude: ['**'], passWithNoTests: true } });
