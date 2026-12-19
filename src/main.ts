import '@fontsource-variable/inter';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/cyrillic-400.css';

import './desktop/style.css';

import { install } from './boot/updates.ts';
import { startPrograms } from './runtime/packages.ts';
import { start } from './kernel.ts';
import { prepareHome } from './filesystem/disk.ts';
import { boot } from './linux/linux.ts';
import { on } from 'std:events';
import { notify } from 'app:panel';
import { restorePaper } from 'app:settings';

export type Report = (message: string, percent?: number) => void;
type Recover = (message: string) => Promise<void>;
export async function initialize(report: Report, recover: Recover) {
  report('Подготовка рабочего стола…');
  if ((await install(report)) === 'reload') return 'reload';

  await Promise.all([startRuntime(report, recover), restorePaper()]);
  await prepareHome().catch((error) => notify('Домашняя папка · ' + error.message));
  await startPrograms();
  start();
}

async function startRuntime(report: Report, recover: Recover) {
  const controller = new AbortController();
  on(
    'linux',
    ({ state, message, percent }) => report(message, state === 'ready' ? 100 : percent),
    controller.signal,
  );
  try {
    await boot();
  } catch (error) {
    if (error instanceof Error && error.name === 'NoModificationAllowedError') notify(error.message);
    else await recover(error instanceof Error ? error.message : String(error));
  } finally {
    controller.abort();
  }
}
