import IModule from "../../module";
import MessageLike from "../../message-like";
import { Note, isOp, isBlocked, api } from "../../misskey";
import { IDatabase } from "./database";
import createDatabase from "./databases";
import config from "../../config";
import * as moment from "moment";
import WordFilter from "./word-filter";
const MarkovJa = require("markov-ja");

function hasContentWarning(note: Note | null | undefined): boolean {
  // Misskey also hides content when the warning label is an empty string.
  return (
    note != null &&
    (note.cw != null ||
      hasContentWarning(note.renote) ||
      hasContentWarning(note.reply))
  );
}

export default class MarkovSpeakingModule implements IModule {
  public readonly priority = 1;
  public readonly name = "markovSpeaking";
  public readonly commands = [
    {
      name: "markov reset",
      desc: "Explode the DB of NLP related data",
    },
    {
      name: "markov delete",
      desc: "Remove chains containing specified morphemes",
    },
  ];
  private markov: any;
  private database!: IDatabase;
  private filter!: WordFilter;

  private get sentenceLength(): number {
    function getRandomInt(max) {
      return Math.floor(Math.random() * Math.floor(max));
    }
    if (config.sentenceLengthRange) {
      const l = config.sentenceLengthRange.start;
      const r = config.sentenceLengthRange.end;
      return getRandomInt(r - l + 1) + l;
    } else return 1;
  }

  public install() {
    this.markov = new MarkovJa();
    // MeCab diagnostics may quote its input. Keep them off process.stderr.
    this.markov.mecab.execOptions.stdio = "pipe";
    this.database = createDatabase(config.database.type, this.markov);
    this.database.load();
    this.filter = new WordFilter();
    this.filter.init();

    if (config.intervalPost) {
      const duration = moment
        .duration(
          config.intervalPostDuration.value,
          config.intervalPostDuration.unit
        )
        .asMilliseconds();
      if (duration == 0) {
        console.error(
          "Bad duration setting. intervalPost feature is disabled."
        );
      }
      setInterval(async () => {
        try {
          const res = await api("notes/create", {
            text: this.markov.generate(this.sentenceLength).join("\n"),
            visibility: config.visibility,
          });
          const json = (await res.json()) as { error?: unknown };
          if (res.ok && !json.error) {
            console.log("Successfully created interval post");
            return;
          }
          console.error(`Failed to create interval post (HTTP ${res.status})`);
        } catch {
          console.error("Failed to create interval post");
        }
      }, duration);
    }
  }

  private learn(note: Note) {
    const { allowLearn, allowLearnCW, allowLearnVisFollowers } =
      config.markovSpeaking;
    if (
      !note.text ||
      allowLearn === false ||
      isBlocked(note.user) ||
      (allowLearnCW !== true && hasContentWarning(note)) ||
      (!allowLearnVisFollowers && note.visibility === "followers")
    )
      return;

    this.markov.learn(
      note.text.replace(/@[A-Za-z0-9_]+(?:@[A-Za-z0-9.-]+[A-Za-z0-9])?/g, "")
    );
  }

  public onNote(note: Note) {
    this.database.updateSave();
    const bad = this.filter.isBad(note.text ?? "");
    if (!bad) this.learn(note);
    console.log("Timeline note", {
      blocked: isBlocked(note.user),
      filtered: bad,
    });
  }
  public async onCommand(msg: MessageLike, cmd: string[]): Promise<boolean> {
    if (cmd[0] == "markov") {
      switch (cmd[1]) {
        case "reset":
          if (isOp(msg.user)) {
            this.database.reset();
            msg.reply("👍");
          } else {
            msg.reply("👎(You don't have a permission)");
          }
          break;
        case "delete":
          if (isOp(msg.user)) {
            this.markov.removeTriplets(cmd.slice(2).join(""));
            msg.reply(`👍\n\`${cmd.slice(2)}\``);
          } else {
            msg.reply("👎(You don't have a permission)");
          }
          break;
        default:
          msg.reply(
            "markov: /markov <reset>\nOnly op-ed users can run this command."
          );
          break;
      }
      return true;
    } else return false;
  }
  public onMention(msg: MessageLike): boolean {
    // Timeline mentions and replies already go through onNote, including its filter.
    if (msg.isMessage) {
      this.learn(msg.source);
      console.log("Direct message", { blocked: isBlocked(msg.user) });
    }
    let speech: string;
    try {
      speech = this.markov.generate(this.sentenceLength).join("\n");
    } catch {
      speech = "...";
    }
    if (speech.trim() == "") speech = "...";
    msg.reply(speech);
    return true;
  }
  public info(): string {
    const res: string = `Database: ${
      config.database.type
    }, ${this.database.size()} / ${config.database.maxSize} (${
      (this.database.size() / config.database.maxSize) * 100
    }%)\nFilters: ${config.markovSpeaking.wordFilterFiles},${
      config.markovSpeaking.wordFilterURL
    }`;
    return res;
  }

  public onInterrupted() {
    this.database.onInterrupted();
  }
}
