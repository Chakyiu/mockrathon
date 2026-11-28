import assert from "node:assert/strict";
import test from "node:test";
import { newKey } from "./src/model.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test("newKey uses crypto.randomUUID when it exists", () => {
  assert.match(newKey(), UUID);
});

test("newKey uses getRandomValues when randomUUID is missing", () => {
  withCrypto(
    {
      getRandomValues(target: Uint8Array) {
        target.set([
          0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88, 0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff,
        ]);
        return target;
      },
    },
    () => {
      assert.equal(newKey(), "00112233-4455-4677-8899-aabbccddeeff");
    },
  );
});

test("newKey still returns a uuid when crypto is missing", () => {
  withCrypto(undefined, () => {
    assert.match(newKey(), UUID);
  });
});

function withCrypto(value: unknown, run: () => void): void {
  const real = globalThis.crypto;
  Object.defineProperty(globalThis, "crypto", { configurable: true, value });
  try {
    run();
  } finally {
    Object.defineProperty(globalThis, "crypto", { configurable: true, value: real });
  }
}
