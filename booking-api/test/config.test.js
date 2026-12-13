'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig, ConfigError, parseTrustProxy } = require('../src/config');
const { TEST_ENV } = require('./helpers');

const PROD = {
    ...TEST_ENV,
    NODE_ENV: 'production',
    API_BASE_URL: 'https://api.example.test',
    TRUST_PROXY: '1',
};

function problemsFor(env) {
    try {
        loadConfig(env);
        return [];
    } catch (err) {
        assert.ok(err instanceof ConfigError);
        return err.problems;
    }
}

test('valid production configuration loads', () => {
    const config = loadConfig(PROD);
    assert.deepEqual(config.allowedOrigins, ['https://platzdk.github.io']);
    assert.equal(config.trustProxy, 1);
    assert.equal(config.apiOrigin, 'https://api.example.test');
});

test('DATABASE_URL is required – no JSON/in-memory fallback', () => {
    assert.ok(problemsFor({ ...PROD, DATABASE_URL: '' }).some((p) => p.includes('DATABASE_URL')));
    assert.ok(problemsFor({ ...TEST_ENV, DATABASE_URL: '' }).some((p) => p.includes('DATABASE_URL')));
});

test('CORS is fail-closed: empty or invalid origin lists are rejected', () => {
    assert.ok(problemsFor({ ...PROD, ALLOWED_ORIGINS: '' }).some((p) => p.includes('ALLOWED_ORIGINS')));
    assert.ok(problemsFor({ ...PROD, ALLOWED_ORIGINS: ' , ' }).some((p) => p.includes('ALLOWED_ORIGINS')));
    assert.ok(problemsFor({ ...PROD, ALLOWED_ORIGINS: 'https://platzdk.github.io/Florel' }).some((p) => p.includes('ugyldig origin')));
    assert.ok(problemsFor({ ...PROD, ALLOWED_ORIGINS: 'platzdk.github.io' }).some((p) => p.includes('ugyldig origin')));
    assert.ok(problemsFor({ ...PROD, ALLOWED_ORIGINS: 'http://platzdk.github.io' }).some((p) => p.includes('https')));
    // Development may also not start without origins
    assert.ok(problemsFor({ ...TEST_ENV, ALLOWED_ORIGINS: '' }).some((p) => p.includes('ALLOWED_ORIGINS')));
    // Trailing slash on an origin is tolerated
    assert.deepEqual(loadConfig({ ...PROD, ALLOWED_ORIGINS: 'https://platzdk.github.io/' }).allowedOrigins, ['https://platzdk.github.io']);
});

test('TRUST_PROXY must be explicit in production and never "true"', () => {
    assert.ok(problemsFor({ ...PROD, TRUST_PROXY: '' }).some((p) => p.includes('TRUST_PROXY')));
    assert.ok(problemsFor({ ...PROD, TRUST_PROXY: 'true' }).some((p) => p.includes('TRUST_PROXY')));
    assert.ok(problemsFor({ ...PROD, TRUST_PROXY: 'yes' }).some((p) => p.includes('TRUST_PROXY')));
    assert.equal(parseTrustProxy('false').value, false);
    assert.equal(parseTrustProxy('2').value, 2);
    assert.deepEqual(parseTrustProxy('10.0.0.0/8, 127.0.0.1').value, ['10.0.0.0/8', '127.0.0.1']);
    assert.equal(loadConfig({ ...TEST_ENV, TRUST_PROXY: '' }).trustProxy, false);
});

test('production requires https URLs and a CSRF secret', () => {
    assert.ok(problemsFor({ ...PROD, API_BASE_URL: 'http://api.example.test' }).some((p) => p.includes('API_BASE_URL')));
    assert.ok(problemsFor({ ...PROD, CSRF_SECRET: '' }).some((p) => p.includes('CSRF_SECRET')));
    assert.ok(problemsFor({ ...PROD, CSRF_SECRET: 'short' }).some((p) => p.includes('CSRF_SECRET')));
});

test('SMTP settings are required for the API and worker', () => {
    const problems = problemsFor({ ...PROD, SMTP_HOST: '', ADMIN_EMAIL: '' });
    assert.ok(problems.some((p) => p.includes('SMTP_HOST')));
    assert.ok(problems.some((p) => p.includes('ADMIN_EMAIL')));
    assert.doesNotThrow(() => loadConfig({ ...PROD, SMTP_HOST: '' }, { requireMail: false }));
});
