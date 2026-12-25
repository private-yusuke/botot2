import { execFile } from "node:child_process";
import IModule from "../module";
import MessageLike from "../message-like";
import { upload } from "../misskey";
const graphviz = require("graphviz");

export default class KakariukeGraphModule implements IModule {
  public readonly priority = 0;
  public readonly name = "kakariukeGraph";
  public readonly commands = [
    {
      name: "kakariuke(abbr: ka)",
      desc: "Generate a directed graph for kakariuke(Ja)",
    },
  ];

  public install() {}

  private async parseSentence(sentence: string) {
    // node-cabocha logs raw execFile errors, which can include the input.
    const output = await new Promise<string>((resolve, reject) => {
      const fail = () => reject(new Error("CaboCha analysis failed"));
      const child = execFile("cabocha", ["-f1"], (error, stdout) => {
        if (error) fail();
        else resolve(stdout);
      });
      child.stdin?.on("error", fail);
      child.stdin?.end(sentence + "\n");
    });
    // In CaboCha's lattice format, each header gives the target chunk and
    // each following token line starts with its surface form.
    const chunks: { target: number; text: string }[] = [];
    for (const line of output.split(/\r?\n/)) {
      if (line === "EOS") break;
      const header = line.match(/^\* \d+ (-?\d+)[A-Z] /);
      if (header) chunks.push({ target: Number(header[1]), text: "" });
      else if (chunks.length)
        chunks[chunks.length - 1].text += line.split("\t", 1)[0];
    }
    if (!chunks.length) throw new Error("No CaboCha chunks");
    return chunks;
  }
  graphvizOutputPromise(graph: any, type: string): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      graph.output(
        type,
        (data) => {
          resolve(data);
        },
        (err) => {
          reject(err);
        }
      );
    });
  }
  public async onCommand(msg: MessageLike, cmd: string[]): Promise<boolean> {
    if (cmd[0] == "kakariuke" || cmd[0] == "ka") {
      if (cmd.length == 1) {
        msg.reply("Usage: /kakariuke <sentence>");
      } else {
        const sentence = cmd.slice(1).join("");
        const chunks = await this.parseSentence(sentence);
        const graph = graphviz.digraph("G");
        if (chunks.length > 1) {
          chunks.forEach(({ target, text }, index) => {
            if (target !== -1) {
              graph.addNode(`${text}${index}`, { label: text });
              const out = chunks[target].text;
              graph.addNode(`${out}${target}`, { label: out });
              graph.addEdge(`${text}${index}`, `${out}${target}`);
            }
          });
        } else {
          const node = chunks[0].text;
          graph.addNode(node);
          graph.addEdge(node, node);
        }

        const resImage = await this.graphvizOutputPromise(graph, "png");
        const imageRes = await upload(resImage, {
          filename: "graph.png",
          contentType: "image/png",
        });

        if (msg.isMessage) {
          msg.reply("描画しました！", undefined, {
            fileId: imageRes.id,
          });
        } else
          msg.reply("描画しました！！", undefined, {
            fileIds: [imageRes.id],
          });
      }
      return true;
    }
    return false;
  }
}
