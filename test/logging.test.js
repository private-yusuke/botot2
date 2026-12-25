const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const { PassThrough } = require("node:stream");
const { test } = require("node:test");
const { inspect } = require("node:util");
const config = require("./config");
const MessageLike = require("../built/message-like").default;
const KakariukeGraph = require("../built/modules/kakariuke-graph").default;
const MarkovSpeaking = require("../built/modules/markov-speaking").default;
const WordFilter =
  require("../built/modules/markov-speaking/word-filter").default;
const OnlyOneDatabase =
  require("../built/modules/markov-speaking/databases/onlyone-database").default;

// Exercise the actual WebSocket listeners without opening a socket, starting
// module timers, loading the operator's database or requiring native tools.
require.cache[require.resolve("reconnecting-websocket")] = {
  exports: class {
    listeners = {};
    addEventListener(type, listener) {
      this.listeners[type] = listener;
    }
  },
};
const Ai = require("../built/ai").default;

const account = { id: "bot", username: "bot", host: "example.org" };
const user = { id: "author", username: "author", name: "Author" };
const note = {
  id: "note",
  userId: user.id,
  user,
  text: "secret-body",
  visibility: "public",
};

function captureLogs(t) {
  const lines = [];
  for (const method of ["log", "info", "debug", "warn", "error"]) {
    t.mock.method(console, method, (...args) => {
      // Also catch nested objects and errors passed as additional arguments.
      lines.push(inspect(args, { depth: null, maxStringLength: null }));
    });
  }
  return () => lines.join("\n");
}

function stream(t) {
  const logs = captureLogs(t);
  t.mock.method(globalThis, "setInterval", () => {});
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    globalThis.Response.json({})
  );
  const reply = t.mock.method(MessageLike.prototype, "reply", async () => {});
  config.modules = [];
  const ai = new Ai(account);
  const bot = new MarkovSpeaking();
  const learn = t.mock.fn();
  bot.markov = { learn, generate: () => ["response"] };
  bot.database = { updateSave() {} };
  bot.filter = new WordFilter();
  ai.loadedModules = [bot];
  function receive(id, body) {
    const type = id === "timeline" ? "note" : "message";
    const data = JSON.stringify({ type: "channel", body: { id, type, body } });
    return ai.connection.listeners.message({ data });
  }
  return { logs, ai, bot, learn, receive, fetch, reply };
}

