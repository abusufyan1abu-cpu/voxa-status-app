import assert from 'node:assert/strict';
import test from 'node:test';
import { checkRegisteredPush } from '../src/services/pushDiagnostics.js';
import { safePushFailureCode } from '../src/services/pushService.js';

test('push diagnosis separates registration, credentials and provider rejection without disclosing tokens', async t => {
  const makeDb = (registered: number, tokens: string[]) => ({ query: async (sql: string) => {
    assert.match(sql, /^SELECT /);
    return { rows: sql.includes('COUNT(') ? [{ devices: registered }] : tokens.map(fcm_token => ({ fcm_token })) };
  } });
  await t.test('unconfigured Firebase avoids database and provider access', async () => {
    const result = await checkRegisteredPush({ query: async () => { throw new Error('must not query'); } }, false,
      async () => { throw new Error('must not validate'); });
    assert.equal(result.result, 'not_configured');
  });
  await t.test('no registered active device does not pretend that notifications are ready', async () => {
    const result = await checkRegisteredPush(makeDb(0, []), true, async () => { throw new Error('must not validate'); });
    assert.equal(result.result, 'no_active_device_registration');
    assert.equal(result.registeredDevices, 0);
  });
  await t.test('tokens without active sessions remain distinct from usable registration', async () => {
    const result = await checkRegisteredPush(makeDb(2, []), true, async () => { throw new Error('must not validate'); });
    assert.equal(result.registeredDevices, 2);
    assert.equal(result.result, 'no_active_device_registration');
  });
  await t.test('accepted validation returns counts without token values', async () => {
    const token = 'private-diagnostic-test-token';
    const result = await checkRegisteredPush(makeDb(1, [token]), true, async tokens => {
      assert.deepEqual(tokens, [token]); return { successCount: 1, responses: [{ success: true }] };
    });
    assert.equal(result.result, 'validation_accepted');
    assert.equal(result.validationOnly, true);
    assert.ok(!JSON.stringify(result).includes(token));
  });
  await t.test('rejections and exceptions expose only bounded provider failure codes', async () => {
    const failure = { code: 'messaging/mismatched-credential', message: 'private token user@example.test' };
    const result = await checkRegisteredPush(makeDb(1, ['private-token']), true,
      async () => ({ successCount: 0, responses: [{ success: false, error: failure }] }));
    assert.equal(result.result, 'validation_rejected');
    assert.deepEqual(result.failureCodes, ['messaging/mismatched-credential']);
    assert.ok(!JSON.stringify(result).includes('private'));
    const exception = await checkRegisteredPush(makeDb(1, ['private-token']), true,
      async () => { throw { message: 'SERVICE_DISABLED private token user@example.test' }; });
    assert.equal(exception.result, 'validation_error');
    assert.deepEqual(exception.failureCodes, ['fcm_api_disabled']);
    assert.ok(!JSON.stringify(exception).includes('user@example.test'));
  });
  await t.test('unexpected provider error content is never treated as a safe code', () => {
    assert.equal(safePushFailureCode({ code: 'private-user@example.test', message: 'secret' }), 'push_provider_error');
    assert.equal(safePushFailureCode({ message: 'PERMISSION_DENIED for private account' }), 'fcm_permission_denied');
    assert.equal(safePushFailureCode({ message: 'SENDER_ID_MISMATCH secret' }), 'fcm_project_mismatch');
  });
});
