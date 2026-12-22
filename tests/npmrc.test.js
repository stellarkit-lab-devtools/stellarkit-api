const fs = require('fs');
const path = require('path');

const npmrcPath = path.join(__dirname, '..', '.npmrc');

function parseNpmrc(content) {
  const result = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    const value = line.slice(eqIndex + 1).trim();
    result[key] = value;
  }
  return result;
}

describe('.npmrc hardening', () => {
  let settings;

  beforeAll(() => {
    const content = fs.readFileSync(npmrcPath, 'utf8');
    settings = parseNpmrc(content);
  });

  test('ignore-scripts is enabled', () => {
    expect(settings['ignore-scripts']).toBe('true');
  });

  test('engine-strict is enabled', () => {
    expect(settings['engine-strict']).toBe('true');
  });

  test('save-exact is enabled', () => {
    expect(settings['save-exact']).toBe('true');
  });
});