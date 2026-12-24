import { existsSync } from 'node:fs';
import { chromium, type Browser, type BrowserContextOptions, type Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';

/** Serves the sources and opens pages with the element in Chromium. */
export async function launch() {
  const executablePath = process.env.CHROMIUM_PATH ?? '/opt/pw-browsers/chromium';
  const [server, browser]: [ViteDevServer, Browser] = await Promise.all([
    createServer({ configFile: false, logLevel: 'error', server: { port: 0 } }).then((created) => created.listen()),
    // Without a known path, use the Chrome that is installed, as on the runners of GitHub Actions.
    chromium.launch(existsSync(executablePath) ? { executablePath } : { channel: 'chrome' }),
  ]);
  const errors: string[] = [];
  const url = `${server.resolvedUrls!.local[0]}tests/browser/fixture.html`;

  return {
    /** Opens a page with the given body. "Now" is Wednesday, May 15, 2024, 12:00 in Berlin. */
    async open(body: string, options: BrowserContextOptions = {}): Promise<Page> {
      const context = await browser.newContext({ timezoneId: 'Europe/Berlin', ...options });
      const page = await context.newPage();
      page.on('pageerror', (error) => errors.push(error.message));
      await page.clock.setFixedTime(new Date('2024-05-15T10:00:00Z'));
      await page.goto(url);
      await page.evaluate((html) => {
        const log: string[] = [];
        Object.assign(window, { log });
        for (const type of ['input', 'change', 'submit']) {
          document.addEventListener(type, (event) => {
            if (type === 'submit') event.preventDefault();
            const { id, value } = event.target as HTMLInputElement;
            log.push(type === 'submit' ? `submit ${(event as SubmitEvent).submitter?.id}` : `${type} ${id} ${value}`);
          });
        }
        document.body.innerHTML = html;
      }, body);
      return page;
    },
    /** Uncaught errors of all pages since the last call. */
    takeErrors: () => errors.splice(0),
    async close() {
      await Promise.all([browser.close(), server.close()]);
    },
  };
}

/** The events since the last call. */
export function takeLog(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { log: string[] }).log.splice(0));
}
