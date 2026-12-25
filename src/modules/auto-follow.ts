import IModule from "../module";
import { api } from "../misskey";
import { User } from "../misskey";

export default class AutoFollowModule implements IModule {
  public readonly priority = 0;
  public readonly name = "autoFollow";

  public install() {}

  public onFollowed(user: User) {
    this.follow(user);
  }

  async follow(user: User) {
    try {
      const res = await api("following/create", {
        userId: user.id,
      });
      const json = (await res.json()) as { error?: unknown }; // Force convert to { error?: unknown }
      if (json.error)
        console.error(`Failed to follow user (HTTP ${res.status})`);
      else console.log("Followed user");
      return true;
    } catch {
      console.error("Failed to follow user");
      return false;
    }
  }
}
