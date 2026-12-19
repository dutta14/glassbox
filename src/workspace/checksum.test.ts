import { bytesToBase64, sha256Hex } from "./checksum";

describe("sha256Hex", () => {
  it("hashes a string as its UTF-8 bytes", async () => {
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("hashes an ArrayBuffer the same as the equivalent string", async () => {
    const bytes = new TextEncoder().encode("héllo");
    expect(await sha256Hex(bytes.buffer)).toBe(await sha256Hex("héllo"));
  });

  it("differs when one character differs", async () => {
    expect(await sha256Hex("The footbridge")).not.toBe(
      await sha256Hex("The footbridge."),
    );
  });
});

describe("bytesToBase64", () => {
  it("encodes arbitrary bytes", () => {
    expect(bytesToBase64(new Uint8Array([0xff, 0xfe, 0x00]))).toBe("//4A");
  });
});