const defaults = structuredClone(config);
test.beforeEach((t) => {
  Object.assign(config, structuredClone(defaults));
  for (const key of ["DEBUG", "DEBUG_NGFILTER"]) {
    const previous = process.env[key];
    delete process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
});

for (const debug of [false, true]) {
  test(`timeline logs omit bodies and warnings regardless of learning (DEBUG=${debug})`, async (t) => {
    if (debug) process.env.DEBUG = "1";
    const { logs, receive, learn } = stream(t);
    for (const allowLearnCW of [false, true]) {
      config.markovSpeaking.allowLearnCW = allowLearnCW;
      for (const fields of [
        { cw: "secret-spoiler" },
        { cw: "" },
        { cw: "   " },
        { renote: { cw: "secret-quote-cw", text: "secret-quote" } },
        { reply: { cw: "", text: "secret-reply" } },
        {
          reply: { renote: { cw: "secret-nested-cw", text: "secret-nested" } },
        },
        { text: null, renote: { cw: "", text: "secret-renote" } },
      ]) {
        await receive("timeline", { ...note, ...fields });
      }
      assert.equal(learn.mock.callCount(), allowLearnCW ? 6 : 0);
    }
    for (const visibility of [
      "public",
      "home",
      "followers",
      "specified",
      "private",
      undefined,
    ]) {
      await receive("timeline", { ...note, visibility });
    }
    assert.match(logs(), /Timeline note/);
    assert.doesNotMatch(logs(), /secret-/);
  });

  test(`DMs, mentions and command arguments stay out of logs (DEBUG=${debug})`, async (t) => {
    if (debug) process.env.DEBUG = "1";
    const { logs, ai, receive, reply, learn } = stream(t);
    // The messaging channel may have no visibility field at all.
    await receive("message", { ...note, visibility: undefined });
    await receive("timeline", {
      ...note,
      reply: {
        userId: account.id,
        cw: "secret-parent-cw",
        text: "secret-parent",
      },
    });
    assert.equal(reply.mock.callCount(), 2);
    assert.equal(learn.mock.calls[0].arguments[0], note.text);

    const onCommand = t.mock.fn(async () => true);
    ai.loadedModules.push({ onCommand });
    await receive("message", { ...note, text: "/choose secret-dm" });
    await receive("timeline", { ...note, text: "@bot /choose secret-public" });
    await receive("timeline", {
      ...note,
      cw: "",
      text: "@bot /choose secret-cw",
    });
    await receive("timeline", {
      ...note,
      visibility: "specified",
      text: "@bot /choose secret-specified",
    });
    assert.deepEqual(
      onCommand.mock.calls.map(({ arguments: [msg, args] }) => [
        msg.isMessage,
        ...args,
      ]),
      [
        [true, "choose", "secret-dm"],
        [false, "choose", "secret-public"],
        [false, "choose", "secret-cw"],
        [false, "choose", "secret-specified"],
      ]
    );
    assert.match(logs(), /Direct message/);
    assert.match(logs(), /Command processed/);
    assert.doesNotMatch(logs(), /secret-/);
  });
}

test("the word filter logs matches without revealing the matched text", async (t) => {
  process.env.DEBUG_NGFILTER = "1";
  const { logs, bot, fetch, receive, learn } = stream(t);
  config.markovSpeaking.wordFilterLog = true;
  config.markovSpeaking.wordFilterFiles = [];
  config.markovSpeaking.wordFilterURL = "https://example.invalid/filter";
  fetch.mock.mockImplementation(
    async () =>
      new globalThis.Response(
        '<housouKinshiYougoList><dirtyWord><word reading="secret-reading">secret-body</word></dirtyWord></housouKinshiYougoList>'
      )
  );
  await bot.filter.init();
  await receive("timeline", { ...note, cw: "" });
  assert.equal(learn.mock.callCount(), 0);
  assert.match(logs(), /Word filter matched/);
  assert.doesNotMatch(logs(), /secret-/);
});

test("stream errors omit event data and rejected command arguments", async (t) => {
  process.env.DEBUG = "1";
  const { logs, ai, receive } = stream(t);
  ai.connection.listeners.error({ error: new Error("secret-socket"), note });
  ai.loadedModules.push({
    async onCommand(msg) {
      throw new Error(msg.text);
    },
  });
  await receive("message", { ...note, text: "/choose secret-error" });
  assert.match(logs(), /Failed to process WebSocket event/);
  assert.doesNotMatch(logs(), /secret-/);
});

test("failed replies omit text echoed by the server", async (t) => {
  const logs = captureLogs(t);
  const fetch = t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new globalThis.Response("secret-server-response", { status: 500 })
  );
  for (const isMessage of [true, false]) {
    const msg = new MessageLike(
      { ...note, visibility: "specified" },
      isMessage
    );
    assert.equal(await msg.reply("secret-reply", "secret-cw"), null);
  }
  assert.equal(fetch.mock.callCount(), 2);
  assert.match(logs(), /Failed to send reply/);
  assert.doesNotMatch(logs(), /secret-/);
});

test("reply bodies and metadata still reach only the intended API calls", async (t) => {
  const logs = captureLogs(t);
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    globalThis.Response.json({ id: "reply-id", text: "secret-echo" })
  );
  const source = { ...note, visibility: "specified" };
  await new MessageLike(source, false).reply("secret-note", "secret-cw", {
    fileIds: ["image-id"],
  });
  await new MessageLike(source, true).reply("secret-dm", undefined, {
    fileId: "image-id",
  });
  const calls = fetch.mock.calls.map(({ arguments: [url, init] }) => [
    url,
    JSON.parse(init.body),
  ]);
  assert.deepEqual(calls, [
    [
      `${config.apiURL}/notes/create`,
      {
        i: config.i,
        replyId: note.id,
        visibility: "specified",
        text: "secret-note",
        cw: "secret-cw",
        fileIds: ["image-id"],
      },
    ],
    [
      `${config.apiURL}/messaging/messages/create`,
      {
        i: config.i,
        userId: user.id,
        text: "secret-dm",
        fileId: "image-id",
      },
    ],
  ]);
  assert.doesNotMatch(logs(), /secret-/);
});

test("MeCab stderr is captured and its failure does not expose the note", async (t) => {
  const { logs, ai, receive, reply } = stream(t);
  config.intervalPost = false;
  config.markovSpeaking.filtering = false;
  config.markovSpeaking.allowLearnCW = true;
  t.mock.method(OnlyOneDatabase.prototype, "load", () => {});
  const bot = new MarkovSpeaking();
  bot.install();
  ai.loadedModules = [bot];
  const exec = t.mock.method(childProcess, "execSync", (_command, options) => {
    throw new Error(`MeCab failed on ${options.input}`);
  });
  await receive("timeline", {
    ...note,
    cw: "secret-warning",
    reply: { userId: account.id },
  });
  const options = exec.mock.calls[0].arguments[1];
  assert.equal(options.input, note.text);
  assert.equal(options.stdio, "pipe");
  assert.equal(reply.mock.callCount(), 1);
  assert.match(logs(), /Failed to process timeline note/);
  assert.doesNotMatch(logs(), /secret-/);
});

