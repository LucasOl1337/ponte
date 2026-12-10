// Loads the modular public/app/*.js scripts in the exact bundle order
// served by server.mjs for /app.js, so VM tests execute the same files as the browser.
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { APP_BUNDLE_MODULES } from '../../server.mjs';

const publicDir = new URL('../../public/', import.meta.url);

export const APP_MODULE_PATHS = [...APP_BUNDLE_MODULES];

const moduleEntries = await Promise.all(
  APP_MODULE_PATHS.map(async urlPath => ({
    urlPath,
    source: await readFile(new URL(urlPath.slice(1), publicDir), 'utf8'),
  })),
);

export const APP_MODULE_SOURCES = moduleEntries.map(entry => entry.source);

export function runAppModules(context) {
  for (const { urlPath, source } of moduleEntries) {
    vm.runInContext(source, context, { filename: `public${urlPath}` });
  }
}

export function runAppWithModules(context, appSource) {
  runAppModules(context);
  vm.runInContext(appSource, context, { filename: 'public/app.js' });
}
