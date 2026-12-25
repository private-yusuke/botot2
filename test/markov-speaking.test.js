const assert = require("node:assert/strict");
const { test } = require("node:test");

// Never load the operator's config, database or MeCab during a test.
const config = structuredClone(require("../config-sample.json"));
require.cache[require.resolve("../built/config")] = {
  exports: { default: config },
};
const MarkovSpeaking = require("../built/modules/markov-speaking").default;
const MessageLike = require("../built/message-like").default;

const user = { username: "author", name: "Author", host: "example.org" };
const note = { user, text: "outer text", visibility: "public" };

function setup(t, options) {
  t.mock.method(console, "log", () => {});
  config.markovSpeaking = {
    ...require("../config-sample.json").markovSpeaking,
    ...options,
  };
  const learned = [];
  const bot = new MarkovSpeaking();
  bot.database = { updateSave() {} };
  bot.filter = { isBad: (text) => text === "filtered" };
  bot.markov = {
    learn: (text) => learned.push(text),
    generate: () => ["response"],
  };
  return { bot, learned };
}

for (const allowLearnCW of [false, true]) {
  for (const [description, fields, warned] of [
    ["a labelled CW", { cw: "spoiler" }, true],
    ["an empty CW", { cw: "" }, true],
    ["a whitespace CW", { cw: "   " }, true],
    ["a null CW", { cw: null }, false],
    ["an undefined CW", { cw: undefined }, false],
    ["no CW field", {}, false],
    ["a quoted CW", { renote: { cw: "spoiler", text: "quoted" } }, true],
    ["an empty CW on a reply target", { reply: { cw: "" } }, true],
    ["a nested CW", { renote: { reply: { cw: "hidden" } } }, true],
    ["an ordinary quote", { renote: { cw: null, text: "quoted" } }, false],
  ]) {
    test(`allowLearnCW=${allowLearnCW} with ${description}`, (t) => {
      const { bot, learned } = setup(t, { allowLearnCW });
      const incoming = { ...note, ...fields };
      const expected = allowLearnCW || !warned ? [note.text] : [];
      bot.onNote(incoming);
      assert.deepEqual(learned, expected);

      // Ai also dispatches timeline mentions and replies through onMention.
      const mention = new MessageLike(incoming, false);
      const reply = t.mock.method(mention, "reply", () => {});
      bot.onMention(mention);
      assert.deepEqual(learned, expected);
      assert.equal(reply.mock.callCount(), 1);
    });
  }

  test(`allowLearnCW=${allowLearnCW} never imports a pure renote's text`, (t) => {
    const { bot, learned } = setup(t, { allowLearnCW });
    bot.onNote({ ...note, text: null, renote: { cw: "", text: "hidden" } });
    assert.deepEqual(learned, []);
  });

  test(`allowLearnCW=${allowLearnCW} on direct messages`, (t) => {
    const { bot, learned } = setup(t, { allowLearnCW });
    for (const cw of [null, ""]) {
      const message = new MessageLike({ ...note, cw }, true);
      t.mock.method(message, "reply", () => {});
      bot.onMention(message);
    }
    assert.deepEqual(
      learned,
      allowLearnCW ? [note.text, note.text] : [note.text]
    );
  });
}

test("mentions cannot bypass the other learning restrictions", (t) => {
  const { bot, learned } = setup(t, { allowLearnVisFollowers: false });
  for (const fields of [
    { text: "filtered" },
    { visibility: "followers" },
    { user: { username: "somebody", host: "example.com" } },
  ]) {
    const incoming = { ...note, ...fields };
    bot.onNote(incoming);
    const mention = new MessageLike(incoming, false);
    t.mock.method(mention, "reply", () => {});
    bot.onMention(mention);
  }
  config.markovSpeaking.allowLearn = false;
  bot.onNote({ ...note, cw: "spoiler" });
  assert.deepEqual(learned, []);
});