test("CaboCha diagnostics cannot echo a private command to the console", async (t) => {
  const { logs, ai, receive } = stream(t);
  ai.loadedModules.push(new KakariukeGraph());
  const exec = t.mock.method(childProcess, "execFile", (_file, _args, done) => {
    const stdin = new PassThrough();
    stdin.on("data", (input) => done(new Error(`failed on ${input}`), ""));
    return { stdin };
  });
  await receive("message", { ...note, text: "/ka secret-sentence" });
  assert.equal(exec.mock.callCount(), 1);
  assert.match(logs(), /Failed to process WebSocket event/);
  assert.doesNotMatch(logs(), /secret-/);
});

test("CaboCha still receives the sentence on stdin and renders the dependency graph", async (t) => {
  const { logs, ai, receive, fetch, reply } = stream(t);
  const graph = new KakariukeGraph();
  ai.loadedModules.push(graph);
  let input;
  const exec = t.mock.method(childProcess, "execFile", (_file, _args, done) => {
    const stdin = new PassThrough();
    stdin.on("data", (data) => {
      input = data.toString();
      done(
        null,
        "* 0 1D 0/1 0.5\n猫\t名詞\nが\t助詞\n* 1 -1D 0/0 0.0\n寝る\t動詞\nEOS\n"
      );
    });
    return { stdin };
  });
  const render = t.mock.method(graph, "graphvizOutputPromise", async () =>
    Buffer.from("png")
  );
  fetch.mock.mockImplementation(async () =>
    globalThis.Response.json({ id: "image-id" })
  );
  await receive("message", { ...note, text: "/ka 猫が寝る" });
  assert.deepEqual(exec.mock.calls[0].arguments.slice(0, 2), [
    "cabocha",
    ["-f1"],
  ]);
  assert.equal(input, "猫が寝る\n");
  const [drawing, type] = render.mock.calls[0].arguments;
  assert.equal(type, "png");
  assert.equal(drawing.edgeCount(), 1);
  assert.ok(drawing.getNode("猫が0"));
  assert.ok(drawing.getNode("寝る1"));
  assert.deepEqual(reply.mock.calls[0].arguments[2], { fileId: "image-id" });
  assert.doesNotMatch(logs(), /猫|寝る/);
});

test("a failed interval post logs neither generated text nor the API error", async (t) => {
  const logs = captureLogs(t);
  config.markovSpeaking.filtering = false;
  config.intervalPost = true;
  t.mock.method(OnlyOneDatabase.prototype, "load", () => {});
  const interval = t.mock.method(globalThis, "setInterval", () => {});
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    globalThis.Response.json(
      { error: { message: "secret-error" } },
      { status: 400 }
    )
  );
  const bot = new MarkovSpeaking();
  bot.install();
  bot.markov.generate = () => ["secret-generated"];
  await interval.mock.calls[0].arguments[0]();
  assert.equal(
    JSON.parse(fetch.mock.calls[0].arguments[1].body).text,
    "secret-generated"
  );
  assert.match(logs(), /HTTP 400/);
  assert.doesNotMatch(logs(), /secret-/);
});

test("database rotation omits learned triplets and the server response", async (t) => {
  const logs = captureLogs(t);
  config.database.maxSize = 1;
  config.database.attenuationRate = 0.5;
  t.mock.method(fs, "writeFileSync", () => {});
  t.mock.method(fs, "statSync", () => ({ size: 100 }));
  t.mock.method(fs, "renameSync", () => {});
  t.mock.method(globalThis, "fetch", async () =>
    globalThis.Response.json({ createdNote: { ...note, cw: "secret-cw" } })
  );
  const loadDatabase = t.mock.fn();
  const db = new OnlyOneDatabase({
    exportDatabase: () => JSON.stringify({ "secret-triplet": 4 }),
    loadDatabase,
  });
  await db.save();
  assert.deepEqual(JSON.parse(loadDatabase.mock.calls[0].arguments[0]), {
    "secret-triplet": 2,
  });
  assert.match(logs(), /HTTP 200/);
  assert.doesNotMatch(logs(), /secret-/);
});

test("background database failures don't surface sensitive error details", async (t) => {
  const logs = captureLogs(t);
  const db = new OnlyOneDatabase({});
  config.database.saveFrequency = 1;
  t.mock.method(db, "save", async () => {
    throw new Error("secret-triplet");
  });
  db.updateSave();
  db.onInterrupted();
  await Promise.resolve();
  assert.match(logs(), /Failed to save or rotate/);
  assert.doesNotMatch(logs(), /secret-/);
});
