import assert from 'node:assert/strict';
import test from 'node:test';
import { authFieldErrors } from '../src/lib/account-profile.ts';
import { resendSeconds } from '../src/lib/registration-cooldown.ts';

test('resend follows the recipient deadline after switching email or resuming a tab', () => {
    const deadlines = new Map([['a@example.com', 61000]]);
    assert.equal(resendSeconds(deadlines, ' A@example.com ', 1000), 60);
    assert.equal(resendSeconds(deadlines, 'b@example.com', 1000), 0);
    assert.equal(resendSeconds(deadlines, 'a@example.com', 60999), 1);
    assert.equal(resendSeconds(deadlines, 'a@example.com', 62000), 0);
});

test('registration accepts Chinese names and checks each field before submission', () => {
    const fields = { email: 'me+notes@example.com', displayName: '小水獭', password: 'abcdefgh', confirmation: 'abcdefgh', otp: '012345' };
    assert.deepEqual(authFieldErrors(fields, true), {});
    for (const email of ['me@example..com', 'me@-example.com', 'me@a.com.', 'me@guests.lutra.invalid']) {
        assert.ok(authFieldErrors({ ...fields, email }, false).email);
    }
    const invalid = authFieldErrors({ ...fields, email: 'me@example', displayName: '  ', password: 'short', otp: '01234x' }, true);
    assert.deepEqual(Object.keys(invalid).sort(), ['confirmation', 'displayName', 'email', 'otp', 'password']);
    assert.deepEqual(authFieldErrors({ ...fields, displayName: '', confirmation: '', otp: '' }, false), {});
});
