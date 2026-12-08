import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('plugin.json version is single source of truth synced to top CHANGELOG.md heading', () => {
  const plugin = JSON.parse(readFileSync(join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8'));
  const agyPlugin = JSON.parse(readFileSync(join(ROOT, 'agy-plugin', 'plugin.json'), 'utf8'));
  const mkt = JSON.parse(readFileSync(join(ROOT, '.claude-plugin', 'marketplace.json'), 'utf8'));
  const changelog = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8');

  assert.match(plugin.version, /^\d+\.\d+\.\d+/);
  assert.equal(agyPlugin.version, plugin.version, 'agy-plugin/plugin.json version must match .claude-plugin/plugin.json');
  assert.equal(mkt.plugins[0].version, undefined, 'marketplace.json plugins[0] must omit duplicate version');

  const topHeading = changelog.split(/\r?\n/).find((l) => /^##\s+\[?v?\d+\.\d+\.\d+/.test(l));
  assert.ok(topHeading, 'CHANGELOG.md must start with a SemVer release heading');
  const m = /^##\s+\[?v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/.exec(topHeading);
  assert.equal(m?.[1], plugin.version, 'top CHANGELOG.md heading must match plugin.json version');
});

test('GitHub workflows enforce least-privilege permissions and 40-char commit-SHA pinned Actions', () => {
  const wfDir = join(ROOT, '.github', 'workflows');
  assert.equal(existsSync(wfDir), true, '.github/workflows directory must exist');
  const files = readdirSync(wfDir).filter((f) => /\.ya?ml$/i.test(f));
  assert.ok(files.length > 0, 'at least one workflow must exist');

  for (const file of files) {
    const text = readFileSync(join(wfDir, file), 'utf8');
    const lines = text.split(/\r?\n/);
    assert.ok(
      lines.some((l) => /^permissions\s*:/.test(l)),
      `${file} must declare a top-level permissions: block`,
    );
    assert.doesNotMatch(text, /(?:^|\r?\n)[ \t]*permissions\s*:\s*(?:write-all|read-all)\b/i, `${file} must not use write-all or read-all permissions`);
    assert.match(text, /(?:^|\r?\n)[ \t]+contents\s*:\s*read\b/, `${file} must restrict top-level permissions to contents: read`);
    for (const line of lines) {
      if (/^[ \t]*#/.test(line)) continue;
      assert.doesNotMatch(line, /^[ \t]+[A-Za-z0-9_-]+\s*:\s*write\b/i, `${file} must not grant top-level write permissions`);
      const m = /^[ \t]*(?:-\s*)?uses\s*:\s*([^\s#]+)/.exec(line);
      if (!m) continue;
      const ref = m[1].replace(/^['"]|['"]$/g, '');
      if (ref.startsWith('./') || ref.startsWith('docker://')) continue;
      assert.match(ref, /@[0-9a-f]{40}$/, `${file} must pin "${ref}" to a 40-char commit SHA`);
    }
  }
});
