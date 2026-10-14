import assert from 'node:assert/strict';
import { makeToken } from '../src/lib/auth.js';
import { isAuthorizedMediaRequest, matchesBearerToken } from '../src/lib/serviceToken.js';

const serviceToken = 'test-only-media-service-secret';
process.env.AIGEN_MEDIA_SERVICE_TOKEN = serviceToken;
process.env.AUTH_PASSWORD = 'test-only-session-secret';

const request = ({ authorization = null, cookie = null } = {}) => ({
  headers: new Headers(authorization ? { authorization } : {}),
  cookies: {
    get(name) {
      return name === 'aigen_session' && cookie ? { value: cookie } : undefined;
    }
  }
});

assert.equal(matchesBearerToken(`Bearer ${serviceToken}`, serviceToken), true);
assert.equal(matchesBearerToken(`Bearer ${serviceToken}x`, serviceToken), false);
assert.equal(matchesBearerToken(`Basic ${serviceToken}`, serviceToken), false);
assert.equal(matchesBearerToken(`Bearer ${serviceToken}`, ''), false);

assert.equal(await isAuthorizedMediaRequest(request({
  authorization: `Bearer ${serviceToken}`
})), true);
assert.equal(await isAuthorizedMediaRequest(request({
  authorization: 'Bearer wrong-token'
})), false);

const session = makeToken(Date.now() + 60_000, process.env.AUTH_PASSWORD);
assert.equal(await isAuthorizedMediaRequest(request({ cookie: session })), true);
const expired = makeToken(Date.now() - 1, process.env.AUTH_PASSWORD);
assert.equal(await isAuthorizedMediaRequest(request({ cookie: expired })), false);
assert.equal(await isAuthorizedMediaRequest(request()), false);

console.log('PASS media service bearer auth and existing session-cookie auth fail closed.');
