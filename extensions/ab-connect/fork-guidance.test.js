import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { FORK_GUIDE_URL } from './fork-policy.js';

const root = new URL('./', import.meta.url);
const text = (path) => readFileSync(new URL(path, root), 'utf8');
const forbidden = /install\.(?:sh|ps1)\b|npx\s+(?:skills|chrome-use)\b|chrome-use\s+upgrade\b|chromewebstore\.google\.com\/detail\/chrome-use|github\.com\/leeguooooo\/chrome-use\/releases/i;

test('extension sources and all localized messages omit upstream installer guidance', () => {
  for (const file of readdirSync(root)) {
    if (/\.(?:js|html)$/.test(file) && !file.endsWith('.test.js')) {
      assert.doesNotMatch(text(file), forbidden, file);
    }
  }
  for (const lang of readdirSync(new URL('_locales/', root))) {
    const messages = JSON.parse(text(`_locales/${lang}/messages.json`));
    for (const [key, value] of Object.entries(messages)) {
      assert.doesNotMatch(value.message, forbidden, `${lang}:${key}`);
    }
    for (const key of ['inspect_delivery_upgrade_required', 'inspect_error_cli_too_old', 'panel_teach_host_failed']) {
      // Locales can fall back to the default catalog for missing translations.
      if (messages[key]) assert.ok(messages[key].message.includes(FORK_GUIDE_URL), `${lang}:${key}`);
    }
  }
});

test('the exported fork excludes panel documents and the entry points cannot open them', () => {
  const home = mkdtempSync(join(tmpdir(), 'cu-export-test-'));
  try {
    const exporter = fileURLToPath(new URL('../../scripts/fork/export-extension.mjs', root));
    const exported = execFileSync(process.execPath, [exporter], {
      env: { ...process.env, HOME: home }, encoding: 'utf8',
    }).trim();
    const manifest = JSON.parse(readFileSync(join(exported, 'manifest.json'), 'utf8'));
    assert.equal(manifest.side_panel, undefined);
    assert.equal(manifest.web_accessible_resources, undefined);
    assert.equal(manifest.commands, undefined);
    for (const file of ['sidepanel.html', 'inspect-frame.html']) {
      assert.equal(existsSync(join(exported, file)), false, file);
    }
    for (const entry of [manifest.background.service_worker, 'popup.js', 'options.js',
      manifest.action.default_popup, manifest.options_ui.page]) {
      assert.doesNotMatch(text(entry), /(?:sidepanel|inspect-frame)\.(?:html|js)|chrome\.sidePanel/, entry);
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
