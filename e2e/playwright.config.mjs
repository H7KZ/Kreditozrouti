import { defineConfig, devices } from '@playwright/test'

const PORT = process.env.E2E_PORT ?? '47190'

/** Long enough to reach the end of the slowest task on a busy computer, short enough to notice a page that hangs. */
const TEST_TIMEOUT = 60_000

export default defineConfig({
	testDir: './tests',
	outputDir: './.results',
	timeout: TEST_TIMEOUT,
	// One browser at a time: the API and its database run on the same computer.
	workers: 1,
	// A test that fails sometimes is a fault to explain, not to repeat.
	retries: 0,
	forbidOnly: !!process.env.CI,
	reporter: [['list']],
	use: {
		baseURL: `http://localhost:${PORT}`,
		locale: 'cs-CZ',
		timezoneId: 'Europe/Prague',
		// A control that is not there fails with its name instead of using up the time of the whole test.
		actionTimeout: 20_000,
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure'
	},
	projects: [
		{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
		{ name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1280, height: 800 } } },
		{ name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 800 } } }
	],
	webServer: {
		command: `node e2e/stack.mjs --port ${PORT}`,
		cwd: '..',
		url: `http://localhost:${PORT}/api/ready`,
		reuseExistingServer: !process.env.CI,
		timeout: 120_000
	}
})
