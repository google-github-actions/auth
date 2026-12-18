// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import { test } from 'node:test';
import assert from 'node:assert';

import { Logger } from '../../src/logger';
import { IAMCredentialsClient } from '../../src/client/iamcredentials';
import { WorkloadIdentityFederationClient } from '../../src/client/workload_identity_federation';

const oidcToken = 'fake-oidc-token';
const federatedToken = 'fake-federated-token';
const authToken = 'fake-auth-token';
const signedJWT = 'fake-signed-jwt';

/**
 * RecordingLogger captures every log message instead of emitting it.
 */
class RecordingLogger extends Logger {
  readonly messages: string[] = [];

  withNamespace(): Logger {
    return this;
  }

  protected logMessage(...args: any[]) {
    super.logMessage((message: string) => this.messages.push(message), ...args.slice(1));
  }
}

function assertNotLogged(logger: RecordingLogger, ...credentials: string[]) {
  assert.ok(logger.messages.length > 0, 'expected at least one log message');
  for (const credential of credentials) {
    assert.ok(
      !logger.messages.some((message) => message.includes(credential)),
      `"${credential}" was written to the log`,
    );
  }
}

test('logs do not contain credentials', async (suite) => {
  await suite.test('WorkloadIdentityFederationClient', async () => {
    const logger = new RecordingLogger();
    const client = new WorkloadIdentityFederationClient({
      logger: logger,
      universe: 'googleapis.com',
      githubOIDCToken: oidcToken,
      githubOIDCTokenRequestURL: 'https://example.com/',
      githubOIDCTokenRequestToken: 'request-token',
      githubOIDCTokenAudience: 'my-aud',
      workloadIdentityProviderName: 'my-provider',
      serviceAccount: 'my-service@my-project.iam.gserviceaccount.com',
    });
    (client as any)._httpClient = {
      postJson: async (pth: string) =>
        pth.endsWith(':signJwt')
          ? { statusCode: 200, result: { signedJwt: signedJWT } }
          : { statusCode: 200, result: { access_token: federatedToken } },
    };

    assert.strictEqual(await client.signJWT({ sub: 'user@example.com' }), signedJWT);
    assertNotLogged(logger, oidcToken, federatedToken, signedJWT);
  });

  await suite.test('IAMCredentialsClient', async () => {
    const logger = new RecordingLogger();
    const client = new IAMCredentialsClient({
      logger: logger,
      universe: 'googleapis.com',
      authToken: authToken,
    });
    (client as any)._httpClient = {
      postJson: async () => ({ statusCode: 200, result: { accessToken: 'x', token: 'x' } }),
      post: async () => ({
        message: { statusCode: 200 },
        readBody: async () => JSON.stringify({ access_token: 'x' }),
      }),
    };

    const serviceAccount = 'my-service@my-project.iam.gserviceaccount.com';
    await client.generateAccessToken({ serviceAccount });
    await client.generateIDToken({ serviceAccount, audience: 'https://example.com' });
    await client.generateDomainWideDelegationAccessToken(signedJWT);
    assertNotLogged(logger, authToken, signedJWT);
  });
});
