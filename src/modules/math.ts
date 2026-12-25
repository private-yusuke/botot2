import IModule from "../module";
import MessageLike from "../message-like";
import config from "../config";
import asciimathToLaTeX from "asciimath-to-latex";
import { upload } from "../misskey";
import { renderAsync } from "@resvg/resvg-js";
const MathJax = require("mathjax");

export default class MathModule implements IModule {
  public readonly priority = 0;
  public readonly name = "math";
  public readonly commands = [
    {
      name: "math atol",
      desc: "Convert AsciiMath code to LaTeX",
    },
    {
      name: "math atol-src",
      desc: "Convert AsciiMath code to LaTeX code",
    },
    {
      name: "math render",
      desc: "Render LaTeX or AsciiMath to .png file",
    },
  ];
  public size!: number;
  private engine?: Promise<typeof MathJax>;

  public install() {
    this.size = config.math.size;
  }

  async generateImage(type: string, formula: string) {
    this.engine ??= MathJax.init({
      loader: {
        load: [
          "input/tex",
          "[tex]/begingroup",
          "input/asciimath",
          "output/svg",
          "adaptors/liteDOM",
          "ui/safe",
        ],
      },
      tex: {
        packages: { "[+]": ["begingroup"] },
        preFilters: [
          ({ data }) => {
            // Reset inside MathJax's queue so concurrent requests stay isolated.
            data.tags.reset();
            const groups = data.packageData.get("begingroup").stack;
            groups.sandbox();
            // Keep the sandbox as the base even if parsing fails.
            groups.finish();
          },
        ],
        postFilters: [
          ({ data, document }) => {
            // Static PNGs only need the selected content, without DOM events.
            for (const action of data.getList("maction"))
              action.parent.replaceChild(action.selected, action);
            // Apply MathJax's fallback before its SVG renderer can print the
            // user-supplied variant in a warning.
            data.root.walkTree(({ attributes }) => {
              const variant = attributes?.getExplicit("mathvariant");
              if (
                variant != null &&
                !document.outputJax.font.getVariant(variant)
              )
                attributes.set("mathvariant", "normal");
            });
          },
        ],
        formatError(_jax, error) {
          throw new Error(error.message);
        },
      },
      svg: { fontCache: "none" },
    });
    const mj = await this.engine;
    const container =
      type.toLowerCase() === "asciimath"
        ? await mj.asciimath2svgPromise(formula)
        : await mj.tex2svgPromise(formula);
    const adaptor = mj.startup.adaptor;
    const svg = adaptor.firstChild(container);

    // MathJax reports dimensions in ex. Keep the configured pixels per ex.
    const pixels = (name: string) =>
      Math.ceil(parseFloat(adaptor.getAttribute(svg, name)) * this.size);
    const width = pixels("width");
    const height = pixels("height");
    // Bound the RGBA allocation for formulas supplied by remote users.
    if (!(width > 0 && height > 0 && width * height <= 16_777_216))
      throw new Error("Invalid or oversized formula");
    adaptor.setAttribute(svg, "width", String(width));
    adaptor.setAttribute(svg, "height", String(height));
    const image = await renderAsync(adaptor.serializeXML(svg));
    return image.asPng();
  }
  async uploadRendered(type: string, formula: string) {
    const image = await this.generateImage(type, formula);
    if (!image) return null;

    const imageRes = await upload(image, {
      filename: "rendered.png",
      contentType: "image/png",
    });
    return imageRes;
  }

  public async onCommand(msg: MessageLike, cmd: string[]): Promise<boolean> {
    if (cmd[0] == "math") {
      switch (cmd[1]) {
        case "atol":
          if (!cmd.slice(2).join(" "))
            msg.reply("math: /math atol <AsciiMath_code>");
          msg.reply("\\(" + asciimathToLaTeX(cmd.slice(2).join(" ")) + "\\)");
          break;
        case "atol-src":
          if (!cmd.slice(2).join(" "))
            msg.reply("math: /math atol-src <AsciiMath_code>");
          msg.reply(
            "```\n" + asciimathToLaTeX(cmd.slice(2).join(" ")) + "\n```"
          );
          break;
        case "render": {
          let file;
          try {
            file = await this.uploadRendered(cmd[2], cmd.slice(3).join(" "));
          } catch (e) {
            msg.reply(`Couldn't process the input;\n${e}`, "error!");
            return true;
          }

          if (msg.isMessage) {
            msg.reply("Rendered!", undefined, {
              fileId: file.id,
            });
          } else
            msg.reply("Rendered! Here it is", undefined, {
              fileIds: [file.id],
            });
          break;
        }
        default:
          msg.reply("math: /math <atol, render>");
          break;
      }
      return true;
    }
    return false;
  }
}
