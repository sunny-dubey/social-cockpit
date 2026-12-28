/** Starts the virtual phone if needed, then builds, installs and opens the app. `--watch` repeats that on every change. */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, watch } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const AVD = 'social-cockpit';
const APP = 'app.socialcockpit';
const project = fileURLToPath(new URL('..', import.meta.url));
const args = new Set(process.argv.slice(2));

const sdk = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, join(homedir(), 'Library/Android/sdk'), join(homedir(), 'Android/Sdk')]
  .find((path) => path && existsSync(join(path, 'platform-tools')));
if (!sdk) fail('No Android SDK found. Install it, or set ANDROID_HOME.');
const env = { ...process.env, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk };
const adbPath = join(sdk, 'platform-tools/adb');

function fail(message) {
  console.error(message);
  process.exit(1);
}
const adb = (...rest) => spawnSync(adbPath, rest, { encoding: 'utf8', env });
const run = (command, rest) => spawnSync(command, rest, { cwd: project, stdio: 'inherit', env }).status === 0;
const devices = () => adb('devices').stdout.split('\n').slice(1).map((line) => line.split('\t')).filter(([, state]) => state?.trim() === 'device').map(([id]) => id);

/** A phone plugged in by cable wins over the virtual one, unless ANDROID_SERIAL picks another. */
async function phone() {
  const pick = () => process.env.ANDROID_SERIAL ?? devices().find((id) => !id.startsWith('emulator-')) ?? devices()[0];
  if (!pick()) {
    console.log('Starting the virtual phone…');
    // It has no window of its own unless you ask: VS Code shows the screen.
    const hidden = args.has('--window') ? [] : ['-no-window'];
    spawn(join(sdk, 'emulator/emulator'), ['-avd', AVD, '-no-boot-anim', ...hidden], { detached: true, stdio: 'ignore', env })
      .on('error', (e) => fail(`Could not start the virtual phone: ${e.message}`)).unref();
  }
  for (let i = 0; i < 120; i++) {
    const id = pick();
    if (id && adb('-s', id, 'shell', 'getprop', 'sys.boot_completed').stdout.trim() === '1') return id;
    await wait(1000);
  }
  fail(`The phone did not start within two minutes. Is there a virtual phone called "${AVD}"?`);
}

function install(id) {
  if (!run('npm', ['run', '--silent', 'android:apk', '--', '-q'])) return false;
  const put = adb('-s', id, 'install', '-r', join(project, 'android/app/build/outputs/apk/debug/app-debug.apk'));
  const said = `${put.stdout ?? ''}${put.stderr ?? ''}`.trim();
  if (said) console.log(said);
  if (put.status !== 0) {
    if (said.includes('INSTALL_FAILED_UPDATE_INCOMPATIBLE'))
      console.error(`\nThe phone has a copy of Social Cockpit signed with another key, which this build can't update.
Remove it, then run this again. That signs you out of X in the app and clears your filters:
  "${adbPath}" -s ${id} uninstall ${APP}`);
    return false;
  }
  const ok = run(adbPath, ['-s', id, 'shell', 'am', 'start', '-n', `${APP}/.MainActivity`]);
  if (ok) console.log(`Social Cockpit is open on ${id}.`);
  return ok;
}

const id = await phone();
if (args.has('--phone-only')) {
  console.log(`${id} is ready.`);
} else {
  const ok = install(id);
  if (!args.has('--watch')) process.exit(ok ? 0 : 1);
  console.log('Watching for changes. Press Ctrl+C to stop.');
  let timer;
  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      install(id);
      console.log('Watching for changes. Press Ctrl+C to stop.');
    }, 500);
  };
  // Not the assets folder, which every build writes to.
  for (const path of ['lib', 'entrypoints', 'android/web', 'android/app/src/main/java', 'android/app/src/main/res'])
    watch(join(project, path), { recursive: true }, changed);
  watch(join(project, 'android/app/src/main/AndroidManifest.xml'), changed);
}
