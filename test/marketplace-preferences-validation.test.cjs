const test = require('node:test');
const assert = require('node:assert/strict');
const { validate } = require('class-validator');
const { UpdatePreferencesDto } = require('../dist/auth/dto/update-preferences.dto');

const supportedLanguages = ['en', 'fr', 'es', 'pt', 'de', 'ar', 'zh', 'hi', 'sw', 'ha', 'yo', 'ig'];
const supportedCurrencies = ['NGN', 'USD', 'GBP', 'EUR', 'GHS', 'KES', 'ZAR', 'CAD'];

test('account preferences accept every language offered by the marketplace', async () => {
  for (const language of supportedLanguages) {
    const dto = Object.assign(new UpdatePreferencesDto(), { language });
    const errors = await validate(dto);
    assert.equal(errors.length, 0, 'Expected language ' + language + ' to be accepted');
  }
});

test('account preferences reject unsupported languages', async () => {
  const dto = Object.assign(new UpdatePreferencesDto(), { language: 'xx' });
  const errors = await validate(dto);
  assert.ok(errors.some(error => error.property === 'language'));
});

test('account preferences continue accepting supported display currencies', async () => {
  for (const currency of supportedCurrencies) {
    const dto = Object.assign(new UpdatePreferencesDto(), { currency });
    const errors = await validate(dto);
    assert.equal(errors.length, 0, 'Expected currency ' + currency + ' to be accepted');
  }
});
