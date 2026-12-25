const assert = require("node:assert/strict");
const { test } = require("node:test");
const config = require("./config");
const MathModule = require("../built/modules/math").default;
const { upload } = require("../built/misskey");

const math = new MathModule();
math.install();

for (const [format, expression] of [
  ["latex", "\\frac{1}{2}"],
  ["tex", "a<b"],
  ["tex", "\\begin{cases}1&x<0\\\\0&x\\ge0\\end{cases}"],
  ["tex", "\\text{a<b > \"α\" \\& '日本語'}"],
  ["tex", "\\ce{H2O}"],
  ["tex", "\\ce{A <=> B}"],
  ["tex", "\\ce{A <- B}"],
  ["tex", "\\ce{A <-> B}"],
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

test("keeps equation labels local to each render", async () => {
  const render = () =>
    math.generateImage("tex", "\\begin{equation}x\\label{q}\\end{equation}");
  const first = await render();
  assert.deepEqual(await render(), first);
  assert.deepEqual(await Promise.all([render(), render()]), [first, first]);

  const duplicate =
    "\\begin{align}x&=1\\tag{1}\\label{q}\\\\y&=2\\tag{2}\\label{q}\\end{align}";
  await assert.rejects(
    math.generateImage("tex", duplicate),
    /multiply defined/
  );
});

test("scopes TeX macros to their group and request", async () => {
  const pi = await math.generateImage("tex", "\\pi");
  const grouped = "\\def\\pi{x}\\begingroup\\def\\pi{y}\\pi\\endgroup\\pi";
  assert.deepEqual(
    await math.generateImage("tex", grouped),
    await math.generateImage("tex", "yx")
  );
  assert.deepEqual(await math.generateImage("tex", "\\pi"), pi);
});

for (const expression of ["\\toggle{x}{y}\\endtoggle", "\\mathtip{x}{y}"]) {
  test(`renders the visible part of ${expression}`, async () => {
    assert.deepEqual(
      await math.generateImage("tex", expression),
      await math.generateImage("tex", "x")
    );
  });
}

test("reports invalid TeX and continues rendering later requests", async () => {
  await assert.rejects(math.generateImage("tex", "\\sqrt{"), /brace/);
  await assert.rejects(
    math.generateImage("tex", "\\begingroupSandbox\\sqrt{"),
    /brace/
  );
  assert.ok(await math.generateImage("tex", "x+1"));
});

test("invalid math variants fall back without logging command text", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const render = (variant) =>
    math.generateImage("tex", `\\mmlToken{mi}[mathvariant="${variant}"]{x}`);
  assert.deepEqual(await render("secret-variant"), await render("normal"));
  assert.equal(warn.mock.callCount(), 0);
  assert.notDeepEqual(await render("bold"), await render("normal"));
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
