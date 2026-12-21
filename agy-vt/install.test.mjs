import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BIN_NAME,
  installBinary,
  parseArgs,
  statusBinary,
  uninstallBinary,
} from './install.mjs';

test('parseArgs parses actions and paths cleanly', () => {
  const def = parseArgs([]);
  assert.equal(def.action, 'install');
  assert.equal(def.noBuild, false);

  const custom = parseArgs(['--status', '--dest-dir', 'C:/tmp/bin', '--bin=C:/tmp/agy-vt.exe', '--no-build']);
  assert.equal(custom.action, 'status');
  assert.equal(custom.noBuild, true);
  assert.match(custom.destDir, /bin$/);
  assert.match(custom.binPath, /agy-vt\.exe$/);

  assert.throws(() => parseArgs(['--unknown-flag']), /Unknown option/);
});

test('installBinary, statusBinary, and uninstallBinary perform clean atomic install and replacement', () => {
  const work = mkdtempSync(join(tmpdir(), 'agy-vt-install-'));
  try {
    const src1 = join(work, 'src1.exe');
    const src2 = join(work, 'src2.exe');
    const destDir = join(work, 'bin');
    writeFileSync(src1, 'v1-binary-payload');
    writeFileSync(src2, 'v2-updated-binary-payload');

    assert.equal(statusBinary({ destDir }).installed, false);

    const r1 = installBinary({ srcBin: src1, destDir });
    assert.equal(r1.dest, join(destDir, BIN_NAME));
    assert.equal(readFileSync(r1.dest, 'utf8'), 'v1-binary-payload');
    assert.equal(statusBinary({ destDir }).installed, true);

    // Replace existing binary cleanly
    const r2 = installBinary({ srcBin: src2, destDir });
    assert.equal(readFileSync(r2.dest, 'utf8'), 'v2-updated-binary-payload');

    // Uninstall cleanly
    const u1 = uninstallBinary({ destDir });
    assert.equal(u1.removed, true);
    assert.equal(existsSync(r2.dest), false);
    assert.equal(uninstallBinary({ destDir }).removed, false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test('installBinary rejects missing source binary', () => {
  const work = mkdtempSync(join(tmpdir(), 'agy-vt-missing-'));
  try {
    assert.throws(
      () => installBinary({ srcBin: join(work, 'missing.exe'), destDir: join(work, 'bin') }),
      /Source binary not found/,
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test('uninstallBinary and installBinary do not delete an in-flight staged .new.* file', () => {
  const work = mkdtempSync(join(tmpdir(), 'agy-vt-race-'));
  try {
    const destDir = join(work, 'bin');
    const src = join(work, 'src.exe');
    writeFileSync(src, 'payload');
    installBinary({ srcBin: src, destDir });

    const inFlightStage = join(destDir, 'agy-vt.exe.new.concurrent-test');
    writeFileSync(inFlightStage, 'in-flight');

    uninstallBinary({ destDir });
    assert.equal(existsSync(inFlightStage), true, 'uninstall must not delete a concurrent .new.* file');

    installBinary({ srcBin: src, destDir });
    assert.equal(existsSync(inFlightStage), true, 'install must not sweep a fresh concurrent .new.* file');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
