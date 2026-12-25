# botot2

[![Compile](https://github.com/private-yusuke/botot2/workflows/Compile/badge.svg)](https://github.com/private-yusuke/botot2/actions?query=workflow%3A"Compile")

Misskey インスタンス上で動作するチャットボットです。

- 日本語の文章を形態素解析して学習し、リプライが飛んできたら支離滅裂な返答をします。
- 与えられた日本語の文章の係り受け木を描画します。
- 与えられた Asciimath または LaTeX 形式の数式を描画します。

A chatbot that works on Misskey instances.

## Install

> Install Node.js 22.18+ (22.x) or 24+, MeCab and CaboCha before building.

1. `$ git clone https://github.com/private-yusuke/botot2`
2. `$ cp config-sample.json config.json`
3. `$ mkdir db`
4. `$ nano config.json`
   - replace `i` with your token
5. `$ npm ci`
6. `$ npm run build`
7. `$ npm start`
   - You can use `forever start --killSignal=SIGINT built/` instead.

## Modules

| 内部名(name)     | 説明(Description)                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------ |
| admin            | 管理者向けモジュール (module for administrator)                                                  |
| auto-follow      | フォロバ自動化 (automatic follow-back)                                                           |
| dice             | サイコロをふる (roll dices)                                                                      |
| emoji-list       | インスタンスに登録された絵文字の列挙 (emoji list)                                                |
| greeting         | 挨拶を返す (respond with greeting)                                                               |
| kakariuke-graph  | 係り受け木の描画 (render the structure of Japanese sentence)                                     |
| markov-speaking  | 学習して返答する (learn Japanese sentences and generate replies)<br />contains filtering feature |
| math             | 数式の描画 (render Asciimath, LaTeX), AsciiMath -> LaTeX conversion                              |
| othello-redirect | contains "othello" -> reply "cc: @ai"                                                            |
| ping             | /ping -> pong!                                                                                   |
| sushi            | ランダム絵文字 (respond with a random emoji)                                                     |

各モジュールは`config.json`でオンオフの設定ができます。
Each module can be either enabled or disabled by modifying `config.json`.

`markovSpeaking.allowLearnCW` を `false` にすると、CW の説明が空の投稿や、引用元・返信先に CW がある投稿も学習しません。すでに学習した内容は削除されません。

Set `markovSpeaking.allowLearnCW` to `false` to skip learning from notes with a content warning, including empty warnings and warnings on embedded quotes or reply targets. This setting does not erase previously learned text.

学習設定や公開範囲にかかわらず、通常ログと `DEBUG` ログには、投稿や DM の本文、CW の説明、コマンド引数を出力しません。`markovSpeaking.wordFilterLog` を有効にすると、該当した単語は伏せて、一致したことだけを記録します。

Normal and `DEBUG` logs omit note and DM text, warning labels and command arguments for every visibility and learning setting. With `markovSpeaking.wordFilterLog` enabled, the bot reports a filter match without printing the matched word.

`config.json`のその他の設定については、各モジュールのソースコードを参照してください。
For other settings in `config.json`, please see the source codes of each module.

---

Issue や Pull Request は大歓迎！気づいたことがあれば、ぜひ積極的に教えてください。
We appreciate your issues and pull requests! If you have noticed something, please tell me asap.

Twitter: [@public_yusuke](https://twitter.com/public_yusuke)
