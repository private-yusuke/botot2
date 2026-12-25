const assert = require("node:assert/strict");
const { test } = require("node:test");
const config = require("./config");
const MathModule = require("../built/modules/math").default;
const { upload } = require("../built/misskey");

const math = new MathModule();
math.install();

for (const [format, expression] of [
  ["latex", "\\frac{1}{2}"],
  ["tex", "\\ce{H2O}"],
  ["tex", "\\require{mhchem}\\ce{H2O}"],
  ["AsciiMath", "sqrt(2)"],
]) {
  test(`renders ${format} ${expression} as a PNG and uploads it as a Misskey file`, async (t) => {
    config.headers = { "X-Test": "custom", "Content-Type": "application/json" };
    t.mock.method(globalThis, "fetch", async (url, init) => {
      const request = new globalThis.Request(url, init);
      assert.equal(request.url, `${config.apiURL}/drive/files/create`);
      assert.equal(request.method, "POST");
      assert.equal(request.headers.get("X-Test"), "custom");
      const data = await request.formData();
      assert.equal(data.get("i"), config.i);
      const file = data.get("file");
      assert.equal(file.name, "rendered.png");
      assert.equal(file.type, "image/png");
      const png = Buffer.from(await file.arrayBuffer());
      assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
      assert.ok(png.readUInt32BE(16) > 1 && png.readUInt32BE(20) > 1);
      return globalThis.Response.json({ id: "file-id" });
    });
    const file = await math.uploadRendered(format, expression);
    assert.equal(file.id, "file-id");
  });
}

test("reports invalid TeX and continues rendering later requests", async () => {
  await assert.rejects(math.generateImage("tex", "\\sqrt{"), /brace/);
  assert.ok(await math.generateImage("tex", "x+1"));
});

test("rejects unsuccessful Misskey uploads", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async () => new globalThis.Response(null, { status: 403 })
  );
  await assert.rejects(
    upload(Buffer.from("test"), {
      filename: "graph.png",
      contentType: "image/png",
    }),
    /HTTP 403/
  );
});
