import { IDatabase } from "../database";
import * as moment from "moment";
import * as fs from "fs";
import config from "../../../config";
import { api } from "../../../misskey";

export default class OnlyOneDatabase implements IDatabase {
  public readonly markov: any;
  private unsavedPostCount: number = 0;

  constructor(markov: any) {
    this.markov = markov;
  }

  load() {
    try {
      this.markov.loadDatabase(fs.readFileSync(config.database.path), "utf-8");
    } catch {
      this.markov.loadDatabase("{}");
    }
  }
  async save() {
    fs.writeFileSync(
      config.database.path,
      this.markov.exportDatabase(),
      "utf-8"
    );
    if (config.database.maxSize != 0) {
      const size = fs.statSync(config.database.path).size;
      if (size >= config.database.maxSize) {
        console.log(
          `database is too big. max = ${config.database.maxSize} <= size = ${size}.`
        );
        console.log("renaming the database file.");
        const res = await api("notes/create", {
          text: `【Information】\n\`\`\`\nデータベースが所定の大きさ(${config.database.maxSize}bytes)以上になったので、データベースが初期化されました。\nmax = ${config.database.maxSize} <= size = ${size}\n\`\`\``,
          visibility: config.visibility,
        });
        await res.body?.cancel();
        console.log(`Database rotation notification (HTTP ${res.status})`);
        fs.renameSync(
          config.database.path,
          `${config.database.path}-${moment().unix()}.json`
        );
        const oldTriplets: { [key: string]: number } = JSON.parse(
          this.markov.exportDatabase()
        );
        const newTriplets: { [key: string]: number } = {};
        for (const key of Object.keys(oldTriplets)) {
          const value = oldTriplets[key];
          const newValue = Math.floor(value * config.database.attenuationRate);
          if (newValue > 0) newTriplets[key] = newValue;
        }
        this.markov.loadDatabase(JSON.stringify(newTriplets));
      }
    }
  }
  private saveInBackground() {
    this.save().catch(() =>
      console.error("Failed to save or rotate Markov database")
    );
  }
  updateSave() {
    this.unsavedPostCount++;
    if (this.unsavedPostCount >= config.database.saveFrequency) {
      this.saveInBackground();
      this.unsavedPostCount = 0;
    }
  }
  reset() {
    fs.writeFileSync(
      config.database.path,
      this.markov.exportDatabase(),
      "utf-8"
    );
    fs.renameSync(
      config.database.path,
      `${config.database.path}-${moment().unix()}.json`
    );
    this.markov.loadDatabase("{}");
  }
  size() {
    return fs.statSync(config.database.path).size;
  }
  onInterrupted() {
    this.saveInBackground();
  }
}
