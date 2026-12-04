const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const { getAccessToken, clearAccessTokenCache } = require("../api/_lib/sheets");

const { privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

const withEnvAndFetch = async (fn) => {
  const prevEmail = process.env.GOOGLE_CLIENT_EMAIL;
  const prevKey = process.env.GOOGLE_PRIVATE_KEY;
  const prevUri = process.env.GOOGLE_TOKEN_URI;
  const prevFetch = global.fetch;

  process.env.GOOGLE_CLIENT_EMAIL = "test-service@example.iam.gserviceaccount.com";
  process.env.GOOGLE_PRIVATE_KEY = privateKey;
  process.env.GOOGLE_TOKEN_URI = "https://oauth2.example.test/token";
  clearAccessTokenCache();

  try {
    await fn();
  } finally {
    clearAccessTokenCache();
    global.fetch = prevFetch;
    if (prevEmail === undefined) delete process.env.GOOGLE_CLIENT_EMAIL;
    else process.env.GOOGLE_CLIENT_EMAIL = prevEmail;
    if (prevKey === undefined) delete process.env.GOOGLE_PRIVATE_KEY;
    else process.env.GOOGLE_PRIVATE_KEY = prevKey;
    if (prevUri === undefined) delete process.env.GOOGLE_TOKEN_URI;
    else process.env.GOOGLE_TOKEN_URI = prevUri;
  }
};

test("reutiliza el access token en cache entre llamadas secuenciales", async () => {
  await withEnvAndFetch(async () => {
    let calls = 0;
    global.fetch = async () => {
      calls += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({ access_token: `tok-${calls}`, expires_in: 3600 }),
      };
    };

    const t1 = await getAccessToken();
    const t2 = await getAccessToken();

    assert.equal(t1, "tok-1");
    assert.equal(t2, "tok-1");
    assert.equal(calls, 1);
  });
});

test("deduplica llamadas concurrentes mientras el token se esta solicitando", async () => {
  await withEnvAndFetch(async () => {
    let calls = 0;
    global.fetch = async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 25));
      return {
        ok: true,
        status: 200,
        json: async () => ({ access_token: `tok-concurrent-${calls}`, expires_in: 3600 }),
      };
    };

    const [t1, t2, t3] = await Promise.all([
      getAccessToken(),
      getAccessToken(),
      getAccessToken(),
    ]);

    assert.equal(t1, "tok-concurrent-1");
    assert.equal(t2, "tok-concurrent-1");
    assert.equal(t3, "tok-concurrent-1");
    assert.equal(calls, 1);
  });
});

test("renueva el token cuando vence dentro del margen de seguridad y se recupera ante errores", async () => {
  await withEnvAndFetch(async () => {
    let calls = 0;
    global.fetch = async () => {
      calls += 1;
      if (calls === 1) {
        return { ok: false, status: 500 };
      }
      if (calls === 2) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ access_token: "tok-short", expires_in: 30 }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ access_token: "tok-fresh", expires_in: 3600 }),
      };
    };

    await assert.rejects(() => getAccessToken(), /Google auth error: 500/);

    const tShort = await getAccessToken();
    assert.equal(tShort, "tok-short");

    const tFresh = await getAccessToken();
    assert.equal(tFresh, "tok-fresh");
    assert.equal(calls, 3);
  });
});
