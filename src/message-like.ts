import { api, Note, User } from "./misskey";
import config from "./config";
const delay = require("timeout-as-promise");

export default class MessageLike {
  constructor(
    public readonly source: Note,
    public readonly isMessage: boolean
  ) {}

  public get id(): string {
    return this.source.id;
  }
  public get user(): User {
    return this.source.user;
  }
  public get text(): string {
    return this.source.text ?? "";
  }
  public get replyId(): string | null | undefined {
    return this.source.replyId;
  }

  public async reply(text: string, cw?: string, meta?: any) {
    if (text == null) return null;
    if (cw == null && text.length > config.cwStart) cw = "Too long result";

    await delay(config.delay);
    try {
      const response = this.isMessage
        ? await api("messaging/messages/create", {
            userId: this.user.id,
            text,
            ...meta,
          })
        : await api("notes/create", {
            replyId: this.source.id,
            text,
            cw,
            visibility: this.source.visibility,
            ...meta,
          });
      return await response.json();
    } catch {
      // Most callers send replies without awaiting them. A rejected request or
      // invalid JSON can otherwise print a server's echo of the message.
      console.error("Failed to send reply");
      return null;
    }
  }
}
