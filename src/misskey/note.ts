import User from "./user";
import Visibility from "./visibility";

// Fields shared by the timeline and messaging handlers. A pure renote has no text.
type Note = {
  id: string;
  user: User;
  text: string | null;
  visibility?: Visibility;
  cw?: string | null;
  replyId?: string | null;
  reply?: Note | null;
  renote?: Note | null;
};
export default Note;
