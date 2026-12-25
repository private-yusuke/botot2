import Visibility from "./visibility";
import Timeline from "./timeline";
import User from "./user";
import Note from "./note";
import Reaction from "./reaction";
import Channel from "./channel";
import config from "../config";

function generateUserId(user: User): string {
  let res: string = user.username;
  if (user.host) res += `@${user.host}`;
  else res += `@${config.host}`;
  return res;
}
function isOp(user: User): boolean {
  return config.op.indexOf(generateUserId(user)) >= 0;
}
function isBlocked(user: User): boolean {
  return config.markovSpeaking.blocked.indexOf(generateUserId(user)) >= 0;
}

function api(endpoint: string, body?: any) {
  const url = `${config.apiURL}/${endpoint}`;
  const data = JSON.stringify(
    Object.assign(
      {
        i: config.i,
      },
      body
    )
  );
  return fetch(url, {
    method: "POST",
    body: data,
    headers: {
      "Content-Type": "application/json",
      ...config.headers,
    },
  });
}

async function upload(
  file: Buffer,
  meta: { filename: string; contentType: string }
) {
  const body = new FormData();
  body.set("i", config.i);
  body.set(
    "file",
    new Blob([new Uint8Array(file)], { type: meta.contentType }),
    meta.filename
  );
  // Let fetch supply the multipart boundary, even with custom API headers.
  const headers = new Headers(config.headers);
  headers.delete("Content-Type");
  const res = await fetch(`${config.apiURL}/drive/files/create`, {
    method: "POST",
    headers,
    body,
  });
  if (!res.ok) throw new Error(`Misskey upload failed (HTTP ${res.status})`);
  return (await res.json()) as { id: string };
}

export {
  Visibility,
  Timeline,
  User,
  Note,
  Reaction,
  Channel,
  generateUserId,
  isOp,
  isBlocked,
  api,
  upload,
};
