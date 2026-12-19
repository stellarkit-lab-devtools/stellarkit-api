'use strict';

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const TEMPLATE_DIR = path.join(__dirname, '..', '.github', 'ISSUE_TEMPLATE');

function loadYaml(fileName) {
  const filePath = path.join(TEMPLATE_DIR, fileName);
  const raw = fs.readFileSync(filePath, 'utf8');
  return yaml.load(raw);
}

function findField(form, id) {
  return (form.body || []).find((item) => item && item.id === id);
}

describe('.github/ISSUE_TEMPLATE', () => {
  test('contains the expected template files', () => {
    const files = fs.readdirSync(TEMPLATE_DIR);
    expect(files).toEqual(
      expect.arrayContaining(['feature.yml', 'bug.yml', 'docs.yml', 'config.yml'])
    );
  });

  describe('config.yml', () => {
    let config;

    beforeAll(() => {
      config = loadYaml('config.yml');
    });

    test('is a valid YAML object', () => {
      expect(config).toBeInstanceOf(Object);
    });

    test('leaves blank issues enabled', () => {
      expect(config.blank_issues_enabled).toBe(true);
    });
  });

  describe('feature.yml', () => {
    let form;

    beforeAll(() => {
      form = loadYaml('feature.yml');
    });

    test('has the required top-level keys', () => {
      expect(form).toBeInstanceOf(Object);
      expect(typeof form.name).toBe('string');
      expect(form.name.length).toBeGreaterThan(0);
      expect(typeof form.description).toBe('string');
      expect(form.description.length).toBeGreaterThan(0);
      expect(Array.isArray(form.body)).toBe(true);
      expect(form.body.length).toBeGreaterThan(0);
    });

    test('applies the feature label automatically', () => {
      const labels = Array.isArray(form.labels) ? form.labels : [form.labels];
      expect(labels).toContain('feature');
    });

    test('has a required Description field', () => {
      const field = findField(form, 'description');
      expect(field).toBeDefined();
      expect(field.type).toBe('textarea');
      expect(field.validations).toBeDefined();
      expect(field.validations.required).toBe(true);
    });

    test('has a required Acceptance Criteria field', () => {
      const field = findField(form, 'acceptance-criteria');
      expect(field).toBeDefined();
      expect(field.type).toBe('textarea');
      expect(field.validations).toBeDefined();
      expect(field.validations.required).toBe(true);
    });

    test('has a Complexity dropdown with trivial, medium and high options', () => {
      const field = findField(form, 'complexity');
      expect(field).toBeDefined();
      expect(field.type).toBe('dropdown');
      const options = (field.attributes && field.attributes.options) || [];
      expect(options).toEqual(expect.arrayContaining(['trivial', 'medium', 'high']));
    });

    test('has an Affected area dropdown with the expected options', () => {
      const field = findField(form, 'affected-area');
      expect(field).toBeDefined();
      expect(field.type).toBe('dropdown');
      const options = (field.attributes && field.attributes.options) || [];
      expect(options).toEqual(
        expect.arrayContaining(['routes', 'middleware', 'SDK', 'docs', 'config'])
      );
    });

    test('has an optional Out of scope field', () => {
      const field = findField(form, 'out-of-scope');
      expect(field).toBeDefined();
      expect(field.type).toBe('textarea');
      const required = field.validations && field.validations.required;
      expect(required).not.toBe(true);
    });
  });

  describe('bug.yml', () => {
    let form;

    beforeAll(() => {
      form = loadYaml('bug.yml');
    });

    test('has the required top-level keys', () => {
      expect(form).toBeInstanceOf(Object);
      expect(typeof form.name).toBe('string');
      expect(form.name.length).toBeGreaterThan(0);
      expect(typeof form.description).toBe('string');
      expect(form.description.length).toBeGreaterThan(0);
      expect(Array.isArray(form.body)).toBe(true);
      expect(form.body.length).toBeGreaterThan(0);
    });

    test('applies the bug label automatically', () => {
      const labels = Array.isArray(form.labels) ? form.labels : [form.labels];
      expect(labels).toContain('bug');
    });

    test('asks for expected behaviour', () => {
      const field = findField(form, 'expected-behaviour');
      expect(field).toBeDefined();
      expect(field.type).toBe('textarea');
    });

    test('asks for actual behaviour', () => {
      const field = findField(form, 'actual-behaviour');
      expect(field).toBeDefined();
      expect(field.type).toBe('textarea');
    });

    test('asks for a reproduction', () => {
      const field = findField(form, 'reproduction');
      expect(field).toBeDefined();
      expect(field.type).toBe('textarea');
    });

    test('asks for network information', () => {
      const field = findField(form, 'network');
      expect(field).toBeDefined();
    });

    test('asks for the Node version', () => {
      const field = findField(form, 'node-version');
      expect(field).toBeDefined();
    });

    test('asks for logs', () => {
      const field = findField(form, 'logs');
      expect(field).toBeDefined();
      expect(field.type).toBe('textarea');
    });

    test('reminds users never to paste secrets', () => {
      const serialized = JSON.stringify(form).toLowerCase();
      expect(serialized).toContain('secret');
    });
  });

  describe('docs.yml', () => {
    let form;

    beforeAll(() => {
      form = loadYaml('docs.yml');
    });

    test('has the required top-level keys', () => {
      expect(form).toBeInstanceOf(Object);
      expect(typeof form.name).toBe('string');
      expect(form.name.length).toBeGreaterThan(0);
      expect(typeof form.description).toBe('string');
      expect(form.description.length).toBeGreaterThan(0);
      expect(Array.isArray(form.body)).toBe(true);
      expect(form.body.length).toBeGreaterThan(0);
    });

    test('applies the docs label automatically', () => {
      const labels = Array.isArray(form.labels) ? form.labels : [form.labels];
      expect(labels).toContain('docs');
    });
  });

  describe('all forms', () => {
    const formFiles = ['feature.yml', 'bug.yml', 'docs.yml'];

    test.each(formFiles)('%s parses as a valid issue form', (fileName) => {
      const form = loadYaml(fileName);
      expect(form).toBeInstanceOf(Object);
      expect(typeof form.name).toBe('string');
      expect(typeof form.description).toBe('string');
      expect(Array.isArray(form.body)).toBe(true);
      expect(form.body.length).toBeGreaterThan(0);

      for (const item of form.body) {
        expect(item).toBeInstanceOf(Object);
        expect(typeof item.type).toBe('string');
        expect(typeof item.attributes).toBe('object');
      }
    });
  });
});